'use client';

import { TutorPulseApiClient } from '@tutorpulse/shared';

export type {
  AuthSessionItem,
  FavoriteRecord,
  NotificationItem,
  SessionUser,
  SubjectItem,
  TeacherCardItem,
} from '@/lib/types';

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
