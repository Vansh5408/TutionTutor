import {
  DEMO_FALLBACK_SUBJECTS,
  DEMO_FALLBACK_TEACHERS,
  type SubjectItem,
  type TeacherCardItem,
} from '@/lib/types';

const SERVER_API_BASE_URL = (
  process.env.INTERNAL_API_URL ??
  process.env.API_INTERNAL_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  'http://localhost:4000'
).replace(/\/$/, '');

const CATALOG_ABORT_TIMEOUT_MS = 1200;

export interface ServerCatalogQuery {
  q?: string;
  mode?: string;
  subjectId?: string;
  city?: string;
  maxRateMinor?: number;
  sortBy?: string;
  limit?: number;
  includeSubjects?: boolean;
  useDemoFallback?: boolean;
  useDemoFallbackOnEmpty?: boolean;
  useDemoFallbackOnError?: boolean;
}

export interface ServerCatalogResult {
  teachers: TeacherCardItem[];
  subjects: SubjectItem[];
  teachersPath: string;
  usingFallback: boolean;
  fetchedFromApi: boolean;
}

export function buildTeachersApiPath(query: ServerCatalogQuery = {}): string {
  const params = new URLSearchParams();
  if (query.q?.trim()) params.set('q', query.q.trim());
  if (query.mode) params.set('mode', query.mode);
  if (query.subjectId) params.set('subjectId', query.subjectId);
  if (query.city?.trim()) params.set('city', query.city.trim());
  if (typeof query.maxRateMinor === 'number' && Number.isFinite(query.maxRateMinor)) {
    params.set('maxRateMinor', String(Math.round(query.maxRateMinor)));
  }
  if (query.sortBy) params.set('sortBy', query.sortBy);
  if (typeof query.limit === 'number' && query.limit > 0) {
    params.set('limit', String(query.limit));
  }
  const qs = params.toString();
  return qs ? `/api/v1/teachers?${qs}` : '/api/v1/teachers';
}

async function fetchJsonWithTimeout<T>(
  path: string,
  signal: AbortSignal,
): Promise<T | null> {
  try {
    const res = await fetch(`${SERVER_API_BASE_URL}${path}`, {
      method: 'GET',
      signal,
      headers: { Accept: 'application/json' },
      next: { revalidate: 30 },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

function filterFallbackTeachers(query: ServerCatalogQuery): TeacherCardItem[] {
  const qLower = query.q?.trim().toLowerCase() ?? '';
  const cityLower = query.city?.trim().toLowerCase() ?? '';
  const list = DEMO_FALLBACK_TEACHERS.filter((t) => {
    if (query.mode && t.teachingMode !== 'HYBRID' && t.teachingMode !== query.mode) {
      return false;
    }
    if (query.subjectId && !t.subjects.some((s) => s.subjectId === query.subjectId)) {
      return false;
    }
    if (cityLower && !t.city.toLowerCase().includes(cityLower)) {
      return false;
    }
    if (
      typeof query.maxRateMinor === 'number' &&
      t.hourlyRateMinor > query.maxRateMinor
    ) {
      return false;
    }
    if (qLower) {
      const hay = [
        t.user.name,
        t.headline,
        t.city,
        ...t.subjects.map((s) => s.subject.name),
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(qLower)) return false;
    }
    return true;
  });

  if (typeof query.limit === 'number' && query.limit > 0) {
    return list.slice(0, query.limit);
  }
  return list;
}

/**
 * Prefetches initial teachers and optional subjects on the Next.js server with
 * a strict 1200ms abort timeout and ISR revalidation (30s). Falls back cleanly
 * when the backend is unavailable or slow so SSR never stalls.
 */
export async function fetchServerCatalog(
  query: ServerCatalogQuery = {},
): Promise<ServerCatalogResult> {
  const teachersPath = buildTeachersApiPath(query);
  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort();
  }, CATALOG_ABORT_TIMEOUT_MS);

  try {
    const [teachersPayload, subjectsPayload] = await Promise.all([
      fetchJsonWithTimeout<{ teachers?: TeacherCardItem[] }>(
        teachersPath,
        controller.signal,
      ),
      query.includeSubjects
        ? fetchJsonWithTimeout<{ subjects?: SubjectItem[] }>(
            '/api/v1/subjects',
            controller.signal,
          )
        : Promise.resolve(null),
    ]);

    const apiTeachers = teachersPayload?.teachers;
    const apiSubjects = subjectsPayload?.subjects;
    const fallbackOnEmpty =
      query.useDemoFallbackOnEmpty ?? Boolean(query.useDemoFallback);
    const fallbackOnError =
      query.useDemoFallbackOnError ?? Boolean(query.useDemoFallback);

    if (Array.isArray(apiTeachers)) {
      if (apiTeachers.length === 0 && fallbackOnEmpty) {
        return {
          teachers: filterFallbackTeachers(query),
          subjects: Array.isArray(apiSubjects) ? apiSubjects : DEMO_FALLBACK_SUBJECTS,
          teachersPath,
          usingFallback: true,
          fetchedFromApi: true,
        };
      }
      return {
        teachers: apiTeachers,
        subjects: Array.isArray(apiSubjects) ? apiSubjects : [],
        teachersPath,
        usingFallback: false,
        fetchedFromApi: true,
      };
    }

    return {
      teachers: fallbackOnError ? filterFallbackTeachers(query) : [],
      subjects:
        Array.isArray(apiSubjects) && apiSubjects.length > 0
          ? apiSubjects
          : fallbackOnError
            ? DEMO_FALLBACK_SUBJECTS
            : [],
      teachersPath,
      usingFallback: fallbackOnError,
      fetchedFromApi: false,
    };
  } finally {
    clearTimeout(timeout);
  }
}
