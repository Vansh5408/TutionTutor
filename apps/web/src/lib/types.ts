import type { CurrencyCode, UserRole } from '@tutorpulse/shared';

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  phone?: string | null;
  role: UserRole;
  status: 'ACTIVE' | 'SUSPENDED' | 'BANNED';
  preferredCurrency: CurrencyCode;
  totpEnabled: boolean;
  studentProfile?: {
    id: string;
    gradeLevel?: string | null;
    city?: string | null;
    addressLine?: string | null;
  } | null;
  teacherProfile?: {
    id: string;
    kycStatus: 'DRAFT' | 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED';
    kycNotes?: string | null;
    headline: string;
    hourlyRateMinor: number;
    currency: CurrencyCode;
    teachingMode: 'ONLINE' | 'IN_PERSON' | 'HYBRID';
    city: string;
  } | null;
  wallet?: {
    id: string;
    availableMinor: number;
    pendingEscrowMinor: number;
    currency: CurrencyCode;
  } | null;
}

export interface SubjectItem {
  id: string;
  name: string;
  slug: string;
  category: string;
  isActive: boolean;
}

export interface TeacherCardItem {
  id: string;
  userId: string;
  headline: string;
  bio: string;
  qualifications: string;
  yearsExperience: number;
  hourlyRateMinor: number;
  currency: CurrencyCode;
  teachingMode: 'ONLINE' | 'IN_PERSON' | 'HYBRID';
  city: string;
  locality?: string | null;
  serviceRadiusKm: number;
  pack5DiscountBps: number;
  pack10DiscountBps: number;
  instantBook: boolean;
  languages: string[];
  kycStatus: string;
  isFeatured: boolean;
  averageRating: number;
  totalReviews: number;
  totalCompletedHours: number;
  user: {
    id: string;
    name: string;
    avatarUrl?: string | null;
  };
  subjects: Array<{
    id: string;
    subjectId: string;
    gradeLevels: string[];
    subject: SubjectItem;
  }>;
  availabilityRules?: Array<{
    id: string;
    dayOfWeek: number;
    startMinute: number;
    endMinute: number;
    isActive: boolean;
  }>;
}

export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  link?: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface AuthSessionItem {
  id: string;
  deviceLabel?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  createdAt: string;
  expiresAt: string;
  revokedAt?: string | null;
  isCurrent?: boolean;
}

export interface FavoriteRecord {
  id: string;
  teacherId: string;
  createdAt?: string;
  teacher?: TeacherCardItem;
}

const DEMO_SUBJECT_MATH: SubjectItem = {
  id: 's-1',
  name: 'Mathematics',
  slug: 'mathematics',
  category: 'STEM',
  isActive: true,
};

const DEMO_SUBJECT_CS: SubjectItem = {
  id: 's-2',
  name: 'Computer Science & Python',
  slug: 'cs',
  category: 'Tech',
  isActive: true,
};

const DEMO_SUBJECT_PHYSICS: SubjectItem = {
  id: 's-3',
  name: 'Physics',
  slug: 'physics',
  category: 'STEM',
  isActive: true,
};

export const DEMO_FALLBACK_SUBJECTS: SubjectItem[] = [
  DEMO_SUBJECT_MATH,
  DEMO_SUBJECT_CS,
  DEMO_SUBJECT_PHYSICS,
];

export const DEMO_FALLBACK_TEACHERS: TeacherCardItem[] = [
  {
    id: 'demo-1',
    userId: 'u-1',
    headline: 'IIT Madras PhD • Calculus, JEE & IB Mathematics Specialist',
    bio: '9+ years mentoring school and university learners.',
    qualifications: 'PhD Mathematics (IIT Madras)',
    yearsExperience: 9,
    hourlyRateMinor: 85000,
    currency: 'INR',
    teachingMode: 'HYBRID',
    city: 'Bengaluru',
    locality: 'Indiranagar',
    serviceRadiusKm: 10,
    pack5DiscountBps: 800,
    pack10DiscountBps: 1500,
    instantBook: true,
    languages: ['English', 'Hindi'],
    kycStatus: 'APPROVED',
    isFeatured: true,
    averageRating: 4.94,
    totalReviews: 48,
    totalCompletedHours: 312,
    user: { id: 'u-1', name: 'Dr. Ananya Krishnan' },
    subjects: [
      {
        id: 'ts-1',
        subjectId: 's-1',
        gradeLevels: ['Class 11-12', 'JEE'],
        subject: DEMO_SUBJECT_MATH,
      },
    ],
  },
  {
    id: 'demo-2',
    userId: 'u-2',
    headline: 'Senior Staff Engineer • Python, DSA & System Design Mentor',
    bio: 'Practical coding & interview prep.',
    qualifications: 'B.Tech CSE (NIT Surathkal)',
    yearsExperience: 7,
    hourlyRateMinor: 110000,
    currency: 'INR',
    teachingMode: 'ONLINE',
    city: 'Pune',
    locality: 'Kothrud',
    serviceRadiusKm: 10,
    pack5DiscountBps: 800,
    pack10DiscountBps: 1500,
    instantBook: true,
    languages: ['English'],
    kycStatus: 'APPROVED',
    isFeatured: true,
    averageRating: 4.89,
    totalReviews: 34,
    totalCompletedHours: 215,
    user: { id: 'u-2', name: 'Rohan Kulkarni' },
    subjects: [
      {
        id: 'ts-2',
        subjectId: 's-2',
        gradeLevels: ['College', 'Beginners'],
        subject: DEMO_SUBJECT_CS,
      },
    ],
  },
  {
    id: 'demo-3',
    userId: 'u-3',
    headline: 'M.Sc. Physics & Chemistry • Home Tuition + Live Whiteboard',
    bio: 'CBSE, ICSE & NEET diagnostic sessions.',
    qualifications: 'M.Sc. Physics, B.Ed.',
    yearsExperience: 6,
    hourlyRateMinor: 60000,
    currency: 'INR',
    teachingMode: 'HYBRID',
    city: 'Mumbai',
    locality: 'Bandra West',
    serviceRadiusKm: 12,
    pack5DiscountBps: 800,
    pack10DiscountBps: 1500,
    instantBook: true,
    languages: ['English', 'Marathi'],
    kycStatus: 'APPROVED',
    isFeatured: true,
    averageRating: 4.85,
    totalReviews: 29,
    totalCompletedHours: 190,
    user: { id: 'u-3', name: 'Meera Deshmukh' },
    subjects: [
      {
        id: 'ts-3',
        subjectId: 's-3',
        gradeLevels: ['Class 9-12', 'NEET'],
        subject: DEMO_SUBJECT_PHYSICS,
      },
    ],
  },
];
