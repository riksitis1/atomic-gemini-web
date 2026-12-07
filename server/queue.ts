export interface QueueSnapshot {
  active: number;
  waiting: number;
  total: number;
  maxWaiting: number;
}

export interface QueueUpdate {
  position: number; // 0 = active now, >=1 = waiting in line
  ahead: number;
  waiting: number;
}

interface QueuedEntry {
  onUpdate: (update: QueueUpdate) => void;
  resolve: (release: () => void) => void;
  reject: (err: Error) => void;
  cleanup: () => void;
}

export class QueueFullError extends Error {
  constructor(maxWaiting: number) {
    super(`Queue is full (${maxWaiting} requests waiting). Please try again shortly.`);
    this.name = 'QueueFullError';
  }
}

export class QueueAbortedError extends Error {
  constructor() {
    super('Request cancelled while waiting in queue.');
    this.name = 'QueueAbortedError';
  }
}

/**
 * Serializes inference requests (FIFO, concurrency = 1) so multiple users
 * share a single local GPU cleanly without thrashing or timing out.
 */
export class RequestQueue {
  private active = 0;
  private readonly waiting: QueuedEntry[] = [];
  private readonly maxWaiting: number;

  constructor(maxWaiting = 25) {
    this.maxWaiting = maxWaiting;
  }

  getStats(): QueueSnapshot {
    return {
      active: this.active,
      waiting: this.waiting.length,
      total: this.active + this.waiting.length,
      maxWaiting: this.maxWaiting
    };
  }

  private notifyWaiting(): void {
    const totalWaiting = this.waiting.length;
    this.waiting.forEach((entry, idx) => {
      entry.onUpdate({
        position: idx + 1,
        ahead: idx + this.active,
        waiting: totalWaiting
      });
    });
  }

  private createRelease(): () => void {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.active = Math.max(0, this.active - 1);
      this.dispatchNext();
    };
  }

  private dispatchNext(): void {
    if (this.active > 0 || this.waiting.length === 0) {
      this.notifyWaiting();
      return;
    }

    const next = this.waiting.shift();
    if (!next) return;

    next.cleanup();
    this.active = 1;
    next.onUpdate({
      position: 0,
      ahead: 0,
      waiting: this.waiting.length
    });
    this.notifyWaiting();
    next.resolve(this.createRelease());
  }

  acquire(
    onUpdate: (update: QueueUpdate) => void,
    signal?: AbortSignal
  ): Promise<() => void> {
    if (signal?.aborted) {
      return Promise.reject(new QueueAbortedError());
    }

    if (this.active === 0 && this.waiting.length === 0) {
      this.active = 1;
      onUpdate({ position: 0, ahead: 0, waiting: 0 });
      return Promise.resolve(this.createRelease());
    }

    if (this.waiting.length >= this.maxWaiting) {
      return Promise.reject(new QueueFullError(this.maxWaiting));
    }

    return new Promise<() => void>((resolve, reject) => {
      const entry: QueuedEntry = {
        onUpdate,
        resolve,
        reject,
        cleanup: () => {}
      };

      const onAbort = () => {
        const idx = this.waiting.indexOf(entry);
        if (idx !== -1) {
          this.waiting.splice(idx, 1);
          this.notifyWaiting();
        }
        entry.cleanup();
        reject(new QueueAbortedError());
      };

      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
        entry.cleanup = () => signal.removeEventListener('abort', onAbort);
      }

      this.waiting.push(entry);
      // Notify this entry (and update waiting counts for others).
      this.notifyWaiting();
    });
  }
}
