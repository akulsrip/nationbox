import { headerOf } from './format';
import type { SaveMeta } from './format';

/**
 * Where saves live. The browser build uses IndexedDB; a desktop build (Tauri or Electron) can add a
 * backend that reads and writes real files in a save folder, with no change to the game. A backend
 * stores and returns the text of a save file as it is.
 */
export interface SaveStorage {
  list(): Promise<SaveMeta[]>;
  save(id: string, text: string): Promise<void>;
  load(id: string): Promise<string>;
  remove(id: string): Promise<void>;
}

/** Slot ids with a fixed meaning. */
export const AUTOSAVE_ID = 'autosave';
export const PERMANENT_ID = 'permanent';

function metaOf(id: string, text: string): SaveMeta | null {
  const header = headerOf(text);
  return header ? { ...header, id, bytes: text.length } : null;
}

/** Newest first. */
export function sortSaves(saves: SaveMeta[]): SaveMeta[] {
  return [...saves].sort((a, b) => (a.savedAt < b.savedAt ? 1 : a.savedAt > b.savedAt ? -1 : 0));
}

/** In-memory storage for tests. */
export function memoryStorage(): SaveStorage {
  const store = new Map<string, string>();
  return {
    list: () =>
      Promise.resolve(
        sortSaves(
          [...store.entries()].flatMap(([id, text]) => {
            const m = metaOf(id, text);
            return m ? [m] : [];
          }),
        ),
      ),
    save: (id, text) => {
      store.set(id, text);
      return Promise.resolve();
    },
    load: (id) => {
      const text = store.get(id);
      return text === undefined
        ? Promise.reject(new Error('No such save.'))
        : Promise.resolve(text);
    },
    remove: (id) => {
      store.delete(id);
      return Promise.resolve();
    },
  };
}

const DB = 'nationbox';
const STORE = 'saves';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Could not open the save database.'));
  });
}

function request<T>(
  mode: IDBTransactionMode,
  run: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const req = run(tx.objectStore(STORE));
        tx.oncomplete = () => {
          db.close();
          resolve(req.result);
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error('Save storage failed.'));
        };
      }),
  );
}

/** Browser storage: one IndexedDB record per save, holding the text of the save file. */
export function indexedDbStorage(): SaveStorage {
  return {
    async list() {
      const keys = (await request('readonly', (s) => s.getAllKeys())) as string[];
      const texts = (await request('readonly', (s) => s.getAll())) as string[];
      return sortSaves(
        keys.flatMap((id, i) => {
          const m = metaOf(id, texts[i] ?? '');
          return m ? [m] : [];
        }),
      );
    },
    async save(id, text) {
      await request('readwrite', (s) => s.put(text, id));
    },
    async load(id) {
      const text = (await request('readonly', (s) => s.get(id))) as string | undefined;
      if (text === undefined) throw new Error('No such save.');
      return text;
    },
    async remove(id) {
      await request('readwrite', (s) => s.delete(id));
    },
  };
}
