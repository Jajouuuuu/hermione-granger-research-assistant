const DB_NAME = "hermione";
const VERSION = 1;
let opening = null;

function open() {
  if (opening) return opening;
  opening = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("records")) {
        const store = db.createObjectStore("records", { keyPath: ["scope", "id"] });
        store.createIndex("kind", ["scope", "kind"]);
        store.createIndex("paper", ["scope", "paper_id"]);
      }
      if (!db.objectStoreNames.contains("files")) db.createObjectStore("files", { keyPath: ["scope", "path"] });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return opening;
}

function done(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function tx(storeName, mode, fn) {
  const db = await open();
  const transaction = db.transaction(storeName, mode);
  const finished = new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
  const result = await fn(transaction.objectStore(storeName), done);
  await finished;
  return result;
}
