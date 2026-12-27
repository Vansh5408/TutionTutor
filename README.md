# TutorPulse — Hybrid Part-Time Tuition Marketplace (Web + Mobile + Hardened API)

TutorPulse is a full-stack **Part-Time Tuition Teacher Website & Mobile App** with three strictly isolated, RBAC-governed sections:
1. **Student Portal** (`apps/web/src/app/student` + `apps/mobile/app/(student)`): Smart teacher discovery, flexible hourly/pack bookings (`30m` to `3h`, `5h`/`10h` packs), Sandbox Escrow + Razorpay/Stripe adapter checkout, In-Person Start/End 6-digit OTP verification, Online WebRTC + Collaborative Whiteboard classroom, homework notes, reviews, disputes, and wallet ledger.
2. **Teacher Studio** (`apps/web/src/app/teacher` + `apps/mobile/app/(teacher)`): KYC onboarding with magic-byte validated document vault, hourly rate & bundle discount config, weekly availability schedule, OTP arrival/completion verification, session notes/homework publishing, earnings ledger (CSV export), and payout requests.
3. **Administrative Command Center** (`apps/web/src/app/admin` + `apps/mobile/app/(admin)`): Complete system access—Executive GMV/Commission analytics, Teacher KYC queue & document inspection, User RBAC/suspend/session revocation, Booking & Escrow overrides, Payout approvals, Dispute resolution (`REFUND`, `RELEASE`, `SPLIT`), dynamic Commission & Refund policy settings, Promo & Subject CMS, and Immutable Audit Logs.

## 1. Configure `.env` (Cloud PostgreSQL + Optional Keys)

Open [`apps/api/.env`](apps/api/.env) and fill your **Supabase** or **Neon** PostgreSQL connection strings:
- `DATABASE_URL` and `DIRECT_URL`
- Optional live keys (built-in Sandbox checkout, local auth + 2FA, and dev OTP preview work out of the box even if left blank):
  - `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
  - `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`
  - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
  - `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`

## 2. Provision Cloud Database & Seed Demo Data

```powershell
pnpm db:push
pnpm db:seed
```

*(Optional)* Apply PostgreSQL storage-level overlap exclusion constraint from [`apps/api/prisma/overlap_constraint.sql`](apps/api/prisma/overlap_constraint.sql) in your Supabase/Neon SQL editor.

### Seeded Demo Accounts
- **Super Admin**: `admin@tutorpulse.local` / `Admin@123456`
- **Teacher (Verified)**: `ananya.math@tutorpulse.local` / `Teacher@123456`
- **Student (₹5,000 Wallet)**: `student@tutorpulse.local` / `Student@123456`

## 3. Run Locally

```powershell
# Terminal 1: Fastify + Socket.IO API (http://localhost:4000)
pnpm dev:api

# Terminal 2: Next.js Web Platform (http://localhost:3000)
pnpm dev:web

# Terminal 3: React Native Expo Mobile App
pnpm dev:mobile
```

## 4. Build, Typecheck & Security Tests

```powershell
pnpm test
pnpm build
pnpm typecheck
```
