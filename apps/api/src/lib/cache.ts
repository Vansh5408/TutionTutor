import type { Redis } from 'ioredis';
import { env } from '../config/env.js';
import { createRedisClient, getRedisClient, isRedisReady } from './redis.js';

interface LruEntry<T> {
  value: T;
  expiresAt: number;
  tags: string[];
}

export class LruCache<T = unknown> {
  private readonly store = new Map<string, LruEntry<T>>();
  private readonly tagIndex = new Map<string, Set<string>>();
  readonly maxEntries: number;

  constructor(maxEntries = 5000) {
    this.maxEntries = Math.max(16, maxEntries);
  }

  get(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;

    if (entry.expiresAt <= Date.now()) {
      this.delete(key);
      return undefined;
    }

    // Refresh insertion order for O(1) LRU tracking
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T, ttlMs: number, tags: string[] = []): void {
    if (ttlMs <= 0) return;

    if (this.store.has(key)) {
      this.delete(key);
    }

    while (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) break;
      this.delete(oldestKey);
    }

    const cleanTags = [...new Set(tags.filter(Boolean))];
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlMs,
      tags: cleanTags,
    });

    for (const tag of cleanTags) {
      let keys = this.tagIndex.get(tag);
      if (!keys) {
        keys = new Set<string>();
        this.tagIndex.set(tag, keys);
      }
      keys.add(key);
    }
  }

  delete(key: string): boolean {
    const entry = this.store.get(key);
    if (!entry) return false;
    this.store.delete(key);

    for (const tag of entry.tags) {
      const keys = this.tagIndex.get(tag);
      if (!keys) continue;
      keys.delete(key);
      if (keys.size === 0) {
        this.tagIndex.delete(tag);
      }
    }
    return true;
  }

  deleteByPrefix(prefix: string): number {
    let removed = 0;
    for (const key of [...this.store.keys()]) {
      if (key.startsWith(prefix)) {
        if (this.delete(key)) removed += 1;
      }
    }
    return removed;
  }

  deleteByTag(tag: string): number {
    const keys = this.tagIndex.get(tag);
    if (!keys || keys.size === 0) return 0;
    let removed = 0;
    for (const key of [...keys]) {
      if (this.delete(key)) removed += 1;
    }
    return removed;
  }

  clear(): void {
    this.store.clear();
    this.tagIndex.clear();
  }

  get size(): number {
    return this.store.size;
  }
}

export interface CacheGetOrSetOptions {
  ttlMs?: number;
  l1TtlMs?: number;
  tags?: string[];
}

export type CacheHitSource = 'L1' | 'L2' | 'COALESCED' | 'MISS';

export interface MultiTierCacheOptions {
  maxL1Entries?: number;
  keyPrefix?: string;
  redisClient?: Redis | null;
  enablePubSub?: boolean;
}

const INVALIDATION_CHANNEL = 'tp:cache:invalidate';

export class MultiTierCache {
  private readonly l1: LruCache<unknown>;
  private readonly keyPrefix: string;
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private readonly redisOverride?: Redis | null;
  private subClient: Redis | null = null;
  private pubSubInitialized = false;

  private l1Hits = 0;
  private l2Hits = 0;
  private coalescedHits = 0;
  private misses = 0;

  constructor(options: MultiTierCacheOptions = {}) {
    this.l1 = new LruCache(options.maxL1Entries ?? 5000);
    this.keyPrefix = options.keyPrefix ?? 'tp:v1:';
    this.redisOverride = options.redisClient;

    if (options.enablePubSub && env.REDIS_URL && env.NODE_ENV !== 'test') {
      this.initInvalidationPubSub();
    }
  }

  private getRedis(): Redis | null {
    if (this.redisOverride !== undefined) {
      return this.redisOverride;
    }
    return getRedisClient();
  }

  private isRedisAvailable(): boolean {
    const client = this.getRedis();
    if (!client) return false;
    return isRedisReady(client);
  }

  private fullKey(key: string): string {
    return `${this.keyPrefix}${key}`;
  }

  private tagKey(tag: string): string {
    return `${this.keyPrefix}__tag:${tag}`;
  }

  private initInvalidationPubSub(): void {
    if (this.pubSubInitialized) return;
    this.pubSubInitialized = true;
    const sub = createRedisClient('cache-sub');
    if (!sub) return;
    this.subClient = sub;

    sub.subscribe(INVALIDATION_CHANNEL).catch(() => undefined);
    sub.on('message', (_channel, rawMsg) => {
      try {
        const parsed = JSON.parse(rawMsg) as {
          type?: 'key' | 'tag' | 'prefix' | 'clear';
          target?: string;
        };
        if (parsed.type === 'key' && parsed.target) {
          this.l1.delete(parsed.target);
        } else if (parsed.type === 'tag' && parsed.target) {
          this.l1.deleteByTag(parsed.target);
        } else if (parsed.type === 'prefix' && parsed.target) {
          this.l1.deleteByPrefix(parsed.target);
        } else if (parsed.type === 'clear') {
          this.l1.clear();
        }
      } catch {
        // Ignore malformed pubsub messages
      }
    });
  }

  private async readFromL2<T>(key: string): Promise<T | undefined> {
    const redis = this.getRedis();
    if (!redis || !isRedisReady(redis)) return undefined;

    try {
      const raw = await redis.get(this.fullKey(key));
      if (raw === null) return undefined;
      return JSON.parse(raw) as T;
    } catch {
      return undefined;
    }
  }

  private async writeToL2<T>(
    key: string,
    value: T,
    ttlMs: number,
    tags: string[],
  ): Promise<void> {
    const redis = this.getRedis();
    if (!redis || !isRedisReady(redis) || ttlMs <= 0) return;

    try {
      const serialized = JSON.stringify(value);
      const fk = this.fullKey(key);
      const pipeline = redis.pipeline();
      pipeline.set(fk, serialized, 'PX', ttlMs);
      for (const tag of tags) {
        if (!tag) continue;
        const tk = this.tagKey(tag);
        pipeline.sadd(tk, fk);
        pipeline.pexpire(tk, Math.max(ttlMs, 120_000));
      }
      await pipeline.exec();
    } catch {
      // Graceful fallback: L1 already holds the value
    }
  }

  private publishInvalidation(
    type: 'key' | 'tag' | 'prefix' | 'clear',
    target = '',
  ): void {
    const redis = this.getRedis();
    if (!redis || !isRedisReady(redis)) return;
    redis
      .publish(INVALIDATION_CHANNEL, JSON.stringify({ type, target }))
      .catch(() => undefined);
  }

  /**
   * L1 LRU -> single-flight stampede guard -> L2 Redis -> origin fetcher.
   */
  async getOrSet<T>(
    key: string,
    fetcher: () => Promise<T>,
    options: CacheGetOrSetOptions = {},
  ): Promise<{ value: T; source: CacheHitSource }> {
    const ttlMs = options.ttlMs ?? 30_000;
    const l1TtlMs = Math.min(ttlMs, options.l1TtlMs ?? ttlMs);
    const tags = options.tags ?? [];

    const l1Hit = this.l1.get(key);
    if (l1Hit !== undefined) {
      this.l1Hits += 1;
      return { value: l1Hit as T, source: 'L1' };
    }

    const existingFlight = this.inFlight.get(key) as Promise<T> | undefined;
    if (existingFlight) {
      this.coalescedHits += 1;
      const value = await existingFlight;
      return { value, source: 'COALESCED' };
    }

    let resolveSource: CacheHitSource = 'MISS';
    const flight = (async (): Promise<T> => {
      const l2Hit = await this.readFromL2<T>(key);
      if (l2Hit !== undefined) {
        this.l2Hits += 1;
        resolveSource = 'L2';
        this.l1.set(key, l2Hit, l1TtlMs, tags);
        return l2Hit;
      }

      this.misses += 1;
      resolveSource = 'MISS';
      const fresh = await fetcher();
      if (fresh !== undefined) {
        this.l1.set(key, fresh, l1TtlMs, tags);
        await this.writeToL2(key, fresh, ttlMs, tags);
      }
      return fresh;
    })();

    this.inFlight.set(key, flight);
    try {
      const value = await flight;
      return { value, source: resolveSource };
    } finally {
      if (this.inFlight.get(key) === flight) {
        this.inFlight.delete(key);
      }
    }
  }

  async getOrSetValue<T>(
    key: string,
    fetcher: () => Promise<T>,
    options: CacheGetOrSetOptions = {},
  ): Promise<T> {
    const result = await this.getOrSet(key, fetcher, options);
    return result.value;
  }

  async invalidateKey(key: string): Promise<void> {
    this.l1.delete(key);
    const redis = this.getRedis();
    if (redis && isRedisReady(redis)) {
      await redis.del(this.fullKey(key)).catch(() => undefined);
      this.publishInvalidation('key', key);
    }
  }

  async invalidateTag(tag: string): Promise<void> {
    this.l1.deleteByTag(tag);
    const redis = this.getRedis();
    if (redis && isRedisReady(redis)) {
      try {
        const tk = this.tagKey(tag);
        const members = await redis.smembers(tk);
        if (members.length > 0) {
          await redis.del(...members, tk);
        } else {
          await redis.del(tk);
        }
        this.publishInvalidation('tag', tag);
      } catch {
        // Ignore Redis invalidation error
      }
    }
  }

  async invalidatePrefix(prefix: string): Promise<void> {
    this.l1.deleteByPrefix(prefix);
    const redis = this.getRedis();
    if (redis && isRedisReady(redis)) {
      try {
        let cursor = '0';
        const pattern = `${this.fullKey(prefix)}*`;
        do {
          const [nextCursor, keys] = await redis.scan(
            cursor,
            'MATCH',
            pattern,
            'COUNT',
            100,
          );
          cursor = nextCursor;
          if (keys.length > 0) {
            await redis.del(...keys);
          }
        } while (cursor !== '0');
        this.publishInvalidation('prefix', prefix);
      } catch {
        // Ignore Redis scan error
      }
    }
  }

  clearLocal(): void {
    this.l1.clear();
  }

  resetStats(): void {
    this.l1Hits = 0;
    this.l2Hits = 0;
    this.coalescedHits = 0;
    this.misses = 0;
  }

  getStats() {
    const total =
      this.l1Hits + this.l2Hits + this.coalescedHits + this.misses;
    const hitCount = this.l1Hits + this.l2Hits + this.coalescedHits;
    return {
      mode: this.getRedis() ? ('l1+redis' as const) : ('l1_only' as const),
      redisConnected: this.isRedisAvailable(),
      l1Entries: this.l1.size,
      l1MaxEntries: this.l1.maxEntries,
      l1Hits: this.l1Hits,
      l2Hits: this.l2Hits,
      coalescedHits: this.coalescedHits,
      misses: this.misses,
      cacheHitRate: total > 0 ? Number((hitCount / total).toFixed(4)) : 0,
      inFlightCoalescedKeys: this.inFlight.size,
    };
  }
}

export const appCache = new MultiTierCache({
  maxL1Entries: 5000,
  keyPrefix: 'tp:v1:',
  enablePubSub: true,
});

export async function invalidateCatalogCaches(teacherId?: string): Promise<void> {
  await Promise.all([
    appCache.invalidateTag('subjects'),
    appCache.invalidateTag('teachers'),
    ...(teacherId ? [appCache.invalidateTag(`teacher:${teacherId}`)] : []),
  ]);
}

export async function invalidateTeacherCaches(teacherId?: string): Promise<void> {
  await Promise.all([
    appCache.invalidateTag('teachers'),
    ...(teacherId
      ? [
          appCache.invalidateTag(`teacher:${teacherId}`),
          appCache.invalidateTag(`slots:${teacherId}`),
        ]
      : [appCache.invalidateTag('slots')]),
  ]);
}

export async function invalidateTeacherSlotsCache(teacherId: string): Promise<void> {
  await appCache.invalidateTag(`slots:${teacherId}`);
}

export async function invalidateAdminCaches(): Promise<void> {
  await appCache.invalidateTag('admin');
}

export async function invalidateSettingsCache(): Promise<void> {
  await appCache.invalidateTag('settings');
}
