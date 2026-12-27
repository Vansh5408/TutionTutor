import crypto from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { hashPassword } from '../src/lib/crypto.js';
import { signAccessToken } from '../src/lib/jwt.js';

// Stateful, transactional in-memory Prisma engine for deep route & concurrency integration tests
const state = vi.hoisted(() => {
  let seq = 1;
  const nextId = (prefix: string) => `${prefix}_${seq++}`;

  const db = {
    users: [] as any[],
    studentProfiles: [] as any[],
    teacherProfiles: [] as any[],
    subjects: [] as any[],
    teacherSubjects: [] as any[],
    availabilityRules: [] as any[],
    availabilityExceptions: [] as any[],
    bookings: [] as any[],
    bookingOtps: [] as any[],
    paymentTransactions: [] as any[],
    idempotencyRecords: [] as any[],
    wallets: [] as any[],
    ledgerEntries: [] as any[],
    payoutRequests: [] as any[],
    disputes: [] as any[],
    promoCodes: [] as any[],
    platformSettings: [] as any[],
    notifications: [] as any[],
    auditLogs: [] as any[],
    refreshTokens: [] as any[],
    favoriteTeachers: [] as any[],
    reviews: [] as any[],
    sessionNotes: [] as any[],
    classroomMessages: [] as any[],
  };

  function matchWhere(row: any, where: any): boolean {
    if (!where) return true;
    for (const [k, v] of Object.entries(where)) {
      if (v === undefined) continue;
      if (k === 'OR' && Array.isArray(v)) {
        if (!v.some((sub) => matchWhere(row, sub))) return false;
        continue;
      }
      if (k === 'userId_teacherId' && typeof v === 'object' && v !== null) {
        if (row.userId !== (v as any).userId || row.teacherId !== (v as any).teacherId) {
          return false;
        }
        continue;
      }
      if (k === 'teacherId_subjectId' && typeof v === 'object' && v !== null) {
        if (row.teacherId !== (v as any).teacherId || row.subjectId !== (v as any).subjectId) {
          return false;
        }
        continue;
      }
      if (k === 'bookingId_otpType' && typeof v === 'object' && v !== null) {
        if (row.bookingId !== (v as any).bookingId || row.otpType !== (v as any).otpType) {
          return false;
        }
        continue;
      }
      if (k === 'teacher' && typeof v === 'object' && v !== null) {
        const tp = db.teacherProfiles.find((t) => t.id === row.teacherId);
        if (!tp || !matchWhere(tp, v)) return false;
        continue;
      }
      if (k === 'student' && typeof v === 'object' && v !== null) {
        const sp = db.studentProfiles.find((s) => s.id === row.studentId);
        if (!sp || !matchWhere(sp, v)) return false;
        continue;
      }
      if (k === 'user' && typeof v === 'object' && v !== null) {
        const u = db.users.find((x) => x.id === row.userId);
        if (!u || !matchWhere(u, v)) return false;
        continue;
      }

      const val = row[k];
      if (v === null) {
        if (val !== null && val !== undefined) return false;
        continue;
      }
      if (typeof v === 'object' && !(v instanceof Date)) {
        const cond = v as Record<string, any>;
        if ('in' in cond && !cond.in.includes(val)) return false;
        if ('not' in cond && val === cond.not) return false;
        if ('gte' in cond && !(val >= cond.gte)) return false;
        if ('gt' in cond && !(val > cond.gt)) return false;
        if ('lte' in cond && !(val <= cond.lte)) return false;
        if ('lt' in cond && !(val < cond.lt)) return false;
        if ('contains' in cond) {
          const hay = String(val ?? '').toLowerCase();
          const needle = String(cond.contains).toLowerCase();
          if (!hay.includes(needle)) return false;
        }
        continue;
      }
      if (val !== v) return false;
    }
    return true;
  }

  function applyUpdate(row: any, data: any) {
    for (const [k, v] of Object.entries(data)) {
      if (v === undefined) continue;
      if (typeof v === 'object' && v !== null && !(v instanceof Date)) {
        if ('increment' in v) {
          row[k] = Number(row[k] ?? 0) + Number((v as any).increment);
          continue;
        }
        if ('decrement' in v) {
          row[k] = Number(row[k] ?? 0) - Number((v as any).decrement);
          continue;
        }
      }
      row[k] = v;
    }
    if ('updatedAt' in row) row.updatedAt = new Date();
  }

  function hydrateBooking(b: any, include?: any) {
    if (!b) return null;
    const out: any = { ...b };
    if (include?.subject) {
      out.subject = db.subjects.find((s) => s.id === b.subjectId) ?? null;
    }
    if (include?.student) {
      const sp = db.studentProfiles.find((s) => s.id === b.studentId) ?? null;
      if (sp && include.student?.include?.user) {
        out.student = { ...sp, user: db.users.find((u) => u.id === sp.userId) ?? null };
      } else {
        out.student = sp;
      }
    }
    if (include?.teacher) {
      const tp = db.teacherProfiles.find((t) => t.id === b.teacherId) ?? null;
      if (tp && include.teacher?.include?.user) {
        out.teacher = { ...tp, user: db.users.find((u) => u.id === tp.userId) ?? null };
      } else {
        out.teacher = tp;
      }
    }
    if (include?.otps) {
      out.otps = db.bookingOtps.filter((o) => o.bookingId === b.id).map((o) => ({ ...o }));
    }
    if (include?.paymentTransaction) {
      out.paymentTransaction =
        db.paymentTransactions.find((p) => p.bookingId === b.id) ?? null;
    }
    if (include?.sessionNote) {
      out.sessionNote = db.sessionNotes.find((n) => n.bookingId === b.id) ?? null;
    }
    if (include?.review) {
      out.review = db.reviews.find((r) => r.bookingId === b.id) ?? null;
    }
    if (include?.dispute) {
      out.dispute = db.disputes.find((d) => d.bookingId === b.id) ?? null;
    }
    return out;
  }

  function hydrateTeacher(tp: any, include?: any) {
    if (!tp) return null;
    const out: any = { ...tp };
    if (include?.user) {
      out.user = db.users.find((u) => u.id === tp.userId) ?? null;
    }
    if (include?.subjects) {
      out.subjects = db.teacherSubjects
        .filter((ts) => ts.teacherId === tp.id)
        .map((ts) => ({
          ...ts,
          subject: db.subjects.find((s) => s.id === ts.subjectId) ?? null,
        }));
    }
    if (include?.documents) {
      out.documents = [];
    }
    if (include?.availabilityRules) {
      out.availabilityRules = db.availabilityRules.filter((r) => r.teacherId === tp.id);
    }
    return out;
  }

  function hydrateDispute(d: any, include?: any) {
    if (!d) return null;
    const out: any = { ...d };
    if (include?.openedBy) {
      out.openedBy = db.users.find((u) => u.id === d.openedById) ?? null;
    }
    if (include?.booking) {
      const b = db.bookings.find((x) => x.id === d.bookingId);
      out.booking = b ? hydrateBooking(b, include.booking.include) : null;
    }
    return out;
  }

  let txQueue = Promise.resolve();

  const prismaMock: any = {
    $queryRaw: vi.fn(async () => [{ id: 'locked' }]),
    $disconnect: vi.fn(async () => undefined),
    $transaction: async (fn: (tx: any) => Promise<any>) => {
      let release!: () => void;
      const prev = txQueue;
      txQueue = new Promise<void>((res) => {
        release = res;
      });
      await prev;
      const snapshot = structuredClone(db);
      try {
        return await fn(prismaMock);
      } catch (err) {
        for (const key of Object.keys(db) as Array<keyof typeof db>) {
          db[key].length = 0;
          db[key].push(...snapshot[key]);
        }
        throw err;
      } finally {
        release();
      }
    },

    user: {
      findUnique: vi.fn(async ({ where, include, select }: any) => {
        const u = db.users.find((x) => matchWhere(x, where));
        if (!u) return null;
        const out: any = { ...u };
        if (include?.studentProfile) {
          out.studentProfile = db.studentProfiles.find((s) => s.userId === u.id) ?? null;
        }
        if (include?.teacherProfile) {
          out.teacherProfile = db.teacherProfiles.find((t) => t.userId === u.id) ?? null;
        }
        if (select) {
          const picked: any = {};
          for (const k of Object.keys(select)) {
            if (k === 'studentProfile') {
              picked.studentProfile = db.studentProfiles.find((s) => s.userId === u.id) ?? null;
            } else if (k === 'teacherProfile') {
              picked.teacherProfile = db.teacherProfiles.find((t) => t.userId === u.id) ?? null;
            } else if (k === 'wallet') {
              picked.wallet = db.wallets.find((w) => w.userId === u.id) ?? null;
            } else {
              picked[k] = out[k];
            }
          }
          return picked;
        }
        return out;
      }),
      findMany: vi.fn(async ({ where }: any = {}) =>
        db.users.filter((u) => matchWhere(u, where)).map((u) => ({ ...u })),
      ),
      count: vi.fn(async ({ where }: any = {}) =>
        db.users.filter((u) => matchWhere(u, where)).length,
      ),
      create: vi.fn(async ({ data }: any) => {
        const row = {
          id: nextId('usr'),
          status: 'ACTIVE',
          totpEnabled: false,
          totpSecretEncrypted: null,
          failedLoginAttempts: 0,
          lockedUntil: null,
          lastLoginAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        db.users.push(row);
        return { ...row };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const row = db.users.find((u) => matchWhere(u, where));
        if (!row) throw Object.assign(new Error('Not found'), { code: 'P2025' });
        applyUpdate(row, data);
        return { ...row };
      }),
    },

    studentProfile: {
      findUnique: vi.fn(async ({ where }: any) =>
        db.studentProfiles.find((s) => matchWhere(s, where)) ?? null,
      ),
    },

    teacherProfile: {
      findUnique: vi.fn(async ({ where, include, select }: any) => {
        const tp = db.teacherProfiles.find((t) => matchWhere(t, where));
        if (!tp) return null;
        if (select) {
          const hydrated = hydrateTeacher(tp, {
            user: Boolean(select.user),
            subjects: Boolean(select.subjects),
            availabilityRules: Boolean(select.availabilityRules),
          });
          const picked: any = {};
          for (const k of Object.keys(select)) {
            picked[k] = hydrated[k];
          }
          return picked;
        }
        return hydrateTeacher(tp, include);
      }),
      findMany: vi.fn(async ({ where, include }: any = {}) =>
        db.teacherProfiles
          .filter((t) => matchWhere(t, where))
          .map((t) => hydrateTeacher(t, include)),
      ),
      count: vi.fn(async ({ where }: any = {}) =>
        db.teacherProfiles.filter((t) => matchWhere(t, where)).length,
      ),
      update: vi.fn(async ({ where, data }: any) => {
        const tp = db.teacherProfiles.find((t) => matchWhere(t, where));
        if (!tp) throw Object.assign(new Error('Not found'), { code: 'P2025' });
        applyUpdate(tp, data);
        return { ...tp };
      }),
    },

    availabilityRule: {
      findMany: vi.fn(async ({ where }: any = {}) =>
        db.availabilityRules.filter((r) => matchWhere(r, where)),
      ),
    },

    availabilityException: {
      findMany: vi.fn(async ({ where }: any = {}) =>
        db.availabilityExceptions.filter((e) => matchWhere(e, where)),
      ),
    },

    teacherSubject: {
      findUnique: vi.fn(async ({ where, include }: any) => {
        const ts = db.teacherSubjects.find((x) => matchWhere(x, where));
        if (!ts) return null;
        return {
          ...ts,
          ...(include?.subject
            ? { subject: db.subjects.find((s) => s.id === ts.subjectId) ?? null }
            : {}),
        };
      }),
    },

    subject: {
      findMany: vi.fn(async ({ where }: any = {}) =>
        db.subjects.filter((s) => matchWhere(s, where)),
      ),
      findUnique: vi.fn(async ({ where }: any) =>
        db.subjects.find((s) => matchWhere(s, where)) ?? null,
      ),
      count: vi.fn(async ({ where }: any = {}) =>
        db.subjects.filter((s) => matchWhere(s, where)).length,
      ),
    },

    promoCode: {
      findUnique: vi.fn(async ({ where }: any) =>
        db.promoCodes.find((p) => matchWhere(p, where)) ?? null,
      ),
      updateMany: vi.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const p of db.promoCodes) {
          if (matchWhere(p, where)) {
            if (where?.usedCount?.lt !== undefined && !(p.usedCount < p.maxUses)) {
              continue;
            }
            applyUpdate(p, data);
            count++;
          }
        }
        return { count };
      }),
    },

    platformSetting: {
      findUnique: vi.fn(async ({ where }: any) =>
        db.platformSettings.find((s) => matchWhere(s, where)) ?? null,
      ),
      upsert: vi.fn(async ({ where, update, create }: any) => {
        const existing = db.platformSettings.find((s) => matchWhere(s, where));
        if (existing) {
          applyUpdate(existing, update);
          return { ...existing };
        }
        const row = { id: 'default', updatedAt: new Date(), ...create };
        db.platformSettings.push(row);
        return { ...row };
      }),
    },

    wallet: {
      findUnique: vi.fn(async ({ where }: any) =>
        db.wallets.find((w) => matchWhere(w, where)) ?? null,
      ),
      upsert: vi.fn(async ({ where, update, create }: any) => {
        const existing = db.wallets.find((w) => matchWhere(w, where));
        if (existing) {
          applyUpdate(existing, update);
          return { ...existing };
        }
        const row = {
          id: nextId('wal'),
          availableMinor: 0,
          pendingEscrowMinor: 0,
          currency: 'INR',
          updatedAt: new Date(),
          ...create,
        };
        db.wallets.push(row);
        return { ...row };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const w = db.wallets.find((x) => matchWhere(x, where));
        if (!w) throw new Error('WALLET_NOT_FOUND');
        applyUpdate(w, data);
        return { ...w };
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const w of db.wallets) {
          if (matchWhere(w, where)) {
            applyUpdate(w, data);
            count++;
          }
        }
        return { count };
      }),
    },

    ledgerEntry: {
      create: vi.fn(async ({ data }: any) => {
        const row = { id: nextId('led'), createdAt: new Date(), ...data };
        db.ledgerEntries.push(row);
        return { ...row };
      }),
      createMany: vi.fn(async ({ data }: any) => {
        for (const item of data) {
          db.ledgerEntries.push({ id: nextId('led'), createdAt: new Date(), ...item });
        }
        return { count: data.length };
      }),
    },

    booking: {
      findFirst: vi.fn(async ({ where, include }: any) => {
        const b = db.bookings.find((x) => matchWhere(x, where));
        return hydrateBooking(b, include);
      }),
      findUnique: vi.fn(async ({ where, include }: any) => {
        const b = db.bookings.find((x) => matchWhere(x, where));
        return hydrateBooking(b, include);
      }),
      findMany: vi.fn(async ({ where, include, select }: any = {}) =>
        db.bookings
          .filter((b) => matchWhere(b, where))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .map((b) => {
            if (!select) return hydrateBooking(b, include);
            const hydrated = hydrateBooking(b, {
              subject: Boolean(select.subject),
              student: Boolean(select.student),
              teacher: Boolean(select.teacher),
            });
            const picked: any = {};
            for (const k of Object.keys(select)) {
              picked[k] = hydrated[k];
            }
            return picked;
          }),
      ),
      count: vi.fn(async ({ where }: any = {}) =>
        db.bookings.filter((b) => matchWhere(b, where)).length,
      ),
      aggregate: vi.fn(async ({ where }: any = {}) => {
        const rows = db.bookings.filter((b) => matchWhere(b, where));
        return {
          _sum: {
            totalPaidMinor: rows.reduce((s, r) => s + r.totalPaidMinor, 0),
            platformCommissionMinor: rows.reduce(
              (s, r) => s + r.platformCommissionMinor,
              0,
            ),
          },
          _count: { id: rows.length },
        };
      }),
      create: vi.fn(async ({ data, include }: any) => {
        const row = {
          id: nextId('bkg'),
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        db.bookings.push(row);
        return hydrateBooking(row, include);
      }),
      update: vi.fn(async ({ where, data, include }: any) => {
        const b = db.bookings.find((x) => matchWhere(x, where));
        if (!b) throw Object.assign(new Error('Not found'), { code: 'P2025' });
        applyUpdate(b, data);
        return hydrateBooking(b, include);
      }),
    },

    bookingOtp: {
      findUnique: vi.fn(async ({ where }: any) =>
        db.bookingOtps.find((o) => matchWhere(o, where)) ?? null,
      ),
      createMany: vi.fn(async ({ data }: any) => {
        for (const item of data) {
          db.bookingOtps.push({
            id: nextId('otp'),
            attempts: 0,
            maxAttempts: 5,
            verifiedAt: null,
            createdAt: new Date(),
            ...item,
          });
        }
        return { count: data.length };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const o = db.bookingOtps.find((x) => matchWhere(x, where));
        if (!o) throw new Error('OTP_NOT_FOUND');
        applyUpdate(o, data);
        return { ...o };
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const o of db.bookingOtps) {
          if (matchWhere(o, where)) {
            applyUpdate(o, data);
            count++;
          }
        }
        return { count };
      }),
    },

    paymentTransaction: {
      create: vi.fn(async ({ data }: any) => {
        if (db.paymentTransactions.some((p) => p.bookingId === data.bookingId)) {
          throw Object.assign(new Error('Duplicate'), { code: 'P2002' });
        }
        const row = {
          id: nextId('ptx'),
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        db.paymentTransactions.push(row);
        return { ...row };
      }),
    },

    idempotencyRecord: {
      findUnique: vi.fn(async ({ where }: any) =>
        db.idempotencyRecords.find((r) => matchWhere(r, where)) ?? null,
      ),
      upsert: vi.fn(async ({ where, update, create }: any) => {
        const existing = db.idempotencyRecords.find((r) => matchWhere(r, where));
        if (existing) {
          applyUpdate(existing, update);
          return { ...existing };
        }
        const row = { id: nextId('idem'), createdAt: new Date(), ...create };
        db.idempotencyRecords.push(row);
        return { ...row };
      }),
    },

    refreshToken: {
      findUnique: vi.fn(async ({ where, include }: any) => {
        const rt = db.refreshTokens.find((x) => matchWhere(x, where));
        if (!rt) return null;
        return {
          ...rt,
          ...(include?.user
            ? { user: db.users.find((u) => u.id === rt.userId) ?? null }
            : {}),
        };
      }),
      findMany: vi.fn(async ({ where, select }: any = {}) =>
        db.refreshTokens
          .filter((x) => matchWhere(x, where))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .map((row) => {
            if (!select) return { ...row };
            const out: any = {};
            for (const k of Object.keys(select)) out[k] = row[k];
            return out;
          }),
      ),
      create: vi.fn(async ({ data }: any) => {
        const row = {
          id: nextId('rt'),
          revokedAt: null,
          replacedByTokenId: null,
          createdAt: new Date(),
          ...data,
        };
        db.refreshTokens.push(row);
        return { ...row };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const rt = db.refreshTokens.find((x) => matchWhere(x, where));
        if (!rt) throw new Error('NOT_FOUND');
        applyUpdate(rt, data);
        return { ...rt };
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const rt of db.refreshTokens) {
          if (matchWhere(rt, where)) {
            applyUpdate(rt, data);
            count++;
          }
        }
        return { count };
      }),
    },

    favoriteTeacher: {
      findMany: vi.fn(async ({ where, include }: any = {}) =>
        db.favoriteTeachers
          .filter((f) => matchWhere(f, where))
          .map((f) => ({
            ...f,
            ...(include?.teacher
              ? {
                  teacher: hydrateTeacher(
                    db.teacherProfiles.find((t) => t.id === f.teacherId),
                    include.teacher.include,
                  ),
                }
              : {}),
          })),
      ),
      upsert: vi.fn(async ({ where, create, include }: any) => {
        const existing = db.favoriteTeachers.find((f) => matchWhere(f, where));
        const row =
          existing ??
          (() => {
            const created = { id: nextId('fav'), createdAt: new Date(), ...create };
            db.favoriteTeachers.push(created);
            return created;
          })();
        return {
          ...row,
          ...(include?.teacher
            ? {
                teacher: hydrateTeacher(
                  db.teacherProfiles.find((t) => t.id === row.teacherId),
                  include.teacher.include,
                ),
              }
            : {}),
        };
      }),
      deleteMany: vi.fn(async ({ where }: any) => {
        const before = db.favoriteTeachers.length;
        db.favoriteTeachers = db.favoriteTeachers.filter((f) => !matchWhere(f, where));
        return { count: before - db.favoriteTeachers.length };
      }),
    },

    notification: {
      findMany: vi.fn(async ({ where }: any = {}) =>
        db.notifications
          .filter((n) => matchWhere(n, where))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
      ),
      count: vi.fn(async ({ where }: any = {}) =>
        db.notifications.filter((n) => matchWhere(n, where)).length,
      ),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: nextId('ntf'), isRead: false, createdAt: new Date(), ...data };
        db.notifications.push(row);
        return { ...row };
      }),
      createMany: vi.fn(async ({ data }: any) => {
        for (const item of data) {
          db.notifications.push({
            id: nextId('ntf'),
            isRead: false,
            createdAt: new Date(),
            ...item,
          });
        }
        return { count: data.length };
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const n of db.notifications) {
          if (matchWhere(n, where)) {
            applyUpdate(n, data);
            count++;
          }
        }
        return { count };
      }),
    },

    payoutRequest: {
      findMany: vi.fn(async ({ where }: any = {}) =>
        db.payoutRequests.filter((p) => matchWhere(p, where)),
      ),
      findUnique: vi.fn(async ({ where, include }: any) => {
        const p = db.payoutRequests.find((x) => matchWhere(x, where));
        if (!p) return null;
        return {
          ...p,
          ...(include?.teacher
            ? { teacher: db.teacherProfiles.find((t) => t.id === p.teacherId) ?? null }
            : {}),
        };
      }),
      count: vi.fn(async ({ where }: any = {}) =>
        db.payoutRequests.filter((p) => matchWhere(p, where)).length,
      ),
      create: vi.fn(async ({ data }: any) => {
        const row = {
          id: nextId('pay'),
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        db.payoutRequests.push(row);
        return { ...row };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const p = db.payoutRequests.find((x) => matchWhere(x, where));
        if (!p) throw new Error('PAYOUT_NOT_FOUND');
        applyUpdate(p, data);
        return { ...p };
      }),
    },

    dispute: {
      findUnique: vi.fn(async ({ where, include }: any) => {
        const d = db.disputes.find((x) => matchWhere(x, where));
        return hydrateDispute(d, include);
      }),
      findMany: vi.fn(async ({ where, include }: any = {}) =>
        db.disputes
          .filter((d) => matchWhere(d, where))
          .map((d) => hydrateDispute(d, include)),
      ),
      count: vi.fn(async ({ where }: any = {}) =>
        db.disputes.filter((d) => matchWhere(d, where)).length,
      ),
      create: vi.fn(async ({ data }: any) => {
        const row = {
          id: nextId('dsp'),
          status: 'OPEN',
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        db.disputes.push(row);
        return { ...row };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const d = db.disputes.find((x) => matchWhere(x, where));
        if (!d) throw new Error('DISPUTE_NOT_FOUND');
        applyUpdate(d, data);
        return { ...d };
      }),
    },

    auditLog: {
      create: vi.fn(async ({ data }: any) => {
        const row = { id: nextId('aud'), createdAt: new Date(), ...data };
        db.auditLogs.push(row);
        return { ...row };
      }),
    },
  };

  return { db, prismaMock };
});

vi.mock('../src/lib/prisma.js', () => ({
  prisma: state.prismaMock,
}));

import { appCache } from '../src/lib/cache.js';
import { resilience } from '../src/lib/resilience.js';
import { buildApp } from '../src/app.js';

describe('TutorPulse API Deep Integration Suite', () => {
  let app: FastifyInstance;
  let studentToken: string;
  let student2Token: string;
  let teacherToken: string;
  let adminToken: string;
  let sharedPasswordHash: string;

  async function resetFixture() {
    appCache.clearLocal();
    appCache.resetStats();
    resilience.reset();
    const { db } = state;
    db.users.length = 0;
    db.studentProfiles.length = 0;
    db.teacherProfiles.length = 0;
    db.subjects.length = 0;
    db.teacherSubjects.length = 0;
    db.availabilityRules.length = 0;
    db.availabilityExceptions.length = 0;
    db.bookings.length = 0;
    db.bookingOtps.length = 0;
    db.paymentTransactions.length = 0;
    db.idempotencyRecords.length = 0;
    db.wallets.length = 0;
    db.ledgerEntries.length = 0;
    db.payoutRequests.length = 0;
    db.disputes.length = 0;
    db.promoCodes.length = 0;
    db.platformSettings.length = 0;
    db.notifications.length = 0;
    db.auditLogs.length = 0;
    db.refreshTokens.length = 0;
    db.favoriteTeachers.length = 0;
    db.reviews.length = 0;
    db.sessionNotes.length = 0;
    db.classroomMessages.length = 0;

    db.platformSettings.push({
      id: 'default',
      platformCommissionBps: 1500,
      fullRefundHours: 12,
      partialRefundMinHours: 2,
      partialRefundFeeBps: 5000,
      maintenanceBanner: null,
      updatedAt: new Date(),
    });

    db.users.push(
      {
        id: 'user_student_1',
        email: 'student1@tutorpulse.local',
        name: 'Riya Verma',
        passwordHash: sharedPasswordHash,
        role: 'STUDENT',
        status: 'ACTIVE',
        preferredCurrency: 'INR',
        totpEnabled: false,
        failedLoginAttempts: 0,
        lockedUntil: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: 'user_student_2',
        email: 'student2@tutorpulse.local',
        name: 'Kabir Guest',
        passwordHash: sharedPasswordHash,
        role: 'STUDENT',
        status: 'ACTIVE',
        preferredCurrency: 'INR',
        totpEnabled: false,
        failedLoginAttempts: 0,
        lockedUntil: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: 'user_teacher_1',
        email: 'ananya.math@tutorpulse.local',
        name: 'Dr. Ananya Krishnan',
        passwordHash: sharedPasswordHash,
        role: 'TEACHER',
        status: 'ACTIVE',
        preferredCurrency: 'INR',
        totpEnabled: false,
        failedLoginAttempts: 0,
        lockedUntil: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: 'user_teacher_pending',
        email: 'pending.teacher@tutorpulse.local',
        name: 'Sneha Nair',
        passwordHash: sharedPasswordHash,
        role: 'TEACHER',
        status: 'ACTIVE',
        preferredCurrency: 'INR',
        totpEnabled: false,
        failedLoginAttempts: 0,
        lockedUntil: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: 'user_admin_1',
        email: 'admin@tutorpulse.local',
        name: 'Aarav Sharma',
        passwordHash: sharedPasswordHash,
        role: 'ADMIN',
        status: 'ACTIVE',
        preferredCurrency: 'INR',
        totpEnabled: false,
        failedLoginAttempts: 0,
        lockedUntil: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    );

    db.studentProfiles.push(
      { id: 'sp_1', userId: 'user_student_1', city: 'Bengaluru', createdAt: new Date() },
      { id: 'sp_2', userId: 'user_student_2', city: 'Mumbai', createdAt: new Date() },
    );

    db.teacherProfiles.push(
      {
        id: 'tp_1',
        userId: 'user_teacher_1',
        headline: 'PhD Math Tutor',
        bio: '9+ years teaching calculus and linear algebra.',
        qualifications: 'PhD IIT Madras',
        yearsExperience: 9,
        hourlyRateMinor: 100000, // ₹1,000/hr for crisp math assertions
        currency: 'INR',
        teachingMode: 'HYBRID',
        city: 'Bengaluru',
        pack5DiscountBps: 800,
        pack10DiscountBps: 1500,
        kycStatus: 'APPROVED',
        isFeatured: true,
        averageRating: 4.9,
        totalReviews: 20,
        totalCompletedHours: 100,
        updatedAt: new Date(),
      },
      {
        id: 'tp_pending',
        userId: 'user_teacher_pending',
        headline: 'Biology Tutor',
        bio: 'Pending KYC teacher.',
        qualifications: 'M.Sc.',
        yearsExperience: 3,
        hourlyRateMinor: 55000,
        currency: 'INR',
        teachingMode: 'HYBRID',
        city: 'Kochi',
        pack5DiscountBps: 800,
        pack10DiscountBps: 1500,
        kycStatus: 'PENDING_REVIEW',
        isFeatured: false,
        averageRating: 0,
        totalReviews: 0,
        totalCompletedHours: 0,
        updatedAt: new Date(),
      },
    );

    db.subjects.push(
      { id: 'subj_math', name: 'Mathematics', slug: 'mathematics', category: 'STEM', isActive: true },
      { id: 'subj_bio', name: 'Biology', slug: 'biology', category: 'Medical', isActive: true },
    );

    db.teacherSubjects.push({
      id: 'ts_1',
      teacherId: 'tp_1',
      subjectId: 'subj_math',
      gradeLevels: ['Class 12', 'JEE'],
    });

    db.wallets.push(
      { id: 'wal_s1', userId: 'user_student_1', currency: 'INR', availableMinor: 500000, pendingEscrowMinor: 0 },
      { id: 'wal_t1', userId: 'user_teacher_1', currency: 'INR', availableMinor: 0, pendingEscrowMinor: 0 },
    );

    db.promoCodes.push(
      {
        id: 'promo_welcome',
        code: 'WELCOME15',
        discountType: 'PERCENT',
        value: 15,
        maxDiscountMinor: 30000,
        minOrderMinor: 30000,
        maxUses: 100,
        usedCount: 0,
        isActive: true,
        expiresAt: null,
      },
      {
        id: 'promo_expired',
        code: 'OLDCODE',
        discountType: 'FLAT',
        value: 10000,
        maxDiscountMinor: null,
        minOrderMinor: 0,
        maxUses: 50,
        usedCount: 0,
        isActive: true,
        expiresAt: new Date(Date.now() - 86400_000),
      },
    );
  }

  function futureIso(hoursFromNow: number): string {
    return new Date(Date.now() + hoursFromNow * 60 * 60 * 1000).toISOString();
  }

  beforeAll(async () => {
    sharedPasswordHash = await hashPassword('Pass@123456');
    app = await buildApp();
    await app.ready();

    studentToken = await signAccessToken({
      sub: 'user_student_1',
      role: 'STUDENT',
      email: 'student1@tutorpulse.local',
      name: 'Riya Verma',
    });
    student2Token = await signAccessToken({
      sub: 'user_student_2',
      role: 'STUDENT',
      email: 'student2@tutorpulse.local',
      name: 'Kabir Guest',
    });
    teacherToken = await signAccessToken({
      sub: 'user_teacher_1',
      role: 'TEACHER',
      email: 'ananya.math@tutorpulse.local',
      name: 'Dr. Ananya Krishnan',
    });
    adminToken = await signAccessToken({
      sub: 'user_admin_1',
      role: 'ADMIN',
      email: 'admin@tutorpulse.local',
      name: 'Aarav Sharma',
    });
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetFixture();
  });

  it('creates bookings with server-computed pricing, enforces subject validity, and rejects concurrent overlap with 409', async () => {
    // Mismatched subject rejected
    const badSubject = await app.inject({
      method: 'POST',
      url: '/api/v1/bookings',
      headers: { authorization: `Bearer ${studentToken}` },
      payload: {
        teacherId: 'tp_1',
        subjectId: 'subj_bio',
        startTime: futureIso(24),
        durationMinutes: 60,
        mode: 'ONLINE',
      },
    });
    expect(badSubject.statusCode).toBe(400);
    expect(badSubject.json().code).toBe('TEACHER_SUBJECT_MISMATCH');

    // Concurrent booking attempts for overlapping time slots
    const slotStart = futureIso(30);
    const overlapStart = new Date(new Date(slotStart).getTime() + 30 * 60_000).toISOString();

    const [res1, res2] = await Promise.all([
      app.inject({
        method: 'POST',
        url: '/api/v1/bookings',
        headers: { authorization: `Bearer ${studentToken}` },
        payload: {
          teacherId: 'tp_1',
          subjectId: 'subj_math',
          startTime: slotStart,
          durationMinutes: 60,
          mode: 'ONLINE',
          promoCode: 'WELCOME15',
        },
      }),
      app.inject({
        method: 'POST',
        url: '/api/v1/bookings',
        headers: { authorization: `Bearer ${student2Token}` },
        payload: {
          teacherId: 'tp_1',
          subjectId: 'subj_math',
          startTime: overlapStart,
          durationMinutes: 60,
          mode: 'ONLINE',
        },
      }),
    ]);

    const codes = [res1.statusCode, res2.statusCode].sort();
    expect(codes).toEqual([201, 409]);
    const winner = res1.statusCode === 201 ? res1 : res2;
    const loser = res1.statusCode === 409 ? res1 : res2;

    expect(loser.json().code).toBe('SLOT_ALREADY_BOOKED');
    if (winner === res1) {
      // ₹1,000 - 15% promo (₹150) = ₹850 (85000 minor)
      expect(winner.json().booking.totalPaidMinor).toBe(85000);
      expect(state.db.promoCodes[0].usedCount).toBe(1);
    }
  });

  it('replays identical idempotency keys and rejects cross-endpoint/cross-user key reuse with 409', async () => {
    const idemKey = `idem_${crypto.randomUUID()}`;
    const payload = {
      teacherId: 'tp_1',
      subjectId: 'subj_math',
      startTime: futureIso(40),
      durationMinutes: 60,
      mode: 'ONLINE',
    };

    const first = await app.inject({
      method: 'POST',
      url: '/api/v1/bookings',
      headers: {
        authorization: `Bearer ${studentToken}`,
        'idempotency-key': idemKey,
      },
      payload,
    });
    expect(first.statusCode).toBe(201);
    const firstId = first.json().booking.id;

    // Exact replay returns same booking without creating a duplicate
    const replay = await app.inject({
      method: 'POST',
      url: '/api/v1/bookings',
      headers: {
        authorization: `Bearer ${studentToken}`,
        'idempotency-key': idemKey,
      },
      payload,
    });
    expect(replay.statusCode).toBe(201);
    expect(replay.json().booking.id).toBe(firstId);
    expect(state.db.bookings).toHaveLength(1);

    // Different user with same idempotency key -> 409 IDEMPOTENCY_CONFLICT
    const crossUser = await app.inject({
      method: 'POST',
      url: '/api/v1/bookings',
      headers: {
        authorization: `Bearer ${student2Token}`,
        'idempotency-key': idemKey,
      },
      payload,
    });
    expect(crossUser.statusCode).toBe(409);
    expect(crossUser.json().code).toBe('IDEMPOTENCY_CONFLICT');

    // Same user but different endpoint with same key -> 409 IDEMPOTENCY_CONFLICT
    const crossEndpoint = await app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${firstId}/checkout`,
      headers: {
        authorization: `Bearer ${studentToken}`,
        'idempotency-key': idemKey,
      },
      payload: { provider: 'SANDBOX', paymentMethod: 'UPI' },
    });
    expect(crossEndpoint.statusCode).toBe(409);
    expect(crossEndpoint.json().code).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('executes sandbox checkout escrow hold, wallet debit, and IN_PERSON Start/End OTP lifecycle with 5-attempt lockout', async () => {
    // 1. Create IN_PERSON booking
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/bookings',
      headers: { authorization: `Bearer ${studentToken}` },
      payload: {
        teacherId: 'tp_1',
        subjectId: 'subj_math',
        startTime: futureIso(24),
        durationMinutes: 60,
        mode: 'IN_PERSON',
        addressLine: '42 Indiranagar 100ft Rd',
        city: 'Bengaluru',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const bookingId = createRes.json().booking.id;

    // 2. Simulated failure leaves booking PENDING_PAYMENT
    const failCheckout = await app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${bookingId}/checkout`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { provider: 'SANDBOX', sandboxOutcome: 'FAIL' },
    });
    expect(failCheckout.statusCode).toBe(402);

    // 3. Successful checkout using student wallet balance puts funds in teacher escrow
    const okCheckout = await app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${bookingId}/checkout`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { provider: 'SANDBOX', paymentMethod: 'WALLET', useWalletBalance: true },
    });
    expect(okCheckout.statusCode).toBe(200);
    expect(okCheckout.json().booking.status).toBe('CONFIRMED');
    expect(okCheckout.json().booking.escrowStatus).toBe('HELD_IN_ESCROW');

    const studentWallet = state.db.wallets.find((w) => w.userId === 'user_student_1');
    const teacherWallet = state.db.wallets.find((w) => w.userId === 'user_teacher_1');
    expect(studentWallet.availableMinor).toBe(400000); // 500000 - 100000
    expect(teacherWallet.pendingEscrowMinor).toBe(85000); // 85% of 100000

    // 4. Student sees OTP preview codes, teacher does NOT
    const studentView = await app.inject({
      method: 'GET',
      url: `/api/v1/bookings/${bookingId}`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    const teacherView = await app.inject({
      method: 'GET',
      url: `/api/v1/bookings/${bookingId}`,
      headers: { authorization: `Bearer ${teacherToken}` },
    });

    const studentOtps = studentView.json().booking.otps;
    const teacherOtps = teacherView.json().booking.otps;
    const startOtpCode = studentOtps.find((o: any) => o.otpType === 'START').code;
    const endOtpCode = studentOtps.find((o: any) => o.otpType === 'END').code;
    expect(startOtpCode).toMatch(/^\d{6}$/);
    expect(endOtpCode).toMatch(/^\d{6}$/);
    expect(teacherOtps.every((o: any) => o.code === null)).toBe(true);

    // 5. END OTP before START OTP must fail
    const earlyEnd = await app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${bookingId}/verify-otp`,
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: { otpType: 'END', code: endOtpCode },
    });
    expect(earlyEnd.statusCode).toBe(400);
    expect(earlyEnd.json().code).toBe('START_OTP_REQUIRED');

    // 6. Verify START OTP -> IN_PROGRESS, then END OTP -> COMPLETED + escrow released
    const verifyStart = await app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${bookingId}/verify-otp`,
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: { otpType: 'START', code: startOtpCode },
    });
    expect(verifyStart.statusCode).toBe(200);
    expect(verifyStart.json().booking.status).toBe('IN_PROGRESS');

    const verifyEnd = await app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${bookingId}/verify-otp`,
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: { otpType: 'END', code: endOtpCode },
    });
    expect(verifyEnd.statusCode).toBe(200);
    expect(verifyEnd.json().booking.status).toBe('COMPLETED');
    expect(verifyEnd.json().booking.escrowStatus).toBe('RELEASED_TO_TEACHER');
    const teacherWalletAfterEnd = state.db.wallets.find((w) => w.userId === 'user_teacher_1');
    expect(teacherWalletAfterEnd.pendingEscrowMinor).toBe(0);
    expect(teacherWalletAfterEnd.availableMinor).toBe(85000);

    // 7. Create a second IN_PERSON booking and verify OTP lock after 5 bad attempts
    const create2 = await app.inject({
      method: 'POST',
      url: '/api/v1/bookings',
      headers: { authorization: `Bearer ${studentToken}` },
      payload: {
        teacherId: 'tp_1',
        subjectId: 'subj_math',
        startTime: futureIso(48),
        durationMinutes: 60,
        mode: 'IN_PERSON',
        addressLine: '42 Indiranagar 100ft Rd',
        city: 'Bengaluru',
      },
    });
    const b2Id = create2.json().booking.id;
    await app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${b2Id}/checkout`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { provider: 'SANDBOX' },
    });
    const view2 = await app.inject({
      method: 'GET',
      url: `/api/v1/bookings/${b2Id}`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    const realStartCode2 = view2.json().booking.otps.find((o: any) => o.otpType === 'START').code;
    const wrongCode = realStartCode2 === '999999' ? '888888' : '999999';

    for (let i = 1; i <= 5; i++) {
      const badTry = await app.inject({
        method: 'POST',
        url: `/api/v1/bookings/${b2Id}/verify-otp`,
        headers: { authorization: `Bearer ${teacherToken}` },
        payload: { otpType: 'START', code: wrongCode },
      });
      expect(badTry.statusCode).toBe(400);
      expect(badTry.json().code).toBe('INVALID_OTP');
      expect(badTry.json().attemptsRemaining).toBe(5 - i);
    }

    const lockedTry = await app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${b2Id}/verify-otp`,
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: { otpType: 'START', code: realStartCode2 },
    });
    expect(lockedTry.statusCode).toBe(429);
    expect(lockedTry.json().code).toBe('OTP_LOCKED');
  });

  it('enforces cancellation refund tiers (FULL >= 12h, PARTIAL 2-12h, NO_REFUND < 2h, teacher full refund)', async () => {
    async function createAndPay(hoursAhead: number) {
      const c = await app.inject({
        method: 'POST',
        url: '/api/v1/bookings',
        headers: { authorization: `Bearer ${studentToken}` },
        payload: {
          teacherId: 'tp_1',
          subjectId: 'subj_math',
          startTime: futureIso(hoursAhead),
          durationMinutes: 60,
          mode: 'ONLINE',
        },
      });
      const id = c.json().booking.id;
      await app.inject({
        method: 'POST',
        url: `/api/v1/bookings/${id}/checkout`,
        headers: { authorization: `Bearer ${studentToken}` },
        payload: { provider: 'SANDBOX' },
      });
      return id;
    }

    // Tier 1: >= 12h -> FULL_REFUND
    const bFull = await createAndPay(24);
    const resFull = await app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${bFull}/cancel`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { reason: 'Schedule conflict with school exam' },
    });
    expect(resFull.statusCode).toBe(200);
    expect(resFull.json().refund.tier).toBe('FULL_REFUND');
    expect(resFull.json().refund.studentRefundMinor).toBe(100000);

    // Tier 2: 2h–12h -> PARTIAL_REFUND (50%)
    const bPartial = await createAndPay(6);
    const resPartial = await app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${bPartial}/cancel`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { reason: 'Unexpected medical appointment' },
    });
    expect(resPartial.statusCode).toBe(200);
    expect(resPartial.json().refund.tier).toBe('PARTIAL_REFUND');
    expect(resPartial.json().refund.studentRefundMinor).toBe(50000);
    expect(resPartial.json().refund.teacherCompensationMinor).toBe(42500);

    // Tier 3: < 2h -> NO_REFUND
    const bLate = await createAndPay(1);
    const resLate = await app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${bLate}/cancel`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { reason: 'Running too late to attend' },
    });
    expect(resLate.statusCode).toBe(200);
    expect(resLate.json().refund.tier).toBe('NO_REFUND');
    expect(resLate.json().refund.studentRefundMinor).toBe(0);
    expect(resLate.json().refund.teacherCompensationMinor).toBe(85000);

    // Non-participant cannot cancel someone else's booking -> 403
    const bOther = await createAndPay(36);
    const resIdor = await app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${bOther}/cancel`,
      headers: { authorization: `Bearer ${student2Token}` },
      payload: { reason: 'Trying unauthorized cancel' },
    });
    expect(resIdor.statusCode).toBe(403);

    // Teacher cancelling even < 2h gives FULL_REFUND
    const bTeacherCancel = await createAndPay(1.5);
    const resTeacher = await app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${bTeacherCancel}/cancel`,
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: { reason: 'Teacher emergency reschedule needed' },
    });
    expect(resTeacher.statusCode).toBe(200);
    expect(resTeacher.json().refund.tier).toBe('FULL_REFUND');
  });

  it('supports booking reschedule with ownership, 12h policy, teacher flexibility, overlap lock, notification & audit log', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/bookings',
      headers: { authorization: `Bearer ${studentToken}` },
      payload: {
        teacherId: 'tp_1',
        subjectId: 'subj_math',
        startTime: futureIso(24),
        durationMinutes: 60,
        mode: 'ONLINE',
      },
    });
    const b1Id = createRes.json().booking.id;
    await app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${b1Id}/checkout`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { provider: 'SANDBOX' },
    });

    // Another booking blocking slot at +48h
    const b2Start = futureIso(48);
    await app.inject({
      method: 'POST',
      url: '/api/v1/bookings',
      headers: { authorization: `Bearer ${student2Token}` },
      payload: {
        teacherId: 'tp_1',
        subjectId: 'subj_math',
        startTime: b2Start,
        durationMinutes: 60,
        mode: 'ONLINE',
      },
    });

    // Non-participant blocked -> 403
    const idor = await app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${b1Id}/reschedule`,
      headers: { authorization: `Bearer ${student2Token}` },
      payload: { startTime: futureIso(60) },
    });
    expect(idor.statusCode).toBe(403);

    // Overlap with existing booking -> 409
    const conflict = await app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${b1Id}/reschedule`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { startTime: b2Start, reason: 'Moving to occupied slot' },
    });
    expect(conflict.statusCode).toBe(409);

    // Valid reschedule >= 12h before start (and overlapping own previous slot by +30m)
    const shiftedOwnSlot = new Date(
      state.db.bookings.find((b) => b.id === b1Id).startTime.getTime() + 30 * 60_000,
    ).toISOString();
    const okStudentMove = await app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${b1Id}/reschedule`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { startTime: shiftedOwnSlot, reason: 'Shift by 30 minutes' },
    });
    expect(okStudentMove.statusCode).toBe(200);
    expect(okStudentMove.json().booking.startTime).toBe(shiftedOwnSlot);
    expect(
      state.db.auditLogs.some((a) => a.action === 'BOOKING_RESCHEDULED' && a.targetId === b1Id),
    ).toBe(true);
    expect(
      state.db.notifications.some((n) => n.userId === 'user_teacher_1' && n.title === 'Session Rescheduled'),
    ).toBe(true);

    // Confirmed booking starting in 4h: student blocked by 12h cutoff, teacher allowed
    const nearBooking = await app.inject({
      method: 'POST',
      url: '/api/v1/bookings',
      headers: { authorization: `Bearer ${studentToken}` },
      payload: {
        teacherId: 'tp_1',
        subjectId: 'subj_math',
        startTime: futureIso(4),
        durationMinutes: 60,
        mode: 'ONLINE',
      },
    });
    const nearId = nearBooking.json().booking.id;
    await app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${nearId}/checkout`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { provider: 'SANDBOX' },
    });

    const studentCutoff = await app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${nearId}/reschedule`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { startTime: futureIso(72) },
    });
    expect(studentCutoff.statusCode).toBe(400);
    expect(studentCutoff.json().code).toBe('RESCHEDULE_CUTOFF_PASSED');

    const teacherMove = await app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${nearId}/reschedule`,
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: { startTime: futureIso(72), reason: 'Teacher accommodating student request' },
    });
    expect(teacherMove.statusCode).toBe(200);
  });

  it('manages favorite teachers, notification unread counts & read-all, and promo pre-validation', async () => {
    // Favorites CRUD
    const addFav = await app.inject({
      method: 'POST',
      url: '/api/v1/favorites/tp_1',
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(addFav.statusCode).toBe(201);
    expect(addFav.json().favorited).toBe(true);

    // Pending/unapproved teacher cannot be favorited
    const badFav = await app.inject({
      method: 'POST',
      url: '/api/v1/favorites/tp_pending',
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(badFav.statusCode).toBe(404);

    const listFav = await app.inject({
      method: 'GET',
      url: '/api/v1/favorites',
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(listFav.statusCode).toBe(200);
    expect(listFav.json().teacherIds).toEqual(['tp_1']);

    const delFav = await app.inject({
      method: 'DELETE',
      url: '/api/v1/favorites/tp_1',
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(delFav.statusCode).toBe(200);
    expect(delFav.json().favorited).toBe(false);

    // Notifications unreadCount + read-all
    state.db.notifications.push(
      { id: 'n1', userId: 'user_student_1', title: 'A', body: 'B', isRead: false, createdAt: new Date() },
      { id: 'n2', userId: 'user_student_1', title: 'C', body: 'D', isRead: false, createdAt: new Date() },
    );
    const notifRes = await app.inject({
      method: 'GET',
      url: '/api/v1/notifications',
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(notifRes.statusCode).toBe(200);
    expect(notifRes.json().unreadCount).toBe(2);

    const readAllRes = await app.inject({
      method: 'PATCH',
      url: '/api/v1/notifications/read-all',
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(readAllRes.statusCode).toBe(200);
    expect(readAllRes.json().updatedCount).toBe(2);
    expect(readAllRes.json().unreadCount).toBe(0);

    // Promo pre-validation
    const validPromo = await app.inject({
      method: 'POST',
      url: '/api/v1/promos/validate',
      payload: { code: 'welcome15', orderAmountMinor: 100000 },
    });
    expect(validPromo.statusCode).toBe(200);
    expect(validPromo.json().valid).toBe(true);
    expect(validPromo.json().discountMinor).toBe(15000);
    expect(validPromo.json().finalTotalMinor).toBe(85000);

    const minOrderPromo = await app.inject({
      method: 'POST',
      url: '/api/v1/promos/validate',
      payload: { code: 'WELCOME15', orderAmountMinor: 10000 },
    });
    expect(minOrderPromo.statusCode).toBe(200);
    expect(minOrderPromo.json().valid).toBe(false);
    expect(minOrderPromo.json().code).toBe('PROMO_MIN_ORDER_NOT_MET');

    const expiredPromo = await app.inject({
      method: 'POST',
      url: '/api/v1/promos/validate',
      payload: { code: 'OLDCODE', orderAmountMinor: 100000 },
    });
    expect(expiredPromo.statusCode).toBe(200);
    expect(expiredPromo.json().valid).toBe(false);
    expect(expiredPromo.json().code).toBe('PROMO_EXPIRED');
  });

  it('lists active device sessions, enforces IDOR ownership on revocation, and blocks revoked refresh tokens', async () => {
    const webLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'user-agent': 'Mozilla/5.0 ChromeTest' },
      payload: {
        email: 'student1@tutorpulse.local',
        password: 'Pass@123456',
        clientType: 'web',
      },
    });
    expect(webLogin.statusCode).toBe(200);

    const mobileLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'user-agent': 'TutorPulseExpo/1.0' },
      payload: {
        email: 'student1@tutorpulse.local',
        password: 'Pass@123456',
        clientType: 'mobile',
      },
    });
    expect(mobileLogin.statusCode).toBe(200);
    const mobileRefreshToken = mobileLogin.json().refreshToken;

    const sessionsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/sessions',
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(sessionsRes.statusCode).toBe(200);
    const sessions = sessionsRes.json().sessions;
    expect(sessions).toHaveLength(2);
    const mobileSession = sessions.find((s: any) => s.deviceLabel === 'mobile');
    expect(mobileSession).toBeTruthy();

    // Student 2 cannot revoke Student 1's session (IDOR check)
    const idorRevoke = await app.inject({
      method: 'DELETE',
      url: `/api/v1/auth/sessions/${mobileSession.id}`,
      headers: { authorization: `Bearer ${student2Token}` },
    });
    expect(idorRevoke.statusCode).toBe(403);

    // Owner revokes mobile session
    const ownerRevoke = await app.inject({
      method: 'DELETE',
      url: `/api/v1/auth/sessions/${mobileSession.id}`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(ownerRevoke.statusCode).toBe(200);

    // Revoked mobile refresh token cannot be used anymore
    const replayRefresh = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refreshToken: mobileRefreshToken },
    });
    expect(replayRefresh.statusCode).toBe(401);
    expect(replayRefresh.json().code).toBe('TOKEN_REUSE_DETECTED');
  });

  it('enforces Admin RBAC for KYC approval, payout rejection reversal, dispute split, and analytics timeseries', async () => {
    // Non-admin blocked from admin endpoints
    const teacherAnalytics = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/analytics',
      headers: { authorization: `Bearer ${teacherToken}` },
    });
    expect(teacherAnalytics.statusCode).toBe(403);

    // Admin approves pending KYC teacher
    const kycApprove = await app.inject({
      method: 'PATCH',
      url: '/api/v1/admin/kyc/tp_pending',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'APPROVED', notes: 'Documents verified cleanly', isFeatured: true },
    });
    expect(kycApprove.statusCode).toBe(200);
    expect(kycApprove.json().teacher.kycStatus).toBe('APPROVED');

    // Teacher wallet credited 50000 -> requests payout -> admin approves -> admin rejects & reverses balance
    const teacherWallet = state.db.wallets.find((w) => w.userId === 'user_teacher_1');
    teacherWallet.availableMinor = 50000;

    const payoutReq = await app.inject({
      method: 'POST',
      url: '/api/v1/teacher/payouts',
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: {
        amountMinor: 30000,
        destinationType: 'UPI',
        destinationAccount: 'ananya@okicici',
      },
    });
    expect(payoutReq.statusCode).toBe(201);
    expect(teacherWallet.availableMinor).toBe(20000);
    const payoutId = payoutReq.json().payout.id;

    const approvePayout = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/payouts/${payoutId}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'APPROVED', notes: 'Queued for settlement' },
    });
    expect(approvePayout.statusCode).toBe(200);

    // Rejecting an APPROVED payout must reverse funds back to teacher wallet
    const rejectPayout = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/payouts/${payoutId}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'REJECTED', notes: 'Invalid UPI handle' },
    });
    expect(rejectPayout.statusCode).toBe(200);
    expect(state.db.wallets.find((w) => w.userId === 'user_teacher_1').availableMinor).toBe(50000);

    // Terminal payout state cannot transition again
    const doublePayout = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/payouts/${payoutId}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'PAID' },
    });
    expect(doublePayout.statusCode).toBe(400);
    expect(doublePayout.json().code).toBe('INVALID_PAYOUT_TRANSITION');

    // Dispute flow: create & pay booking -> student opens dispute -> admin resolves split
    const bCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/bookings',
      headers: { authorization: `Bearer ${studentToken}` },
      payload: {
        teacherId: 'tp_1',
        subjectId: 'subj_math',
        startTime: futureIso(24),
        durationMinutes: 60,
        mode: 'ONLINE',
      },
    });
    const bId = bCreate.json().booking.id;
    await app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${bId}/checkout`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { provider: 'SANDBOX' },
    });

    const openDispute = await app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${bId}/dispute`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { reason: 'Audio connection failed for half of the session' },
    });
    expect(openDispute.statusCode).toBe(201);
    const disputeId = openDispute.json().dispute.id;

    const studentWallet = state.db.wallets.find((w) => w.userId === 'user_student_1');
    const prevStudentAvail = studentWallet.availableMinor;
    const prevTeacherAvail = teacherWallet.availableMinor;

    const resolveSplit = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/disputes/${disputeId}/resolve`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        resolution: 'RESOLVED_SPLIT',
        resolutionNotes: '50% refund to student, remainder released minus commission',
        studentRefundMinor: 50000,
      },
    });
    const studentWalletAfter = state.db.wallets.find((w) => w.userId === 'user_student_1');
    const teacherWalletAfter = state.db.wallets.find((w) => w.userId === 'user_teacher_1');
    expect(resolveSplit.statusCode).toBe(200);
    expect(resolveSplit.json().dispute.status).toBe('RESOLVED_SPLIT');
    expect(studentWalletAfter.availableMinor).toBe(prevStudentAvail + 50000);
    expect(teacherWalletAfter.availableMinor).toBe(prevTeacherAvail + 42500);
    expect(teacherWalletAfter.pendingEscrowMinor).toBe(0);

    // Double resolution blocked
    const reResolve = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/disputes/${disputeId}/resolve`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        resolution: 'RESOLVED_REFUND',
        resolutionNotes: 'Duplicate attempt',
      },
    });
    expect(reResolve.statusCode).toBe(400);
    expect(reResolve.json().code).toBe('DISPUTE_ALREADY_RESOLVED');

    // Admin analytics timeseries
    const analytics = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/analytics',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(analytics.statusCode).toBe(200);
    const body = analytics.json();
    expect(body.daily).toHaveLength(7);
    expect(body.monthly).toHaveLength(6);
    expect(body.topSubjects.length).toBeGreaterThanOrEqual(1);
    expect(body.topSubjects[0].name).toBe('Mathematics');
    expect(body.modeBreakdown.ONLINE).toBeGreaterThanOrEqual(1);
  });

  it('converts USD bookings & promos accurately against INR wallets and normalizes analytics to INR', async () => {
    // Seed FLAT promo PACK200 (20000 INR minor -> 240 USD minor at 0.012 rate)
    state.db.promoCodes.push({
      id: 'promo_pack200',
      code: 'PACK200',
      discountType: 'FLAT',
      value: 20000,
      maxDiscountMinor: null,
      minOrderMinor: 100000,
      maxUses: 100,
      usedCount: 0,
      isActive: true,
      expiresAt: null,
    });

    // 1. Promo pre-check in USD must convert minOrderMinor (100000 INR -> 1200 USD) and FLAT value (20000 INR -> 240 USD)
    const promoFailUsd = await app.inject({
      method: 'POST',
      url: '/api/v1/promos/validate',
      payload: { code: 'PACK200', orderAmountMinor: 1100, currency: 'USD' },
    });
    expect(promoFailUsd.statusCode).toBe(200);
    expect(promoFailUsd.json().valid).toBe(false);
    expect(promoFailUsd.json().code).toBe('PROMO_MIN_ORDER_NOT_MET');
    expect(promoFailUsd.json().minOrderMinor).toBe(1200);

    const promoOkUsd = await app.inject({
      method: 'POST',
      url: '/api/v1/promos/validate',
      payload: { code: 'PACK200', orderAmountMinor: 1200, currency: 'USD' },
    });
    expect(promoOkUsd.statusCode).toBe(200);
    expect(promoOkUsd.json().valid).toBe(true);
    expect(promoOkUsd.json().currency).toBe('USD');
    expect(promoOkUsd.json().promo.value).toBe(240);
    expect(promoOkUsd.json().discountMinor).toBe(240);
    expect(promoOkUsd.json().finalTotalMinor).toBe(960);

    // 2. Book 1h ONLINE in USD with PACK200 (100000 INR -> 1200 USD minor - 240 USD minor = 960 USD minor; net = 816 USD minor)
    const createUsd = await app.inject({
      method: 'POST',
      url: '/api/v1/bookings',
      headers: { authorization: `Bearer ${studentToken}` },
      payload: {
        teacherId: 'tp_1',
        subjectId: 'subj_math',
        startTime: futureIso(24),
        durationMinutes: 60,
        mode: 'ONLINE',
        currency: 'USD',
        promoCode: 'PACK200',
      },
    });
    expect(createUsd.statusCode).toBe(201);
    const usdBooking = createUsd.json().booking;
    expect(usdBooking.currency).toBe('USD');
    expect(usdBooking.totalPaidMinor).toBe(960);
    expect(usdBooking.teacherNetMinor).toBe(816);

    // 3. Checkout USD booking using INR student wallet -> debits 960 * 83.5 = 80160 INR minor, holds 816 * 83.5 = 68136 INR minor in teacher escrow
    const checkoutUsd = await app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${usdBooking.id}/checkout`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { provider: 'SANDBOX', paymentMethod: 'WALLET', useWalletBalance: true },
    });
    expect(checkoutUsd.statusCode).toBe(200);

    const studentWallet = state.db.wallets.find((w) => w.userId === 'user_student_1');
    const teacherWallet = state.db.wallets.find((w) => w.userId === 'user_teacher_1');
    expect(studentWallet.availableMinor).toBe(500000 - 80160);
    expect(teacherWallet.pendingEscrowMinor).toBe(68136);

    // 4. Complete online session -> releases 68136 INR minor to teacher availableMinor
    const completeUsd = await app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${usdBooking.id}/complete`,
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: {},
    });
    expect(completeUsd.statusCode).toBe(200);
    const teacherWalletDone = state.db.wallets.find((w) => w.userId === 'user_teacher_1');
    expect(teacherWalletDone.pendingEscrowMinor).toBe(0);
    expect(teacherWalletDone.availableMinor).toBe(68136);

    // 5. Admin analytics normalizes USD volume (960 * 83.5 = 80160) into INR
    const analytics = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/analytics',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(analytics.statusCode).toBe(200);
    expect(analytics.json().topSubjects[0].grossVolumeMinor).toBe(80160);
  });

  it('prevents double-refunds on concurrent cancel attempts and hides unapproved teacher slots', async () => {
    // Unapproved teacher slots must return 404
    const pendingSlots = await app.inject({
      method: 'GET',
      url: '/api/v1/teachers/tp_pending/slots?date=2026-12-30&duration=60',
    });
    expect(pendingSlots.statusCode).toBe(404);

    const approvedSlots = await app.inject({
      method: 'GET',
      url: '/api/v1/teachers/tp_1/slots?date=2026-12-30&duration=60',
    });
    expect(approvedSlots.statusCode).toBe(200);

    // Create & pay USD booking with INR student wallet
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/bookings',
      headers: { authorization: `Bearer ${studentToken}` },
      payload: {
        teacherId: 'tp_1',
        subjectId: 'subj_math',
        startTime: futureIso(24),
        durationMinutes: 60,
        mode: 'ONLINE',
        currency: 'USD',
      },
    });
    const bookingId = created.json().booking.id;
    await app.inject({
      method: 'POST',
      url: `/api/v1/bookings/${bookingId}/checkout`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { provider: 'SANDBOX' },
    });

    const beforeStudentAvail = state.db.wallets.find(
      (w) => w.userId === 'user_student_1',
    ).availableMinor;

    // Concurrent cancellations must only succeed once
    const [c1, c2] = await Promise.all([
      app.inject({
        method: 'POST',
        url: `/api/v1/bookings/${bookingId}/cancel`,
        headers: { authorization: `Bearer ${studentToken}` },
        payload: { reason: 'Concurrent cancel attempt 1' },
      }),
      app.inject({
        method: 'POST',
        url: `/api/v1/bookings/${bookingId}/cancel`,
        headers: { authorization: `Bearer ${studentToken}` },
        payload: { reason: 'Concurrent cancel attempt 2' },
      }),
    ]);

    expect([c1.statusCode, c2.statusCode].sort()).toEqual([200, 400]);
    const afterStudentAvail = state.db.wallets.find(
      (w) => w.userId === 'user_student_1',
    ).availableMinor;
    // 1200 USD minor * 83.5 = 100200 INR minor credited exactly once
    expect(afterStudentAvail).toBe(beforeStudentAvail + 100200);
    expect(
      state.db.wallets.find((w) => w.userId === 'user_teacher_1').pendingEscrowMinor,
    ).toBe(0);
  });
});
