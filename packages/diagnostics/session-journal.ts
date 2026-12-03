export type JournalRow = { sequence: number; atMs: number; channel: 'event' | 'state' | 'summary'; value: unknown };
type Chunk = { session: string; first: number; payload: string };
export interface JournalStorage {
  write(chunk: Chunk): Promise<void>;
  read(session: string): Promise<readonly Chunk[]>;
}

const maxBytes = 8 * 1024 * 1024;
const maxQueuedRows = 2048;
const rowsPerChunk = 64;
const encoder = new TextEncoder();

function errorCategory(error: unknown) {
  const name = error instanceof Error ? error.name : '';
  if (name === 'QuotaExceededError') return 'quota';
  if (name === 'SecurityError') return 'blocked';
  return 'unavailable';
}

export function createSessionJournal(session: string, storage?: JournalStorage) {
  let queue: JournalRow[] = [];
  let writer: Promise<void> | undefined;
  let written = 0, bytes = 0, lost = 0;
  let failure: string | undefined = storage ? undefined : 'unavailable';
  function flush() {
    if (writer || !storage || failure || !queue.length) return writer;
    const drain = async () => {
      while (queue.length && !failure) {
        const rows = queue.splice(0, rowsPerChunk);
        try {
          const payload = JSON.stringify(rows);
          const length = encoder.encode(payload).length;
          if (bytes + length > maxBytes) {
            failure = 'session-size-limit';
            lost += rows.length;
            break;
          }
          await storage.write({ session, first: rows[0].sequence, payload });
          written += rows.length;
          bytes += length;
        } catch (error) {
          failure = errorCategory(error);
          lost += rows.length;
        }
      }
      if (failure) {
        lost += queue.length;
        queue = [];
      }
    };
    writer = drain().finally(() => { writer = undefined; });
    return writer;
  }
  return {
    append(row: JournalRow) {
      if (failure || queue.length >= maxQueuedRows) { lost++; return; }
      queue.push(row);
      if (queue.length >= rowsPerChunk) void flush();
    },
    flush,
    async exportRows() {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timedOut = Symbol('timeout');
      const load = async () => {
        do { await flush(); } while (!failure && queue.length);
        if (!storage || !written) return [];
        return (await storage.read(session)).flatMap(chunk => JSON.parse(chunk.payload) as JournalRow[]);
      };
      let rows: JournalRow[] = [], exportFailure: string | undefined;
      try {
        const result = await Promise.race([load(), new Promise<typeof timedOut>(resolve => {
          timer = setTimeout(() => resolve(timedOut), 3000);
        })]);
        if (result === timedOut) exportFailure = 'read-timeout';
        else rows = result;
      } catch (error) {
        exportFailure = errorCategory(error);
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
      return { rows, status: { persistedRows: written, bytes, lostRows: lost, queuedRows: queue.length,
        byteLimit: maxBytes, queueLimit: maxQueuedRows, failure: failure ?? null, exportFailure: exportFailure ?? null } };
    },
  };
}

const day = 86_400_000;
function request<T>(operation: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    operation.onsuccess = () => resolve(operation.result);
    operation.onerror = () => reject(operation.error);
  });
}

function completed(transaction: IDBTransaction): Promise<void> {
  const result = new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });
  void result.catch(() => {});
  return result;
}

const sessionRange = (session: string) => IDBKeyRange.bound([session, 0], [session, Number.MAX_SAFE_INTEGER]);

export function indexedSessionStorage(session: string, factory: IDBFactory): JournalStorage {
  let database: Promise<IDBDatabase> | undefined;
  function open() {
    return database ??= (async () => {
      const opening = factory.open('nsk-diagnostic-journal', 1);
      opening.onupgradeneeded = () => {
        opening.result.createObjectStore('chunks', { keyPath: ['session', 'first'] });
        opening.result.createObjectStore('sessions', { keyPath: 'id' });
      };
      const db = await request(opening);
      const tx = db.transaction(['sessions', 'chunks'], 'readwrite');
      const done = completed(tx);
      const sessions = tx.objectStore('sessions'), chunks = tx.objectStore('chunks');
      const now = Date.now();
      const old = (await request(sessions.getAll()) as { id: string; touched: number }[])
        .filter(row => row.id !== session).sort((a, b) => b.touched - a.touched);
      let retained = 0;
      for (const row of old) {
        const age = now - row.touched;
        if (age > 7 * day || (retained >= 3 && age > 30 * 60_000)) {
          chunks.delete(sessionRange(row.id));
          sessions.delete(row.id);
        } else retained++;
      }
      if (retained < 4) sessions.put({ id: session, touched: now });
      await done;
      if (retained >= 4) { db.close(); throw new DOMException('Journal slots occupied', 'QuotaExceededError'); }
      return db;
    })();
  }
  return {
    async write(chunk) {
      const db = await open();
      const tx = db.transaction(['sessions', 'chunks'], 'readwrite');
      const done = completed(tx);
      const sessions = tx.objectStore('sessions');
      if (!await request(sessions.getKey(session))) {
        await done;
        throw new DOMException('Journal expired', 'QuotaExceededError');
      }
      sessions.put({ id: session, touched: Date.now() });
      tx.objectStore('chunks').put(chunk);
      await done;
    },
    async read() {
      const db = await open();
      return request(db.transaction('chunks').objectStore('chunks').getAll(sessionRange(session))) as Promise<Chunk[]>;
    },
  };
}
