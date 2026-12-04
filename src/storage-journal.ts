type Entry = { revision: number; value: unknown; pending: boolean };
type RecordData = { clock: number; entries: Record<string, Entry> };
type LocalStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type Receipt = { revision: number; value: unknown };
export class StorageJournal {
  private version = 0;
  private listeners = new Set<() => void>();
  private jobs = new Map<string, Promise<void>>();
  private errors = new Map<string, string>();
  constructor(private local: LocalStore) {}
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getSnapshot = () => this.version;
  private changed() {
    this.version++;
    this.listeners.forEach((listener) => listener());
  }
  private key(id: string) {
    return 'studio:storage-journal:' + id;
  }
  private read(id: string): RecordData {
    const raw = this.local.getItem(this.key(id));
    if (!raw) {
      return { clock: 0, entries: {} };
    }
    const data = JSON.parse(raw);
    if (
      !Number.isSafeInteger(data.clock) ||
      !data.entries ||
      typeof data.entries !== 'object' ||
      Object.values(data.entries).some(
        (entry: any) =>
          !entry || !Number.isSafeInteger(entry.revision) || typeof entry.pending !== 'boolean'
      )
    ) {
      throw Error('本地暂存记录无效，请保留当前页面并导出数据');
    }
    return data;
  }
  private write(id: string, data: RecordData) {
    const encoded = JSON.stringify(data);
    if (encoded.length > 1500000) {
      throw Error('本地暂存空间不足，请等待保存完成后重试');
    }
    this.local.setItem(this.key(id), encoded);
    this.changed();
  }
  stage(id: string, key: string, value: unknown) {
    const encoded = JSON.stringify(value);
    if (!encoded || encoded.length > 50000 || key.length > 100) {
      throw Error('应用数据超过存储限制');
    }
    const data = this.read(id);
    const revision = Math.max(Date.now() * 1000, data.clock + 1);
    data.clock = revision;
    Object.defineProperty(data.entries, key, {
      value: { revision, value: JSON.parse(encoded), pending: true },
      enumerable: true,
      configurable: true,
      writable: true,
    });
    this.write(id, data);
    this.errors.delete(id);
    return revision;
  }
  merge(id: string, server: Record<string, unknown>, revisions: Record<string, number> = {}) {
    let data: RecordData;
    try {
      data = this.read(id);
    } catch (error) {
      this.fail(id, (error as Error).message);
      return { ...server };
    }
    const result = { ...server };
    let modified = false;
    for (const [key, entry] of Object.entries(data.entries)) {
      if ((revisions[key] || 0) >= entry.revision) {
        delete data.entries[key];
        modified = true;
      } else {
        Object.defineProperty(result, key, {
          value: entry.value,
          enumerable: true,
          configurable: true,
          writable: true,
        });
      }
    }
    if (modified) {
      this.write(id, data);
    }
    return result;
  }
  status(id: string) {
    try {
      return {
        pending: Object.values(this.read(id).entries).filter((entry) => entry.pending).length,
        error: this.errors.get(id) || '',
      };
    } catch (error) {
      return { pending: 0, error: (error as Error).message };
    }
  }
  fail(id: string, message: string) {
    this.errors.set(id, message);
    this.changed();
  }
  clear(id: string) {
    this.local.removeItem(this.key(id));
    this.errors.delete(id);
    this.changed();
  }
  flush(
    id: string,
    send: (key: string, value: unknown, revision: number) => Promise<Receipt>
  ): Promise<void> {
    const existing = this.jobs.get(id);
    if (existing) {
      return existing;
    }
    const job = (async () => {
      await Promise.resolve();
      try {
        this.errors.delete(id);
        this.changed();
        while (true) {
          const next = Object.entries(this.read(id).entries).find(([, entry]) => entry.pending);
          if (!next) {
            return;
          }
          const [key, entry] = next;
          const receipt = await send(key, entry.value, entry.revision);
          if (!Number.isSafeInteger(receipt.revision) || receipt.revision < entry.revision) {
            throw Error('服务器尚未确认保存，请重试');
          }
          const data = this.read(id);
          if (data.entries[key]?.revision === entry.revision) {
            data.entries[key] = {
              revision: receipt.revision,
              value: receipt.value,
              pending: false,
            };
            data.clock = Math.max(data.clock, receipt.revision);
            this.write(id, data);
          }
        }
      } catch (error) {
        this.fail(id, (error as Error).message);
        throw error;
      } finally {
        this.jobs.delete(id);
      }
    })();
    this.jobs.set(id, job);
    return job;
  }
}
