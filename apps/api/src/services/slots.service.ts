import type { Prisma } from '@prisma/client';
import { prismaRead } from '../lib/db.js';
import { withDbCircuitBreaker } from '../lib/resilience.js';

const BUFFER_MINUTES = 15;

export interface AvailableSlot {
  startTime: string;
  endTime: string;
  label: string;
}

export async function getTeacherAvailableSlots(
  teacherId: string,
  dateStr: string,
  durationMinutes: number,
): Promise<AvailableSlot[]> {
  const parsedDate = new Date(`${dateStr}T00:00:00.000Z`);
  if (
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== dateStr
  ) {
    throw new Error('Invalid date format');
  }

  const dayOfWeek = parsedDate.getUTCDay();
  const dayStart = new Date(`${dateStr}T00:00:00.000Z`);
  const dayEnd = new Date(`${dateStr}T23:59:59.999Z`);

  const [rules, exceptions, activeBookings] = await withDbCircuitBreaker(() =>
    Promise.all([
      prismaRead.availabilityRule.findMany({
        where: { teacherId, dayOfWeek, isActive: true },
        orderBy: { startMinute: 'asc' },
      }),
      prismaRead.availabilityException.findMany({
        where: { teacherId, date: dateStr },
      }),
      prismaRead.booking.findMany({
        where: {
          teacherId,
          status: { in: ['PENDING_PAYMENT', 'CONFIRMED', 'IN_PROGRESS'] },
          startTime: { lt: dayEnd },
          endTime: { gt: dayStart },
        },
        select: { startTime: true, endTime: true },
      }),
    ]),
  );

  if (exceptions.some((ex) => ex.isUnavailable && ex.startMinute == null)) {
    return [];
  }

  const windows: Array<{ startMinute: number; endMinute: number }> = rules.map(
    (r) => ({
      startMinute: r.startMinute,
      endMinute: r.endMinute,
    }),
  );

  for (const ex of exceptions) {
    if (!ex.isUnavailable && ex.startMinute != null && ex.endMinute != null) {
      windows.push({ startMinute: ex.startMinute, endMinute: ex.endMinute });
    }
  }

  const now = Date.now();
  const minLeadTimeMs = now + 30 * 60 * 1000; // Must book at least 30 mins ahead
  const slots: AvailableSlot[] = [];
  const seen = new Set<string>();

  for (const win of windows) {
    for (
      let startMin = win.startMinute;
      startMin + durationMinutes <= win.endMinute;
      startMin += 30
    ) {
      const slotStart = new Date(dayStart.getTime() + startMin * 60 * 1000);
      const slotEnd = new Date(
        slotStart.getTime() + durationMinutes * 60 * 1000,
      );

      if (slotStart.getTime() < minLeadTimeMs) continue;

      const blockedByException = exceptions.some(
        (ex) =>
          ex.isUnavailable &&
          ex.startMinute != null &&
          ex.endMinute != null &&
          startMin < ex.endMinute &&
          startMin + durationMinutes > ex.startMinute,
      );
      if (blockedByException) continue;

      const overlapsBooking = activeBookings.some((b) => {
        const bStart = b.startTime.getTime() - BUFFER_MINUTES * 60 * 1000;
        const bEnd = b.endTime.getTime() + BUFFER_MINUTES * 60 * 1000;
        return slotStart.getTime() < bEnd && slotEnd.getTime() > bStart;
      });
      if (overlapsBooking) continue;

      const iso = slotStart.toISOString();
      if (seen.has(iso)) continue;
      seen.add(iso);

      const hh = String(Math.floor(startMin / 60)).padStart(2, '0');
      const mm = String(startMin % 60).padStart(2, '0');
      slots.push({
        startTime: iso,
        endTime: slotEnd.toISOString(),
        label: `${hh}:${mm} UTC`,
      });
    }
  }

  return slots.sort((a, b) => a.startTime.localeCompare(b.startTime));
}

export async function assertNoBookingOverlapTx(
  tx: Prisma.TransactionClient,
  teacherId: string,
  startTime: Date,
  endTime: Date,
  excludeBookingId?: string,
): Promise<void> {
  if (
    Number.isNaN(startTime.getTime()) ||
    Number.isNaN(endTime.getTime()) ||
    startTime >= endTime
  ) {
    throw new Error('INVALID_TIME_RANGE');
  }

  // Lock teacher row inside serializable transaction to serialize concurrent slot checks
  await tx.$queryRaw`SELECT id FROM "TeacherProfile" WHERE id = ${teacherId} FOR UPDATE`;

  const bufferMs = BUFFER_MINUTES * 60 * 1000;
  const checkStart = new Date(startTime.getTime() - bufferMs);
  const checkEnd = new Date(endTime.getTime() + bufferMs);

  const conflict = await tx.booking.findFirst({
    where: {
      teacherId,
      ...(excludeBookingId ? { id: { not: excludeBookingId } } : {}),
      status: { in: ['PENDING_PAYMENT', 'CONFIRMED', 'IN_PROGRESS'] },
      startTime: { lt: checkEnd },
      endTime: { gt: checkStart },
    },
    select: { id: true, startTime: true, endTime: true },
  });

  if (conflict) {
    throw new Error('SLOT_ALREADY_BOOKED');
  }
}
