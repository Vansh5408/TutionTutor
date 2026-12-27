'use client';

import {
  TutorPulseApiClient,
  type CurrencyCode,
  type UserRole,
} from '@tutorpulse/shared';

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const parts = document.cookie.split('; ');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx) === name) {
      return decodeURIComponent(part.slice(idx + 1));
    }
  }
  return null;
}

export const webApi = new TutorPulseApiClient({
  baseUrl: API_BASE_URL,
  mode: 'cookie',
  getCsrfToken: () => readCookie('tp_csrf_token'),
  onRefreshToken: async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      return res.ok;
    } catch {
      return false;
    }
  },
});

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
