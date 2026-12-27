-- Optional database-level double-booking guard for PostgreSQL (Supabase / Neon)
-- Run once after initial `prisma db push` to enforce overlap exclusion at the storage layer.
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "Booking"
  DROP CONSTRAINT IF EXISTS booking_no_teacher_overlap;

ALTER TABLE "Booking"
  ADD CONSTRAINT booking_no_teacher_overlap
  EXCLUDE USING gist (
    "teacherId" WITH =,
    tstzrange("startTime", "endTime", '[)') WITH &&
  )
  WHERE ("status" IN ('PENDING_PAYMENT', 'CONFIRMED', 'IN_PROGRESS'));
