import { recordCacheEvent, type PublicCacheName } from '../observability/metrics.js';

type Entry = { until: number; serialized: Promise<string>; bytes: number };

/** Per API process. Only JSON from public, independent reads may be stored.
 * The byte budget covers serialized payloads. Pending loads count towards
 * the entry limit too. No timers and no lifetime extension on a hit. */
export class PublicReadCache<T> {
  private readonly entries = new Map<string, Entry>();
  private bytes = 0;

  constructor(
    private readonly name: PublicCacheName,
    private readonly limits: { entries: number; bytes: number; ttlMs: number },
    private readonly now = () => performance.now(),
  ) {}

  clear(): void {
    if (this.entries.size) recordCacheEvent(this.name, 'invalidated', this.entries.size);
    this.entries.clear();
    this.bytes = 0;
  }

  private remove(key: string): void {
    this.bytes -= this.entries.get(key)!.bytes;
    this.entries.delete(key);
  }

  private evictOldest(): void {
    this.remove(this.entries.keys().next().value!);
    recordCacheEvent(this.name, 'evicted');
  }

  async read(key: string, load: () => Promise<T>, checkReuse?: () => Promise<void>): Promise<T> {
    const start = this.now();
    const prior = this.entries.get(key);
    if (prior && start < prior.until) {
      // Move a reused entry to the back of the eviction queue.
      this.entries.delete(key);
      this.entries.set(key, prior);
      const event = prior.bytes ? 'hit' : 'coalesced';
      const serialized = await prior.serialized;
      if (checkReuse) await checkReuse();
      recordCacheEvent(this.name, event);
      return JSON.parse(serialized) as T;
    }
    if (prior) {
      this.remove(key);
      recordCacheEvent(this.name, 'expired');
    }

    recordCacheEvent(this.name, 'miss');
    if (this.entries.size >= this.limits.entries) this.evictOldest();
    const entry: Entry = {
      until: start + this.limits.ttlMs,
      serialized: load().then((value) => JSON.stringify(value)),
      bytes: 0,
    };
    this.entries.set(key, entry);
    try {
      const serialized = await entry.serialized;
      // A commit or eviction while this load ran must win, even if another
      // reader has already repopulated the same key.
      if (this.entries.get(key) === entry) {
        const size = Buffer.byteLength(serialized);
        if (size > this.limits.bytes || this.now() >= entry.until) {
          this.remove(key);
          recordCacheEvent(this.name, size > this.limits.bytes ? 'oversize' : 'expired');
        } else {
          entry.bytes = size;
          this.bytes += size;
          while (this.bytes > this.limits.bytes) this.evictOldest();
        }
      }
      return JSON.parse(serialized) as T;
    } catch (error) {
      if (this.entries.get(key) === entry) this.remove(key);
      recordCacheEvent(this.name, 'load_error');
      throw error;
    }
  }
}
