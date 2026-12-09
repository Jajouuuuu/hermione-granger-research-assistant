import { db } from "../data/db.js";
import { emit } from "../state.js";

const locks = new Map();

function serialize(key, task) {
  const previous = locks.get(key) || Promise.resolve();
  const next = previous.then(task, task);
  locks.set(
    key,
    next.catch(() => {}),
  );
  return next;
}

export class NotFound extends Error {}

export async function listPapers() {
  const rows = await db.records.list("paper");
  return rows.map((r) => r.data).sort((a, b) => (b.added_at || "").localeCompare(a.added_at || ""));
}

export async function getPaper(id) {
  const paper = await db.records.get(id);
  if (!paper) throw new NotFound("Article introuvable.");
  return paper;
}

export async function putPaper(paper) {
  await db.records.put(paper.id, "paper", paper);
  emit("paper-saved", paper);
  return paper;
}

export function updatePaper(id, changes) {
  return serialize(id, async () => {
    const paper = await getPaper(id);
    const updated = typeof changes === "function" ? changes(paper) : { ...paper, ...changes };
    return putPaper(updated);
  });
}

export async function getDoc(paperId, name, fallback = null) {
  const data = await db.records.get(`${paperId}/${name}`);
  return data ?? fallback;
}

export async function putDoc(paperId, name, data) {
  await db.records.put(`${paperId}/${name}`, "doc", data, paperId);
  return data;
}

export function updateDoc(paperId, name, fn, fallback = null) {
  const key = `${paperId}/${name}`;
  return serialize(key, async () => putDoc(paperId, name, await fn((await getDoc(paperId, name)) ?? structuredClone(fallback))));
}

export async function removeDoc(paperId, name) {
  await db.records.remove(`${paperId}/${name}`);
}

export async function getShared(id, fallback = null) {
  return (await db.records.get(id)) ?? fallback;
}

export function updateShared(id, fn, fallback = null) {
  return serialize(id, async () => {
    const data = await fn((await db.records.get(id)) ?? structuredClone(fallback));
    await db.records.put(id, id, data);
    return data;
  });
}

export const files = {
  put: (path, blob) => db.files.put(path, blob),
  get: (path) => db.files.get(path),
  remove: (paths) => db.files.remove(paths),
};
