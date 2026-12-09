import { getDoc, putDoc, updateDoc, updatePaper } from "./store.js";
import { nowIso, uid } from "./util.js";

export const getNotes = (paperId) => getDoc(paperId, "notes", { text: "", updated_at: null });

export async function saveNotes(paperId, text) {
  const data = { text, updated_at: nowIso() };
  await putDoc(paperId, "notes", data);
  await updatePaper(paperId, (p) => ({ ...p, has_notes: Boolean(text.trim()) || Boolean(p.annotation_count) }));
  return data;
}

export const annotations = (paperId) => getDoc(paperId, "annotations", []);

async function touch(paperId, list) {
  await updatePaper(paperId, (p) => ({ ...p, annotation_count: list.length }));
  return list;
}

export async function addAnnotation(paperId, annotation) {
  const item = { id: uid(10), created_at: nowIso(), ...annotation };
  const list = await updateDoc(paperId, "annotations", (current) => [...current, item], []);
  await touch(paperId, list);
  return item;
}

export async function updateAnnotation(paperId, id, changes) {
  const list = await updateDoc(paperId, "annotations", (current) => current.map((a) => (a.id === id ? { ...a, ...changes, updated_at: nowIso() } : a)), []);
  return list.find((a) => a.id === id);
}

export async function removeAnnotation(paperId, id) {
  const list = await updateDoc(paperId, "annotations", (current) => current.filter((a) => a.id !== id), []);
  await touch(paperId, list);
}
