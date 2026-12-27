import fs from 'node:fs';
import type { Prisma } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import {
  availabilityExceptionSchema,
  availabilityRuleSchema,
  payoutRequestSchema,
  teacherProfileUpdateSchema,
  teacherSearchQuerySchema,
} from '@tutorpulse/shared';
import { z } from 'zod';
import { prismaRead, prismaWrite } from '../../lib/db.js';
import { enqueueAuditLog, writeAuditLog } from '../../lib/audit.js';
import {
  invalidateAdminCaches,
  invalidateTeacherCaches,
  invalidateTeacherSlotsCache,
} from '../../lib/cache.js';
import { sendPublicCachedJson } from '../../lib/http-cache.js';
import { withDbCircuitBreaker } from '../../lib/resilience.js';
import {
  resolveSafeUploadPath,
  saveValidatedKycFile,
} from '../../lib/upload.js';
import { requireAuth, requireRoles } from '../../middleware/auth.js';
import { getTeacherAvailableSlots } from '../../services/slots.service.js';

class TeacherNotFoundError extends Error {
  constructor() {
    super('TEACHER_NOT_FOUND');
  }
}

export async function teacherRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/subjects', async (request, reply) => {
    return sendPublicCachedJson(
      request,
      reply,
      {
        key: 'catalog:subjects:active',
        cacheOptions: {
          ttlMs: 60_000,
          l1TtlMs: 30_000,
          tags: ['subjects', 'catalog'],
        },
      },
      async () => {
        const subjects = await withDbCircuitBreaker(() =>
          prismaRead.subject.findMany({
            where: { isActive: true },
            orderBy: [{ category: 'asc' }, { name: 'asc' }],
          }),
        );
        return { subjects };
      },
    );
  });

  app.get('/api/v1/teachers', async (request, reply) => {
    const parsed = teacherSearchQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_ERROR',
        message: 'Invalid search filters.',
        details: parsed.error.flatten(),
      });
    }

    const q = parsed.data;
    const canonicalKey = JSON.stringify({
      q: q.q ?? null,
      subjectId: q.subjectId ?? null,
      mode: q.mode ?? null,
      city: q.city ? q.city.toLowerCase() : null,
      minRateMinor: q.minRateMinor ?? null,
      maxRateMinor: q.maxRateMinor ?? null,
      minRating: q.minRating ?? null,
      verifiedOnly: q.verifiedOnly ?? null,
      sortBy: q.sortBy ?? 'rating',
      page: q.page,
      limit: q.limit,
    });

    return sendPublicCachedJson(
      request,
      reply,
      {
        key: `catalog:teachers:search:${canonicalKey}`,
        cacheOptions: {
          ttlMs: 30_000,
          l1TtlMs: 15_000,
          tags: ['teachers', 'catalog'],
        },
      },
      async () => {
        const where: Prisma.TeacherProfileWhereInput = {
          kycStatus: 'APPROVED',
          user: { status: 'ACTIVE' },
        };

        if (q.mode) {
          where.teachingMode =
            q.mode === 'HYBRID' ? 'HYBRID' : { in: [q.mode, 'HYBRID'] };
        }
        if (q.city) {
          where.city = { contains: q.city, mode: 'insensitive' };
        }
        if (q.minRateMinor !== undefined || q.maxRateMinor !== undefined) {
          where.hourlyRateMinor = {
            ...(q.minRateMinor !== undefined ? { gte: q.minRateMinor } : {}),
            ...(q.maxRateMinor !== undefined ? { lte: q.maxRateMinor } : {}),
          };
        }
        if (q.minRating !== undefined) {
          where.averageRating = { gte: q.minRating };
        }
        if (q.subjectId) {
          where.subjects = { some: { subjectId: q.subjectId } };
        }
        if (q.q) {
          where.OR = [
            { headline: { contains: q.q, mode: 'insensitive' } },
            { bio: { contains: q.q, mode: 'insensitive' } },
            { city: { contains: q.q, mode: 'insensitive' } },
            { user: { name: { contains: q.q, mode: 'insensitive' } } },
            {
              subjects: {
                some: {
                  subject: { name: { contains: q.q, mode: 'insensitive' } },
                },
              },
            },
          ];
        }

        const orderBy: Prisma.TeacherProfileOrderByWithRelationInput[] =
          q.sortBy === 'price_asc'
            ? [{ hourlyRateMinor: 'asc' }]
            : q.sortBy === 'price_desc'
              ? [{ hourlyRateMinor: 'desc' }]
              : q.sortBy === 'experience'
                ? [{ yearsExperience: 'desc' }]
                : [
                    { isFeatured: 'desc' },
                    { averageRating: 'desc' },
                    { totalReviews: 'desc' },
                  ];

        const skip = (q.page - 1) * q.limit;

        const [teachers, total] = await withDbCircuitBreaker(() =>
          Promise.all([
            prismaRead.teacherProfile.findMany({
              where,
              orderBy,
              skip,
              take: q.limit,
              include: {
                user: { select: { id: true, name: true, avatarUrl: true } },
                subjects: { include: { subject: true } },
                availabilityRules: {
                  where: { isActive: true },
                  orderBy: [{ dayOfWeek: 'asc' }, { startMinute: 'asc' }],
                },
              },
            }),
            prismaRead.teacherProfile.count({ where }),
          ]),
        );

        return {
          teachers,
          pagination: {
            page: q.page,
            limit: q.limit,
            total,
            totalPages: Math.max(1, Math.ceil(total / q.limit)),
          },
        };
      },
    );
  });

  app.get('/api/v1/teachers/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    try {
      return await sendPublicCachedJson(
        request,
        reply,
        {
          key: `catalog:teacher:${id}`,
          cacheOptions: {
            ttlMs: 30_000,
            l1TtlMs: 15_000,
            tags: ['teachers', `teacher:${id}`, 'catalog'],
          },
        },
        async () => {
          const teacher = await withDbCircuitBreaker(() =>
            prismaRead.teacherProfile.findUnique({
              where: { id },
              include: {
                user: {
                  select: { id: true, name: true, avatarUrl: true, status: true },
                },
                subjects: { include: { subject: true } },
                availabilityRules: {
                  where: { isActive: true },
                  orderBy: [{ dayOfWeek: 'asc' }, { startMinute: 'asc' }],
                },
                reviews: {
                  orderBy: { createdAt: 'desc' },
                  take: 15,
                  include: {
                    student: {
                      include: {
                        user: { select: { name: true, avatarUrl: true } },
                      },
                    },
                  },
                },
              },
            }),
          );

          if (
            !teacher ||
            teacher.user.status !== 'ACTIVE' ||
            teacher.kycStatus !== 'APPROVED'
          ) {
            throw new TeacherNotFoundError();
          }

          return { teacher };
        },
      );
    } catch (err) {
      if (err instanceof TeacherNotFoundError) {
        return reply.code(404).send({
          code: 'TEACHER_NOT_FOUND',
          message: 'Verified teacher profile not found.',
        });
      }
      throw err;
    }
  });

  app.get('/api/v1/teachers/:id/slots', async (request, reply) => {
    const { id } = request.params as { id: string };
    const querySchema = z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      duration: z.coerce.number().int().min(30).max(180).default(60),
    });

    const parsed = querySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_ERROR',
        message: 'Provide date (YYYY-MM-DD) and valid duration.',
      });
    }

    try {
      return await sendPublicCachedJson(
        request,
        reply,
        {
          key: `slots:${id}:${parsed.data.date}:${parsed.data.duration}`,
          cacheOptions: {
            ttlMs: 15_000,
            l1TtlMs: 10_000,
            tags: ['slots', `slots:${id}`, `teacher:${id}`],
          },
        },
        async () => {
          const teacher = await withDbCircuitBreaker(() =>
            prismaRead.teacherProfile.findUnique({
              where: { id },
              select: {
                id: true,
                kycStatus: true,
                user: { select: { status: true } },
              },
            }),
          );
          if (
            !teacher ||
            teacher.kycStatus !== 'APPROVED' ||
            teacher.user.status !== 'ACTIVE'
          ) {
            throw new TeacherNotFoundError();
          }

          const slots = await getTeacherAvailableSlots(
            id,
            parsed.data.date,
            parsed.data.duration,
          );
          return { slots };
        },
      );
    } catch (err) {
      if (err instanceof TeacherNotFoundError) {
        return reply.code(404).send({
          code: 'TEACHER_NOT_FOUND',
          message: 'Verified teacher profile not found.',
        });
      }
      if (err instanceof Error && err.message === 'Invalid date format') {
        return reply.code(400).send({
          code: 'INVALID_DATE',
          message: 'Invalid calendar date provided.',
        });
      }
      throw err;
    }
  });

  app.get(
    '/api/v1/teacher/profile',
    { preHandler: requireRoles('TEACHER') },
    async (request, reply) => {
      const profile = await prismaRead.teacherProfile.findUnique({
        where: { userId: request.authUser!.id },
        include: {
          subjects: { include: { subject: true } },
          documents: true,
          availabilityRules: { orderBy: [{ dayOfWeek: 'asc' }, { startMinute: 'asc' }] },
          availabilityExceptions: { orderBy: { date: 'asc' } },
        },
      });
      return reply.send({ profile });
    },
  );

  app.put(
    '/api/v1/teacher/profile',
    { preHandler: requireRoles('TEACHER') },
    async (request, reply) => {
      const parsed = teacherProfileUpdateSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Invalid teacher profile data.',
          details: parsed.error.flatten(),
        });
      }

      const data = parsed.data;
      const teacher = await prismaWrite.teacherProfile.findUnique({
        where: { userId: request.authUser!.id },
      });
      if (!teacher) {
        return reply.code(404).send({ code: 'NOT_FOUND', message: 'Teacher profile missing.' });
      }

      const uniqueSubjectIds = [...new Set(data.subjects.map((s) => s.subjectId))];
      const validSubjectsCount = await prismaWrite.subject.count({
        where: { id: { in: uniqueSubjectIds }, isActive: true },
      });
      if (validSubjectsCount !== uniqueSubjectIds.length) {
        return reply.code(400).send({
          code: 'INVALID_SUBJECT',
          message: 'One or more selected subjects are invalid or inactive.',
        });
      }

      const updated = await prismaWrite.$transaction(async (tx) => {
        await tx.teacherSubject.deleteMany({
          where: { teacherId: teacher.id },
        });

        return tx.teacherProfile.update({
          where: { id: teacher.id },
          data: {
            headline: data.headline,
            bio: data.bio,
            qualifications: data.qualifications,
            yearsExperience: data.yearsExperience,
            hourlyRateMinor: data.hourlyRateMinor,
            currency: data.currency,
            teachingMode: data.teachingMode,
            city: data.city,
            locality: data.locality,
            serviceRadiusKm: data.serviceRadiusKm,
            pack5DiscountBps: data.pack5DiscountBps,
            pack10DiscountBps: data.pack10DiscountBps,
            instantBook: data.instantBook,
            languages: data.languages,
            subjects: {
              create: data.subjects.map((s) => ({
                subjectId: s.subjectId,
                gradeLevels: s.gradeLevels,
              })),
            },
          },
          include: { subjects: { include: { subject: true } } },
        });
      });

      await invalidateTeacherCaches(teacher.id);
      enqueueAuditLog({
        actorId: request.authUser!.id,
        actorRole: 'TEACHER',
        action: 'TEACHER_PROFILE_UPDATED',
        targetType: 'TeacherProfile',
        targetId: teacher.id,
        ipAddress: request.ip,
      });

      return reply.send({ profile: updated });
    },
  );

  app.post(
    '/api/v1/teacher/submit-kyc',
    { preHandler: requireRoles('TEACHER') },
    async (request, reply) => {
      const teacher = await prismaWrite.teacherProfile.findUnique({
        where: { userId: request.authUser!.id },
        include: { documents: true, subjects: true },
      });
      if (!teacher) {
        return reply.code(404).send({ code: 'NOT_FOUND', message: 'Teacher profile missing.' });
      }
      if (teacher.subjects.length === 0 || teacher.bio.length < 30) {
        return reply.code(400).send({
          code: 'INCOMPLETE_PROFILE',
          message: 'Complete your bio, hourly rate, and at least one subject before submitting for KYC.',
        });
      }
      if (teacher.documents.length === 0) {
        return reply.code(400).send({
          code: 'KYC_DOCUMENT_REQUIRED',
          message: 'Upload at least one Government ID or Degree certificate before submitting.',
        });
      }

      const updated = await prismaWrite.teacherProfile.update({
        where: { id: teacher.id },
        data: { kycStatus: 'PENDING_REVIEW', kycNotes: null },
      });

      await Promise.all([
        invalidateTeacherCaches(teacher.id),
        invalidateAdminCaches(),
      ]);

      return reply.send({ profile: updated });
    },
  );

  app.put(
    '/api/v1/teacher/availability/rules',
    { preHandler: requireRoles('TEACHER') },
    async (request, reply) => {
      const schema = z.object({
        rules: z.array(availabilityRuleSchema).max(35),
      });
      const parsed = schema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Invalid availability rules.',
          details: parsed.error.flatten(),
        });
      }

      const teacher = await prismaWrite.teacherProfile.findUnique({
        where: { userId: request.authUser!.id },
      });
      if (!teacher) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Teacher not found.' });

      const rules = await prismaWrite.$transaction(async (tx) => {
        await tx.availabilityRule.deleteMany({ where: { teacherId: teacher.id } });
        if (parsed.data.rules.length > 0) {
          await tx.availabilityRule.createMany({
            data: parsed.data.rules.map((r) => ({
              teacherId: teacher.id,
              dayOfWeek: r.dayOfWeek,
              startMinute: r.startMinute,
              endMinute: r.endMinute,
              isActive: r.isActive,
            })),
          });
        }
        return tx.availabilityRule.findMany({
          where: { teacherId: teacher.id },
          orderBy: [{ dayOfWeek: 'asc' }, { startMinute: 'asc' }],
        });
      });

      await invalidateTeacherCaches(teacher.id);
      return reply.send({ rules });
    },
  );

  app.post(
    '/api/v1/teacher/availability/exceptions',
    { preHandler: requireRoles('TEACHER') },
    async (request, reply) => {
      const parsed = availabilityExceptionSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Invalid availability exception.',
        });
      }

      const teacher = await prismaWrite.teacherProfile.findUnique({
        where: { userId: request.authUser!.id },
      });
      if (!teacher) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Teacher not found.' });

      const exception = await prismaWrite.availabilityException.create({
        data: {
          teacherId: teacher.id,
          ...parsed.data,
        },
      });
      await invalidateTeacherSlotsCache(teacher.id);
      return reply.code(201).send({ exception });
    },
  );

  app.delete(
    '/api/v1/teacher/availability/exceptions/:exceptionId',
    { preHandler: requireRoles('TEACHER') },
    async (request, reply) => {
      const { exceptionId } = request.params as { exceptionId: string };
      const teacher = await prismaWrite.teacherProfile.findUnique({
        where: { userId: request.authUser!.id },
      });
      if (!teacher) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Teacher not found.' });

      await prismaWrite.availabilityException.deleteMany({
        where: { id: exceptionId, teacherId: teacher.id },
      });
      await invalidateTeacherSlotsCache(teacher.id);
      return reply.send({ ok: true });
    },
  );

  app.post(
    '/api/v1/teacher/documents',
    { preHandler: requireRoles('TEACHER') },
    async (request, reply) => {
      const teacher = await prismaWrite.teacherProfile.findUnique({
        where: { userId: request.authUser!.id },
      });
      if (!teacher) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Teacher not found.' });

      const file = await request.file();
      if (!file) {
        return reply.code(400).send({
          code: 'FILE_MISSING',
          message: 'Please attach a PNG, JPEG, or PDF document.',
        });
      }

      const docTypeField = file.fields?.docType;
      const rawDocType =
        docTypeField && 'value' in docTypeField
          ? String(docTypeField.value).trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 40)
          : 'GOVERNMENT_ID';
      const docType = rawDocType || 'GOVERNMENT_ID';

      try {
        const buffer = await file.toBuffer();
        if (file.file.truncated) {
          return reply.code(413).send({
            code: 'FILE_TOO_LARGE',
            message: 'Uploaded file exceeds the 5 MB limit.',
          });
        }
        const saved = await saveValidatedKycFile(buffer);
        const doc = await prismaWrite.teacherDocument.create({
          data: {
            teacherId: teacher.id,
            docType,
            originalFilename: (file.filename || 'document').slice(0, 140),
            storageKey: saved.storageKey,
            mimeType: saved.mimeType,
            sizeBytes: saved.sizeBytes,
          },
        });
        return reply.code(201).send({ document: doc });
      } catch (err) {
        const statusCode =
          typeof err === 'object' &&
          err !== null &&
          'statusCode' in err &&
          typeof (err as { statusCode?: unknown }).statusCode === 'number'
            ? (err as { statusCode: number }).statusCode
            : 400;
        return reply.code(statusCode).send({
          code: statusCode === 413 ? 'FILE_TOO_LARGE' : 'INVALID_UPLOAD',
          message: err instanceof Error ? err.message : 'File upload failed.',
        });
      }
    },
  );

  app.get(
    '/api/v1/teacher/documents/:docId/download',
    { preHandler: requireAuth, compress: false },
    async (request, reply) => {
      const { docId } = request.params as { docId: string };
      const doc = await prismaRead.teacherDocument.findUnique({
        where: { id: docId },
        include: { teacher: true },
      });
      if (!doc) {
        return reply.code(404).send({ code: 'NOT_FOUND', message: 'Document not found.' });
      }

      const isOwner = doc.teacher.userId === request.authUser!.id;
      const isAdmin = request.authUser!.role === 'ADMIN';
      if (!isOwner && !isAdmin) {
        return reply.code(403).send({ code: 'FORBIDDEN', message: 'Access denied.' });
      }

      const filePath = resolveSafeUploadPath(doc.storageKey);
      if (!fs.existsSync(filePath)) {
        return reply.code(404).send({ code: 'FILE_MISSING', message: 'Stored file missing.' });
      }

      reply.header('X-Content-Type-Options', 'nosniff');
      reply.header(
        'Content-Disposition',
        `attachment; filename="${doc.originalFilename.replace(/[^a-zA-Z0-9._-]/g, '_')}"`,
      );
      reply.type(doc.mimeType);
      return reply.send(fs.createReadStream(filePath));
    },
  );

  app.get(
    '/api/v1/teacher/earnings',
    { preHandler: requireRoles('TEACHER') },
    async (request, reply) => {
      const userId = request.authUser!.id;
      const [teacher, wallet, payouts] = await Promise.all([
        prismaRead.teacherProfile.findUnique({ where: { userId } }),
        prismaRead.wallet.findUnique({
          where: { userId },
          include: {
            ledgerEntries: { orderBy: { createdAt: 'desc' }, take: 40 },
          },
        }),
        prismaRead.payoutRequest.findMany({
          where: { teacher: { userId } },
          orderBy: { createdAt: 'desc' },
          take: 30,
        }),
      ]);

      return reply.send({ teacher, wallet, payouts });
    },
  );

  app.post(
    '/api/v1/teacher/payouts',
    { preHandler: requireRoles('TEACHER') },
    async (request, reply) => {
      const parsed = payoutRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Invalid payout request.',
          details: parsed.error.flatten(),
        });
      }

      const userId = request.authUser!.id;
      const { amountMinor, destinationType, destinationAccount } = parsed.data;

      try {
        const payout = await prismaWrite.$transaction(async (tx) => {
          const teacher = await tx.teacherProfile.findUnique({
            where: { userId },
          });
          if (!teacher) throw new Error('TEACHER_NOT_FOUND');

          const wallet = await tx.wallet.findUnique({
            where: { userId },
          });
          if (!wallet) {
            throw new Error('INSUFFICIENT_BALANCE');
          }

          const debited = await tx.wallet.updateMany({
            where: {
              id: wallet.id,
              availableMinor: { gte: amountMinor },
            },
            data: { availableMinor: { decrement: amountMinor } },
          });
          if (debited.count === 0) {
            throw new Error('INSUFFICIENT_BALANCE');
          }

          const createdPayout = await tx.payoutRequest.create({
            data: {
              teacherId: teacher.id,
              amountMinor,
              currency: wallet.currency,
              destinationType,
              destinationAccount,
              status: 'PENDING',
            },
          });

          await tx.ledgerEntry.create({
            data: {
              walletId: wallet.id,
              payoutRequestId: createdPayout.id,
              entryType: 'PAYOUT_DEBIT',
              direction: 'DEBIT',
              amountMinor,
              currency: wallet.currency,
              description: `Payout requested (${destinationType})`,
            },
          });

          await writeAuditLog(tx, {
            actorId: userId,
            actorRole: 'TEACHER',
            action: 'PAYOUT_REQUESTED',
            targetType: 'PayoutRequest',
            targetId: createdPayout.id,
            ipAddress: request.ip,
            metadata: { amountMinor, destinationType },
          });

          return createdPayout;
        });

        await invalidateAdminCaches();
        return reply.code(201).send({ payout });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Payout failed';
        if (msg === 'INSUFFICIENT_BALANCE') {
          return reply.code(400).send({
            code: 'INSUFFICIENT_BALANCE',
            message: 'Available balance is lower than requested payout amount.',
          });
        }
        throw err;
      }
    },
  );
}
