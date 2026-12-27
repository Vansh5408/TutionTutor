import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/lib/crypto.js';

const prisma = new PrismaClient();

async function main() {
  console.info('Seeding TutorPulse Cloud PostgreSQL database...');

  await prisma.platformSetting.upsert({
    where: { id: 'default' },
    update: {},
    create: {
      id: 'default',
      platformCommissionBps: 1500,
      fullRefundHours: 12,
      partialRefundMinHours: 2,
      partialRefundFeeBps: 5000,
      maintenanceBanner: null,
    },
  });

  const subjectsData = [
    { name: 'Mathematics', slug: 'mathematics', category: 'STEM' },
    { name: 'Physics', slug: 'physics', category: 'STEM' },
    { name: 'Chemistry', slug: 'chemistry', category: 'STEM' },
    { name: 'Computer Science & Python', slug: 'computer-science', category: 'Technology' },
    { name: 'English & IELTS Prep', slug: 'english-ielts', category: 'Languages' },
    { name: 'Economics & Accountancy', slug: 'economics', category: 'Commerce' },
    { name: 'Biology & NEET Prep', slug: 'biology', category: 'Medical' },
    { name: 'Data Structures & Algorithms', slug: 'dsa', category: 'Technology' },
  ];

  const subjectsBySlug: Record<string, string> = {};
  for (const subj of subjectsData) {
    const row = await prisma.subject.upsert({
      where: { slug: subj.slug },
      update: { name: subj.name, category: subj.category, isActive: true },
      create: subj,
    });
    subjectsBySlug[subj.slug] = row.id;
  }

  await prisma.promoCode.upsert({
    where: { code: 'WELCOME15' },
    update: {},
    create: {
      code: 'WELCOME15',
      discountType: 'PERCENT',
      value: 15,
      maxDiscountMinor: 30000,
      minOrderMinor: 30000,
      maxUses: 1000,
    },
  });

  await prisma.promoCode.upsert({
    where: { code: 'PACK200' },
    update: {},
    create: {
      code: 'PACK200',
      discountType: 'FLAT',
      value: 20000,
      minOrderMinor: 100000,
      maxUses: 500,
    },
  });

  const adminPass = await hashPassword('Admin@123456');
  const teacherPass = await hashPassword('Teacher@123456');
  const studentPass = await hashPassword('Student@123456');

  const adminUser = await prisma.user.upsert({
    where: { email: 'admin@tutorpulse.local' },
    update: {},
    create: {
      email: 'admin@tutorpulse.local',
      name: 'Aarav Sharma (Super Admin)',
      passwordHash: adminPass,
      role: 'ADMIN',
      preferredCurrency: 'INR',
    },
  });
  await prisma.wallet.upsert({
    where: { userId: adminUser.id },
    update: {},
    create: { userId: adminUser.id, currency: 'INR' },
  });

  const studentUser = await prisma.user.upsert({
    where: { email: 'student@tutorpulse.local' },
    update: {},
    create: {
      email: 'student@tutorpulse.local',
      name: 'Riya Verma',
      phone: '+91 9876543210',
      passwordHash: studentPass,
      role: 'STUDENT',
      preferredCurrency: 'INR',
    },
  });
  await prisma.wallet.upsert({
    where: { userId: studentUser.id },
    update: {},
    create: {
      userId: studentUser.id,
      currency: 'INR',
      availableMinor: 500000, // ₹5,000 test balance
    },
  });
  const studentProfile = await prisma.studentProfile.upsert({
    where: { userId: studentUser.id },
    update: {},
    create: {
      userId: studentUser.id,
      gradeLevel: 'Class 12 / JEE',
      city: 'Bengaluru',
      addressLine: '42 Indiranagar 100ft Road',
      learningGoals: 'Calculus & Mechanics mastery',
    },
  });

  const teacherSeeds = [
    {
      email: 'ananya.math@tutorpulse.local',
      name: 'Dr. Ananya Krishnan',
      headline: 'IIT Madras PhD • Calculus, JEE & IB Mathematics Specialist',
      bio: '9+ years helping high school and university students turn calculus and linear algebra into effortless intuition using interactive problem solving.',
      qualifications: 'PhD Mathematics (IIT Madras), M.Sc. Applied Math',
      yearsExperience: 9,
      hourlyRateMinor: 85000,
      teachingMode: 'HYBRID' as const,
      city: 'Bengaluru',
      locality: 'Indiranagar',
      kycStatus: 'APPROVED' as const,
      isFeatured: true,
      averageRating: 4.94,
      totalReviews: 48,
      totalCompletedHours: 312,
      subjects: [
        { slug: 'mathematics', grades: ['Class 11-12', 'JEE Advanced', 'IB HL', 'University'] },
        { slug: 'physics', grades: ['Class 11-12', 'JEE Mains'] },
      ],
    },
    {
      email: 'rohan.code@tutorpulse.local',
      name: 'Rohan Kulkarni',
      headline: 'Senior Staff Engineer • Python, DSA & System Design Mentor',
      bio: 'Part-time coding mentor specializing in practical Python projects, LeetCode interview prep, and university computer science coursework.',
      qualifications: 'B.Tech CSE (NIT Surathkal), Ex-Atlassian Engineer',
      yearsExperience: 7,
      hourlyRateMinor: 110000,
      teachingMode: 'ONLINE' as const,
      city: 'Pune',
      locality: 'Kothrud',
      kycStatus: 'APPROVED' as const,
      isFeatured: true,
      averageRating: 4.89,
      totalReviews: 34,
      totalCompletedHours: 215,
      subjects: [
        { slug: 'computer-science', grades: ['Class 9-12', 'College', 'Beginners'] },
        { slug: 'dsa', grades: ['College', 'Interview Prep'] },
      ],
    },
    {
      email: 'meera.science@tutorpulse.local',
      name: 'Meera Deshmukh',
      headline: 'M.Sc. Physics & Chemistry • Home Tuition + Live Whiteboard',
      bio: 'Focused 1-on-1 part-time tuition for CBSE, ICSE, and NEET foundation students with weekly diagnostic tests and custom homework sheets.',
      qualifications: 'M.Sc. Physics (University of Mumbai), B.Ed.',
      yearsExperience: 6,
      hourlyRateMinor: 60000,
      teachingMode: 'HYBRID' as const,
      city: 'Mumbai',
      locality: 'Bandra West',
      kycStatus: 'APPROVED' as const,
      isFeatured: true,
      averageRating: 4.85,
      totalReviews: 29,
      totalCompletedHours: 190,
      subjects: [
        { slug: 'physics', grades: ['Class 8-10', 'Class 11-12', 'NEET'] },
        { slug: 'chemistry', grades: ['Class 8-10', 'Class 11-12'] },
      ],
    },
    {
      email: 'kabir.english@tutorpulse.local',
      name: 'Kabir Malhotra',
      headline: 'CELTA Certified • IELTS 8.5+, Spoken English & Economics',
      bio: 'Flexible evening and weekend 1-on-1 coaching for IELTS writing/speaking, academic essays, and Class 11-12 Macroeconomics.',
      qualifications: 'M.A. Economics (DSE), Cambridge CELTA',
      yearsExperience: 5,
      hourlyRateMinor: 50000,
      teachingMode: 'HYBRID' as const,
      city: 'New Delhi',
      locality: 'Hauz Khas',
      kycStatus: 'APPROVED' as const,
      isFeatured: false,
      averageRating: 4.78,
      totalReviews: 19,
      totalCompletedHours: 120,
      subjects: [
        { slug: 'english-ielts', grades: ['IELTS', 'Class 6-12', 'Professionals'] },
        { slug: 'economics', grades: ['Class 11-12', 'Undergraduate'] },
      ],
    },
    {
      email: 'pending.teacher@tutorpulse.local',
      name: 'Sneha Nair (Pending KYC Demo)',
      headline: 'M.Sc. Biotechnology • Biology & NEET Part-Time Tutor',
      bio: 'Passionate educator applying for verification to teach Biology and organic chemistry online and in Kochi.',
      qualifications: 'M.Sc. Biotechnology (CUSAT)',
      yearsExperience: 4,
      hourlyRateMinor: 55000,
      teachingMode: 'HYBRID' as const,
      city: 'Kochi',
      locality: 'Edappally',
      kycStatus: 'PENDING_REVIEW' as const,
      isFeatured: false,
      averageRating: 0,
      totalReviews: 0,
      totalCompletedHours: 0,
      subjects: [{ slug: 'biology', grades: ['Class 11-12', 'NEET'] }],
    },
  ];

  for (const t of teacherSeeds) {
    const user = await prisma.user.upsert({
      where: { email: t.email },
      update: {},
      create: {
        email: t.email,
        name: t.name,
        passwordHash: teacherPass,
        role: 'TEACHER',
        preferredCurrency: 'INR',
      },
    });
    await prisma.wallet.upsert({
      where: { userId: user.id },
      update: {},
      create: { userId: user.id, currency: 'INR' },
    });

    const profile = await prisma.teacherProfile.upsert({
      where: { userId: user.id },
      update: {},
      create: {
        userId: user.id,
        headline: t.headline,
        bio: t.bio,
        qualifications: t.qualifications,
        yearsExperience: t.yearsExperience,
        hourlyRateMinor: t.hourlyRateMinor,
        currency: 'INR',
        teachingMode: t.teachingMode,
        city: t.city,
        locality: t.locality,
        kycStatus: t.kycStatus,
        isFeatured: t.isFeatured,
        averageRating: t.averageRating,
        totalReviews: t.totalReviews,
        totalCompletedHours: t.totalCompletedHours,
      },
    });

    for (const s of t.subjects) {
      const subjectId = subjectsBySlug[s.slug];
      if (!subjectId) continue;
      await prisma.teacherSubject.upsert({
        where: {
          teacherId_subjectId: { teacherId: profile.id, subjectId },
        },
        update: { gradeLevels: s.grades },
        create: {
          teacherId: profile.id,
          subjectId,
          gradeLevels: s.grades,
        },
      });
    }

    const existingRules = await prisma.availabilityRule.count({
      where: { teacherId: profile.id },
    });
    if (existingRules === 0) {
      // Every day 09:00–21:00 UTC availability for smooth demo booking
      await prisma.availabilityRule.createMany({
        data: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
          teacherId: profile.id,
          dayOfWeek,
          startMinute: 9 * 60,
          endMinute: 21 * 60,
          isActive: true,
        })),
      });
    }
  }

  // Idempotent starter sample booking, favorite, and welcome notifications for live demo experience
  const ananyaUser = await prisma.user.findUnique({
    where: { email: 'ananya.math@tutorpulse.local' },
    include: { teacherProfile: true },
  });
  const mathSubjectId = subjectsBySlug['mathematics'];
  if (ananyaUser?.teacherProfile && mathSubjectId) {
    await prisma.favoriteTeacher.upsert({
      where: {
        userId_teacherId: {
          userId: studentUser.id,
          teacherId: ananyaUser.teacherProfile.id,
        },
      },
      update: {},
      create: {
        userId: studentUser.id,
        teacherId: ananyaUser.teacherProfile.id,
      },
    });

    const existingSample = await prisma.booking.findUnique({
      where: { bookingCode: 'TP-DEMO-1001' },
    });
    if (!existingSample) {
      const completedStart = new Date(Date.now() - 48 * 60 * 60 * 1000);
      const completedEnd = new Date(completedStart.getTime() + 60 * 60 * 1000);
      await prisma.booking.create({
        data: {
          bookingCode: 'TP-DEMO-1001',
          studentId: studentProfile.id,
          teacherId: ananyaUser.teacherProfile.id,
          subjectId: mathSubjectId,
          startTime: completedStart,
          endTime: completedEnd,
          durationMinutes: 60,
          mode: 'ONLINE',
          sessionCount: 1,
          status: 'COMPLETED',
          escrowStatus: 'RELEASED_TO_TEACHER',
          hourlyRateMinor: 85000,
          baseTuitionMinor: 85000,
          packDiscountMinor: 0,
          promoDiscountMinor: 0,
          totalPaidMinor: 85000,
          platformCommissionMinor: 12750,
          teacherNetMinor: 72250,
          currency: 'INR',
          classroomRoomId: 'room_demo_1001',
          completedAt: completedEnd,
        },
      });
    }

    const notifCount = await prisma.notification.count({
      where: { userId: studentUser.id },
    });
    if (notifCount === 0) {
      await prisma.notification.createMany({
        data: [
          {
            userId: studentUser.id,
            title: 'Welcome to TutorPulse!',
            body: 'Your sandbox wallet is preloaded with ₹5,000. Use promo WELCOME15 for 15% off.',
            link: '/teachers',
          },
          {
            userId: ananyaUser.id,
            title: 'Teacher Profile Verified',
            body: 'Your KYC is approved and your Math & Physics calendar is live.',
            link: '/teacher',
          },
        ],
      });
    }
  }

  console.info('Seed completed! Demo credentials:');
  console.info('  Admin:         admin@tutorpulse.local        / Admin@123456');
  console.info('  Student:       student@tutorpulse.local      / Student@123456');
  console.info('  Teacher Math:  ananya.math@tutorpulse.local  / Teacher@123456');
  console.info('  Teacher Code:  rohan.code@tutorpulse.local   / Teacher@123456');
  console.info('  Teacher Sci:   meera.science@tutorpulse.local / Teacher@123456');
  console.info('  Teacher Eng:   kabir.english@tutorpulse.local / Teacher@123456');
  console.info('  Pending KYC:   pending.teacher@tutorpulse.local / Teacher@123456');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
