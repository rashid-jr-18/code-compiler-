export type ExecutionPriority = 'high' | 'normal';

interface QueuedTask<T> {
  priority: ExecutionPriority;
  fn: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
  enqueuedAt: number;
}

const DEFAULT_CONCURRENCY = Math.max(
  1,
  Number.parseInt(process.env.PISTON_MAX_CONCURRENT || '4', 10) || 4
);
const DEFAULT_MAX_QUEUE = Math.max(
  20,
  Number.parseInt(process.env.PISTON_MAX_QUEUE || '250', 10) || 250
);

/**
 * Bounded priority FIFO queue for Piston code execution.
 * Prevents simultaneous exam submissions from thrashing Piston CPU or timing out.
 */
class ExecutionQueue {
  private readonly concurrency: number;
  private readonly maxQueueSize: number;
  private activeCount = 0;
  private highQueue: Array<QueuedTask<unknown>> = [];
  private normalQueue: Array<QueuedTask<unknown>> = [];

  constructor(concurrency = DEFAULT_CONCURRENCY, maxQueueSize = DEFAULT_MAX_QUEUE) {
    this.concurrency = concurrency;
    this.maxQueueSize = maxQueueSize;
  }

  getStats() {
    return {
      active: this.activeCount,
      highPending: this.highQueue.length,
      normalPending: this.normalQueue.length,
      totalPending: this.highQueue.length + this.normalQueue.length,
      concurrency: this.concurrency,
    };
  }

  enqueue<T>(priority: ExecutionPriority, fn: () => Promise<T>): Promise<T> {
    const pendingTotal = this.highQueue.length + this.normalQueue.length;
    if (pendingTotal >= this.maxQueueSize) {
      return Promise.reject(
        new Error('Execution queue is currently at capacity. Please retry in a few seconds.')
      );
    }

    return new Promise<T>((resolve, reject) => {
      const task: QueuedTask<T> = {
        priority,
        fn,
        resolve,
        reject,
        enqueuedAt: Date.now(),
      };
      if (priority === 'high') {
        this.highQueue.push(task as QueuedTask<unknown>);
      } else {
        this.normalQueue.push(task as QueuedTask<unknown>);
      }
      this.drain();
    });
  }

  private drain() {
    while (this.activeCount < this.concurrency) {
      const next = this.highQueue.shift() ?? this.normalQueue.shift();
      if (!next) break;

      this.activeCount++;
      next
        .fn()
        .then((res) => next.resolve(res))
        .catch((err) => next.reject(err))
        .finally(() => {
          this.activeCount--;
          this.drain();
        });
    }
  }
}

const globalForQueue = globalThis as unknown as {
  pistonExecutionQueue?: ExecutionQueue;
};

export const executionQueue =
  globalForQueue.pistonExecutionQueue ||
  (globalForQueue.pistonExecutionQueue = new ExecutionQueue());
