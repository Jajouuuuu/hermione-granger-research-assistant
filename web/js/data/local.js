import { tx } from "./idb.js";

export function localRecords(scope) {
  return {
    async list(kind) {
      const rows = await tx("records", "readonly", (store, done) => done(store.index("kind").getAll([scope, kind])));
      return rows.map((r) => ({ id: r.id, paper_id: r.paper_id, data: r.data, updated_at: r.updated_at }));
    },
    async get(id) {
      const row = await tx("records", "readonly", (store, done) => done(store.get([scope, id])));
      return row ? row.data : null;
    },
    async put(id, kind, data, paperId = null) {
      const row = { scope, id, kind, paper_id: paperId, data, updated_at: new Date().toISOString() };
      await tx("records", "readwrite", (store, done) => done(store.put(row)));
      return data;
    },
    async remove(id) {
      await tx("records", "readwrite", (store, done) => done(store.delete([scope, id])));
    },
    async removePaper(paperId) {
      await tx("records", "readwrite", async (store, done) => {
        const keys = await done(store.index("paper").getAllKeys([scope, paperId]));
        await Promise.all(keys.map((key) => done(store.delete(key))));
        await done(store.delete([scope, paperId]));
      });
    },
  };
}

export function localFiles(scope) {
  return {
    async put(path, blob) {
      await tx("files", "readwrite", (store, done) => done(store.put({ scope, path, blob, type: blob.type, size: blob.size })));
    },
    async get(path) {
      const row = await tx("files", "readonly", (store, done) => done(store.get([scope, path])));
      return row?.blob ?? null;
    },
    async remove(paths) {
      await tx("files", "readwrite", (store, done) => Promise.all(paths.map((p) => done(store.delete([scope, p])))));
    },
  };
}
