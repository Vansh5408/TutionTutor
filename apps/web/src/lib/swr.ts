'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { webApi } from '@/lib/api';

interface CacheEntry<T> {
  data: T;
  updatedAt: number;
}

interface InFlightEntry<T> {
  promise: Promise<T>;
  controller: AbortController;
  subscribers: number;
}

const MAX_CACHE_ENTRIES = 200;
const cacheStore = new Map<string, CacheEntry<unknown>>();
const inFlightStore = new Map<string, InFlightEntry<unknown>>();
const cacheListeners = new Map<string, Set<() => void>>();

function notifyListeners(key: string) {
  const listeners = cacheListeners.get(key);
  if (!listeners) return;
  for (const fn of listeners) {
    fn();
  }
}

function subscribeKey(key: string, fn: () => void): () => void {
  let set = cacheListeners.get(key);
  if (!set) {
    set = new Set();
    cacheListeners.set(key, set);
  }
  set.add(fn);
  return () => {
    set.delete(fn);
    if (set.size === 0) {
      cacheListeners.delete(key);
    }
  };
}

function setCacheEntry<T>(key: string, data: T): void {
  if (cacheStore.has(key)) {
    cacheStore.delete(key);
  } else if (cacheStore.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cacheStore.keys().next().value;
    if (oldestKey !== undefined) {
      cacheStore.delete(oldestKey);
    }
  }
  cacheStore.set(key, { data, updatedAt: Date.now() });
}

export function getSwrCache<T>(key: string): CacheEntry<T> | null {
  const entry = cacheStore.get(key);
  if (!entry) return null;
  return entry as CacheEntry<T>;
}

export function primeSwrCache<T>(key: string, data: T): void {
  if (!cacheStore.has(key)) {
    setCacheEntry(key, data);
  }
}

export function mutateSwrCache<T>(
  key: string,
  updater: T | ((prev: T | undefined) => T),
): void {
  const existing = cacheStore.get(key)?.data as T | undefined;
  const next =
    typeof updater === 'function'
      ? (updater as (prev: T | undefined) => T)(existing)
      : updater;
  setCacheEntry(key, next);
  notifyListeners(key);
}

export function invalidateSwrCache(prefixOrExact: string): void {
  for (const key of Array.from(cacheStore.keys())) {
    if (key === prefixOrExact || key.startsWith(prefixOrExact)) {
      cacheStore.delete(key);
    }
  }
}

export function clearSwrCache(): void {
  for (const entry of inFlightStore.values()) {
    entry.controller.abort();
  }
  inFlightStore.clear();
  cacheStore.clear();
  for (const listeners of cacheListeners.values()) {
    for (const fn of listeners) {
      fn();
    }
  }
}

function createAbortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('The operation was aborted.', 'AbortError');
  }
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

export function isAbortError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === 'AbortError' || err.message.toLowerCase().includes('aborted'))
  );
}

export interface SwrGetOptions {
  /** Freshness window in ms during which cached data skips revalidation unless forced. */
  dedupIntervalMs?: number;
  /** Maximum age in ms before cached data is ignored on cold reads. */
  maxAgeMs?: number;
  /** Force a fresh network call even if within dedupIntervalMs. */
  force?: boolean;
  /** Caller AbortSignal; cancels underlying fetch if all subscribers abort. */
  signal?: AbortSignal;
}

/**
 * Performs an HTTP GET via webApi with:
 * - in-memory SWR cache updates
 * - single-flight in-flight request deduplication
 * - subscriber-aware AbortController cancellation
 */
export async function swrGet<T>(
  path: string,
  options: SwrGetOptions = {},
): Promise<T> {
  const { dedupIntervalMs = 2000, force = false, signal } = options;

  if (signal?.aborted) {
    throw createAbortError();
  }

  const cached = getSwrCache<T>(path);
  if (!force && cached && Date.now() - cached.updatedAt < dedupIntervalMs) {
    return cached.data;
  }

  let entry = inFlightStore.get(path) as InFlightEntry<T> | undefined;
  if (!entry) {
    const controller = new AbortController();
    const promise = webApi
      .request<T>(path, { method: 'GET', signal: controller.signal })
      .then((data) => {
        setCacheEntry(path, data);
        notifyListeners(path);
        return data;
      })
      .finally(() => {
        const current = inFlightStore.get(path);
        if (current && current.controller === controller) {
          inFlightStore.delete(path);
        }
      });

    entry = {
      promise,
      controller,
      subscribers: 0,
    };
    inFlightStore.set(path, entry as InFlightEntry<unknown>);
  }

  entry.subscribers += 1;

  if (!signal) {
    return entry.promise;
  }

  return new Promise<T>((resolve, reject) => {
    let settled = false;

    const onAbort = () => {
      if (settled) return;
      settled = true;
      if (entry) {
        entry.subscribers = Math.max(0, entry.subscribers - 1);
        if (entry.subscribers === 0) {
          entry.controller.abort();
          if (inFlightStore.get(path)?.controller === entry.controller) {
            inFlightStore.delete(path);
          }
        }
      }
      reject(createAbortError());
    };

    signal.addEventListener('abort', onAbort, { once: true });

    entry.promise.then(
      (data) => {
        signal.removeEventListener('abort', onAbort);
        if (!settled) {
          settled = true;
          resolve(data);
        }
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        if (!settled) {
          settled = true;
          reject(err);
        }
      },
    );
  });
}

export interface UseSwrOptions<T> {
  initialData?: T;
  enabled?: boolean;
  dedupIntervalMs?: number;
  staleTimeMs?: number;
  revalidateOnMount?: boolean;
}

export interface UseSwrResult<T> {
  data: T | undefined;
  error: Error | null;
  isLoading: boolean;
  isValidating: boolean;
  refresh: (force?: boolean) => Promise<T | undefined>;
  mutate: (updater: T | ((prev: T | undefined) => T)) => void;
}

export function useSwrData<T>(
  key: string | null,
  options: UseSwrOptions<T> = {},
): UseSwrResult<T> {
  const {
    initialData,
    enabled = true,
    dedupIntervalMs = 2500,
    staleTimeMs = 15000,
    revalidateOnMount = true,
  } = options;

  if (key && initialData !== undefined) {
    primeSwrCache(key, initialData);
  }

  const [data, setData] = useState<T | undefined>(() => {
    if (key) {
      const cached = getSwrCache<T>(key);
      if (cached) return cached.data;
    }
    return initialData;
  });
  const [error, setError] = useState<Error | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(() => {
    if (!enabled || !key) return false;
    const cached = getSwrCache<T>(key);
    return cached === null && initialData === undefined;
  });
  const [isValidating, setIsValidating] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const keyRef = useRef<string | null>(key);
  keyRef.current = key;

  useEffect(() => {
    if (!key) {
      setData(initialData);
      setIsLoading(false);
      return;
    }
    const cached = getSwrCache<T>(key);
    if (cached) {
      setData(cached.data);
      setIsLoading(false);
    } else if (initialData !== undefined) {
      setData(initialData);
      setIsLoading(false);
    } else if (enabled) {
      setIsLoading(true);
    }

    return subscribeKey(key, () => {
      const next = getSwrCache<T>(key);
      if (next) {
        setData(next.data);
        setError(null);
        setIsLoading(false);
      }
    });
  }, [key, enabled, initialData]);

  const refresh = useCallback(
    async (force = false): Promise<T | undefined> => {
      if (!key || !enabled) return undefined;

      const cached = getSwrCache<T>(key);
      if (!force && cached && Date.now() - cached.updatedAt < dedupIntervalMs) {
        setData(cached.data);
        setIsLoading(false);
        return cached.data;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (!cached && data === undefined) {
        setIsLoading(true);
      }
      setIsValidating(true);

      try {
        const fresh = await swrGet<T>(key, {
          dedupIntervalMs: force ? 0 : dedupIntervalMs,
          force,
          signal: controller.signal,
        });
        if (!controller.signal.aborted && keyRef.current === key) {
          setData(fresh);
          setError(null);
        }
        return fresh;
      } catch (err) {
        if (!isAbortError(err) && keyRef.current === key) {
          setError(err instanceof Error ? err : new Error('Request failed'));
        }
        return undefined;
      } finally {
        if (!controller.signal.aborted && keyRef.current === key) {
          setIsLoading(false);
          setIsValidating(false);
        }
      }
    },
    [key, enabled, dedupIntervalMs, data],
  );

  useEffect(() => {
    if (!key || !enabled) return;
    const cached = getSwrCache<T>(key);
    const isFresh = cached && Date.now() - cached.updatedAt < staleTimeMs;
    if (revalidateOnMount && !isFresh) {
      void refresh(false);
    } else if (cached) {
      setData(cached.data);
      setIsLoading(false);
    }
    return () => {
      abortRef.current?.abort();
    };
  }, [key, enabled, staleTimeMs, revalidateOnMount, refresh]);

  const mutate = useCallback(
    (updater: T | ((prev: T | undefined) => T)) => {
      if (!key) return;
      mutateSwrCache<T>(key, updater);
    },
    [key],
  );

  return { data, error, isLoading, isValidating, refresh, mutate };
}
