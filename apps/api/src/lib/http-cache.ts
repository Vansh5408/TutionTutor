import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { appCache, type CacheGetOrSetOptions } from './cache.js';

export const PUBLIC_CACHE_CONTROL =
  'public, max-age=15, s-maxage=60, stale-while-revalidate=120';

interface CachedHttpEnvelope<T> {
  payload: T;
  etag: string;
}

export function computeWeakEtag(payload: unknown): string {
  const hash = crypto
    .createHash('sha1')
    .update(JSON.stringify(payload))
    .digest('base64url');
  return `W/"${hash}"`;
}

function normalizeEtagToken(tag: string): string {
  return tag.trim().replace(/^W\//, '');
}

export function ifNoneMatchMatches(
  headerValue: string | string[] | undefined,
  currentEtag: string,
): boolean {
  if (!headerValue) return false;
  const raw = Array.isArray(headerValue) ? headerValue.join(',') : headerValue;
  const target = normalizeEtagToken(currentEtag);

  return raw.split(',').some((part) => {
    const candidate = part.trim();
    return candidate === '*' || normalizeEtagToken(candidate) === target;
  });
}

export async function sendPublicCachedJson<T>(
  request: FastifyRequest,
  reply: FastifyReply,
  options: {
    key: string;
    cacheOptions?: CacheGetOrSetOptions;
    cacheControl?: string;
  },
  fetcher: () => Promise<T>,
): Promise<FastifyReply> {
  const { value, source } = await appCache.getOrSet<CachedHttpEnvelope<T>>(
    options.key,
    async () => {
      const payload = await fetcher();
      return {
        payload,
        etag: computeWeakEtag(payload),
      };
    },
    options.cacheOptions,
  );

  reply.header(
    'Cache-Control',
    options.cacheControl ?? PUBLIC_CACHE_CONTROL,
  );
  reply.header('ETag', value.etag);
  reply.header('Vary', 'Accept-Encoding');
  reply.header('X-Cache', source);

  if (ifNoneMatchMatches(request.headers['if-none-match'], value.etag)) {
    return reply.code(304).send();
  }

  return reply.send(value.payload);
}
