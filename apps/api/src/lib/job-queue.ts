import { env } from '../config/env.js';

export interface BackgroundJobOptions {
  maxRetries?: number;
}

interface QueuedJob {
  name: string;
  task: () => Promise<void>;
  attempt: number;
  maxRetries: number;
}

export class BackgroundJobQueue {
  private readonly queue: QueuedJob[] = [];
  private readonly maxQueueSize: number;
  private readonly concurrency: number;
  private readonly defaultMaxRetries: number;
  private readonly retryBaseDelayMs: number;
  private active = 0;
  private processedTotal = 0;
  private failedTotal = 0;
  private droppedTotal = 0;
  private scheduled = false;
  private lastDropLogAt = 0;
  private drainWaiters: Array<() => void> = [];

  constructor(options?: {
    maxQueueSize?: number;
    concurrency?: number;
    defaultMaxRetries?: number;
    retryBaseDelayMs?: number;
  }) {
    this.maxQueueSize = Math.max(10, options?.maxQueueSize ?? 10_000);
    this.concurrency = Math.max(1, options?.concurrency ?? 8);
    this.defaultMaxRetries = Math.max(0, options?.defaultMaxRetries ?? 2);
    this.retryBaseDelayMs = Math.max(5, options?.retryBaseDelayMs ?? 50);
  }

  enqueue(
    name: string,
    task: () => Promise<void>,
    options: BackgroundJobOptions = {},
  ): boolean {
    if (this.queue.length >= this.maxQueueSize) {
      this.droppedTotal += 1;
      const now = Date.now();
      if (now - this.lastDropLogAt > 5000 && env.NODE_ENV !== 'test') {
        this.lastDropLogAt = now;
        console.warn(
          `[job-queue] Queue full (${this.maxQueueSize}); dropped non-critical job "${name}"`,
        );
      }
      return false;
    }

    this.queue.push({
      name,
      task,
      attempt: 0,
      maxRetries: options.maxRetries ?? this.defaultMaxRetries,
    });
    this.schedulePump();
    return true;
  }

  private schedulePump(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      this.pump();
    });
  }

  private pump(): void {
    while (this.active < this.concurrency && this.queue.length > 0) {
      const job = this.queue.shift()!;
      this.active += 1;
      void this.runJob(job);
    }
    this.notifyDrainWaiters();
  }

  private async runJob(job: QueuedJob): Promise<void> {
    try {
      await job.task();
      this.processedTotal += 1;
    } catch (err) {
      if (job.attempt < job.maxRetries) {
        const nextAttempt = job.attempt + 1;
        const delayMs = this.retryBaseDelayMs * 2 ** (nextAttempt - 1);
        const timer = setTimeout(() => {
          if (this.queue.length < this.maxQueueSize) {
            this.queue.push({ ...job, attempt: nextAttempt });
            this.schedulePump();
          } else {
            this.droppedTotal += 1;
            this.notifyDrainWaiters();
          }
        }, delayMs);
        timer.unref();
      } else {
        this.failedTotal += 1;
        if (env.NODE_ENV !== 'test') {
          const msg = err instanceof Error ? err.message : String(err);
          console.warn(`[job-queue] Job "${job.name}" failed permanently: ${msg}`);
        }
      }
    } finally {
      this.active -= 1;
      this.pump();
    }
  }

  private notifyDrainWaiters(): void {
    if (this.active === 0 && this.queue.length === 0 && this.drainWaiters.length > 0) {
      const waiters = this.drainWaiters.splice(0, this.drainWaiters.length);
      for (const resolve of waiters) resolve();
    }
  }

  async drain(timeoutMs = 3000): Promise<boolean> {
    if (this.active === 0 && this.queue.length === 0) {
      return true;
    }
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        const idx = this.drainWaiters.indexOf(onDrained);
        if (idx !== -1) this.drainWaiters.splice(idx, 1);
        resolve(false);
      }, timeoutMs);
      timer.unref();

      const onDrained = () => {
        clearTimeout(timer);
        resolve(true);
      };
      this.drainWaiters.push(onDrained);
    });
  }

  resetStats(): void {
    this.processedTotal = 0;
    this.failedTotal = 0;
    this.droppedTotal = 0;
  }

  getStats() {
    return {
      pending: this.queue.length,
      active: this.active,
      maxQueueSize: this.maxQueueSize,
      concurrency: this.concurrency,
      processedTotal: this.processedTotal,
      failedTotal: this.failedTotal,
      droppedTotal: this.droppedTotal,
    };
  }
}

export const backgroundJobQueue = new BackgroundJobQueue({
  maxQueueSize: 10_000,
  concurrency: 8,
  defaultMaxRetries: 2,
  retryBaseDelayMs: 50,
});
