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
import { prisma } from '../../lib/prisma.js';
import { writeAuditLog } from '../../lib/audit.js';
import {
  resolveSafeUploadPath,
  saveValidatedKycFile,
} from '../../lib/upload.js';
import { requireAuth, requireRoles } from '../../middleware/auth.js';
import { getTeacherAvailableSlots } from '../../services/slots.service.js';

export async function teacherRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/subjects', async (_request, reply) => {
    const subjects = await prisma.subject.findMany({
      where: { isActive: true },
      orderBy: [{ category: 'asc' }, { name: 'asc' }],
    });
    return reply.send({ subjects });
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
            : [{ isFeatured: 'desc' }, { averageRating: 'desc' }, { totalReviews: 'desc' }];

    const skip = (q.page - 1) * q.limit;

    const [teachers, total] = await Promise.all([
      prisma.teacherProfile.findMany({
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
      prisma.teacherProfile.count({ where }),
    ]);

    return reply.send({
      teachers,
      pagination: {
        page: q.page,
        limit: q.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / q.limit)),
      },
    });
  });

  app.get('/api/v1/teachers/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const teacher = await prisma.teacherProfile.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, name: true, avatarUrl: true, status: true } },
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
              include: { user: { select: { name: true, avatarUrl: true } } },
            },
          },
        },
      },
    });

    if (!teacher || teacher.user.status !== 'ACTIVE' || teacher.kycStatus !== 'APPROVED') {
      return reply.code(404).send({
        code: 'TEACHER_NOT_FOUND',
        message: 'Verified teacher profile not found.',
      });
    }

    return reply.send({ teacher });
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

    const slots = await getTeacherAvailableSlots(
      id,
      parsed.data.date,
      parsed.data.duration,
    );
    return reply.send({ slots });
  });

  app.get(
    '/api/v1/teacher/profile',
    { preHandler: requireRoles('TEACHER') },
    async (request, reply) => {
      const profile = await prisma.teacherProfile.findUnique({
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
      const teacher = await prisma.teacherProfile.findUnique({
        where: { userId: request.authUser!.id },
      });
      if (!teacher) {
        return reply.code(404).send({ code: 'NOT_FOUND', message: 'Teacher profile missing.' });
      }

      const updated = await prisma.$transaction(async (tx) => {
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

      return reply.send({ profile: updated });
    },
  );

  app.post(
    '/api/v1/teacher/submit-kyc',
    { preHandler: requireRoles('TEACHER') },
    async (request, reply) => {
      const teacher = await prisma.teacherProfile.findUnique({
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

      const updated = await prisma.teacherProfile.update({
        where: { id: teacher.id },
        data: { kycStatus: 'PENDING_REVIEW', kycNotes: null },
      });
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

      const teacher = await prisma.teacherProfile.findUnique({
        where: { userId: request.authUser!.id },
      });
      if (!teacher) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Teacher not found.' });

      const rules = await prisma.$transaction(async (tx) => {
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

      const teacher = await prisma.teacherProfile.findUnique({
        where: { userId: request.authUser!.id },
      });
      if (!teacher) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Teacher not found.' });

      const exception = await prisma.availabilityException.create({
        data: {
          teacherId: teacher.id,
          ...parsed.data,
        },
      });
      return reply.code(201).send({ exception });
    },
  );

  app.delete(
    '/api/v1/teacher/availability/exceptions/:exceptionId',
    { preHandler: requireRoles('TEACHER') },
    async (request, reply) => {
      const { exceptionId } = request.params as { exceptionId: string };
      const teacher = await prisma.teacherProfile.findUnique({
        where: { userId: request.authUser!.id },
      });
      if (!teacher) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Teacher not found.' });

      await prisma.availabilityException.deleteMany({
        where: { id: exceptionId, teacherId: teacher.id },
      });
      return reply.send({ ok: true });
    },
  );

  app.post(
    '/api/v1/teacher/documents',
    { preHandler: requireRoles('TEACHER') },
    async (request, reply) => {
      const teacher = await prisma.teacherProfile.findUnique({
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
      const docType =
        docTypeField && 'value' in docTypeField
          ? String(docTypeField.value).slice(0, 40)
          : 'GOVERNMENT_ID';

      const buffer = await file.toBuffer();
      try {
        const saved = await saveValidatedKycFile(buffer);
        const doc = await prisma.teacherDocument.create({
          data: {
            teacherId: teacher.id,
            docType,
            originalFilename: file.filename.slice(0, 140),
            storageKey: saved.storageKey,
            mimeType: saved.mimeType,
            sizeBytes: saved.sizeBytes,
          },
        });
        return reply.code(201).send({ document: doc });
      } catch (err) {
        return reply.code(400).send({
          code: 'INVALID_UPLOAD',
          message: err instanceof Error ? err.message : 'File upload failed.',
        });
      }
    },
  );

  app.get(
    '/api/v1/teacher/documents/:docId/download',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { docId } = request.params as { docId: string };
      const doc = await prisma.teacherDocument.findUnique({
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
        prisma.teacherProfile.findUnique({ where: { userId } }),
        prisma.wallet.findUnique({
          where: { userId },
          include: {
            ledgerEntries: { orderBy: { createdAt: 'desc' }, take: 40 },
          },
        }),
        prisma.payoutRequest.findMany({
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
        const payout = await prisma.$transaction(async (tx) => {
          const teacher = await tx.teacherProfile.findUnique({
            where: { userId },
          });
          if (!teacher) throw new Error('TEACHER_NOT_FOUND');

          const wallet = await tx.wallet.findUnique({
            where: { userId },
          });
          if (!wallet || wallet.availableMinor < amountMinor) {
            throw new Error('INSUFFICIENT_BALANCE');
          }

          await tx.wallet.update({
            where: { id: wallet.id },
            data: { availableMinor: { decrement: amountMinor } },
          });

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
