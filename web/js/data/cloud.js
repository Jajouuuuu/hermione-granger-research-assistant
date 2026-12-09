import { localFiles } from "./local.js";

const BUCKET = "papers";
const PAGE = 1000;

export function cloudRecords(client, userId) {
  const table = () => client.from("records");
  const check = ({ data, error }) => {
    if (error) throw new Error(`Supabase : ${error.message}`);
    return data;
  };
  return {
    async list(kind) {
      const rows = [];
      for (let from = 0; ; from += PAGE) {
        const page = check(
          await table().select("id, paper_id, data, updated_at").eq("kind", kind).order("id").range(from, from + PAGE - 1),
        );
        rows.push(...page);
        if (page.length < PAGE) return rows;
      }
    },
    async get(id) {
      const row = check(await table().select("data").eq("id", id).maybeSingle());
      return row ? row.data : null;
    },
    async put(id, kind, data, paperId = null) {
      check(
        await table().upsert(
          { user_id: userId, id, kind, paper_id: paperId, data, updated_at: new Date().toISOString() },
          { onConflict: "user_id,id" },
        ),
      );
      return data;
    },
    async remove(id) {
      check(await table().delete().eq("id", id));
    },
    async removePaper(paperId) {
      check(await table().delete().eq("paper_id", paperId));
      check(await table().delete().eq("id", paperId));
    },
  };
}

export function cloudFiles(client, userId) {
  const cache = localFiles(`cache:${userId}`);
  const bucket = () => client.storage.from(BUCKET);
  const full = (path) => `${userId}/${path}`;
  return {
    async put(path, blob) {
      const { error } = await bucket().upload(full(path), blob, { upsert: true, contentType: blob.type || "application/octet-stream" });
      if (error) throw new Error(`Stockage Supabase : ${error.message}`);
      await cache.put(path, blob).catch(() => {});
    },
    async get(path) {
      const cached = await cache.get(path).catch(() => null);
      if (cached) return cached;
      const { data, error } = await bucket().download(full(path));
      if (error) {
        if (/not found/i.test(error.message || "")) return null;
        throw new Error(`Stockage Supabase : ${error.message}`);
      }
      await cache.put(path, data).catch(() => {});
      return data;
    },
    async remove(paths) {
      if (!paths.length) return;
      await cache.remove(paths).catch(() => {});
      const { error } = await bucket().remove(paths.map(full));
      if (error) throw new Error(`Stockage Supabase : ${error.message}`);
    },
  };
}
