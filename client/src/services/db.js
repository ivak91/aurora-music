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

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      for (const store of STORES) {
        if (!db.objectStoreNames.contains(store)) {
          db.createObjectStore(store, { keyPath: 'id' });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore(storeName, mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const req = fn(store);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const dbService = {
  getAll: (store) => withStore(store, 'readonly', (s) => s.getAll()),
  get: (store, id) => withStore(store, 'readonly', (s) => s.get(id)),
  put: (store, item) => withStore(store, 'readwrite', (s) => s.put(item)),
  delete: (store, id) => withStore(store, 'readwrite', (s) => s.delete(id)),
  clear: (store) => withStore(store, 'readwrite', (s) => s.clear()),
};
