import { api } from "./api.js";
import { emit } from "./state.js";

const RECENT_KEY = "recent-docs";
const RECENT_MAX = 5;

export const catalog = {
  docs: [],
  categories: [],
  loaded: false,
  error: null,
};

export async function loadCatalog() {
  try {
    const [docs, categories] = await Promise.all([api.documents(), api.categories()]);
    Object.assign(catalog, { docs, categories, loaded: true, error: null });
  } catch (error) {
    catalog.error = error;
  }
  emit("catalog-changed");
  return catalog;
}

export function categoryOf(doc) {
  return catalog.categories.find((c) => c.id === doc.category) || null;
}

export function categoryById(id) {
  return catalog.categories.find((c) => c.id === id) || null;
}

export function docsIn(categoryId) {
  if (categoryId === "unsorted") return catalog.docs.filter((d) => !categoryOf(d));
  return catalog.docs.filter((d) => d.category === categoryId);
}

export function patchDoc(meta) {
  const index = catalog.docs.findIndex((d) => d.id === meta.id);
  if (index >= 0) catalog.docs[index] = { ...catalog.docs[index], ...meta };
  else catalog.docs.unshift(meta);
  emit("catalog-changed");
}

export async function moveDoc(docId, categoryId) {
  const meta = await api.setCategory(docId, categoryId);
  patchDoc(meta);
  return meta;
}

function readRecents() {
  try {
    const ids = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(ids) ? ids : [];
  } catch {
    return [];
  }
}

export function rememberRecent(id) {
  const ids = [id, ...readRecents().filter((x) => x !== id)].slice(0, RECENT_MAX);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(ids));
  } catch {}
  emit("catalog-changed");
}

export function recentDocs() {
  return readRecents()
    .map((id) => catalog.docs.find((d) => d.id === id))
    .filter(Boolean);
}
