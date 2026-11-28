const DB_NAME = 'aurora_music_db';
const DB_VERSION = 1;
const STORES = [
  'favorites',
  'playlists',
  'history',
  'followedArtists',
  'savedAlbums',
  'searchHistory',
  'settings',
];

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        for (const store of STORES) {
          if (!db.objectStoreNames.contains(store)) {
            db.createObjectStore(store, { keyPath: 'id' });
          }
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        db.onclose = () => {
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        reject(req.error);
      };
      req.onblocked = () => {
        dbPromise = null;
        reject(new Error('IndexedDB blocked'));
      };
    } catch (err) {
      dbPromise = null;
      reject(err);
    }
  });

  return dbPromise;
}

async function withStore(storeName, mode, fn) {
  let db;
  try {
    db = await openDB();
  } catch {
    dbPromise = null;
    db = await openDB();
  }

  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const req = fn(store);
      let result;
      req.onsuccess = () => {
        result = req.result;
      };
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error || req.error);
      tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
    } catch (err) {
      dbPromise = null;
      reject(err);
    }
  });
}

export const dbService = {
  getAll: (store) => withStore(store, 'readonly', (s) => s.getAll()),
  get: (store, id) => withStore(store, 'readonly', (s) => s.get(id)),
  put: (store, item) => withStore(store, 'readwrite', (s) => s.put(item)),
  delete: (store, id) => withStore(store, 'readwrite', (s) => s.delete(id)),
  clear: (store) => withStore(store, 'readwrite', (s) => s.clear()),
};
