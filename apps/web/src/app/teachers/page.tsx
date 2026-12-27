import { fetchServerCatalog } from '@/lib/server-catalog';
import {
  TeachersDirectoryClient,
  type TeachersInitialQuery,
} from '@/components/teachers/TeachersDirectoryClient';

function readParam(
  val: string | string[] | undefined,
): string {
  return Array.isArray(val) ? (val[0] ?? '') : (val ?? '');
}

export default async function TeachersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const q = readParam(sp.q);
  const mode = readParam(sp.mode);
  const subjectId = readParam(sp.subjectId);
  const city = readParam(sp.city);
  const sortBy = readParam(sp.sortBy) || 'rating';
  const maxRateRaw = Number(readParam(sp.maxRateRupees));
  const maxRateRupees =
    Number.isFinite(maxRateRaw) && maxRateRaw >= 300 && maxRateRaw <= 3000
      ? maxRateRaw
      : 2500;

  const initialQuery: TeachersInitialQuery = {
    q,
    mode,
    subjectId,
    city,
    maxRateRupees,
    sortBy,
  };

  const catalog = await fetchServerCatalog({
    q,
    mode,
    subjectId,
    city,
    sortBy,
    maxRateMinor: maxRateRupees * 100,
    includeSubjects: true,
    useDemoFallbackOnError: true,
    useDemoFallbackOnEmpty: false,
  });

  return (
    <TeachersDirectoryClient
      initialTeachers={catalog.teachers}
      initialSubjects={catalog.subjects}
      initialUsingFallback={catalog.usingFallback}
      initialFetchedFromApi={catalog.fetchedFromApi}
      initialQuery={initialQuery}
      initialPath={catalog.teachersPath}
    />
  );
}
