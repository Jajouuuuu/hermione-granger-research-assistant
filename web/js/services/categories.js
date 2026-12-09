import { json, LLMError } from "../ai/llm.js";
import * as prompts from "../ai/prompts.js";
import { ensureMetadata, getLayout } from "./papers.js";
import { getPaper, getShared, listPapers, updatePaper, updateShared } from "./store.js";
import { slugify } from "./util.js";

const KEY = "categories";
const DEFAULTS = [
  "Segmentation",
  "Reconstruction virtuelle",
  "Symétrisation",
  "Paléoanthropologie",
  "Paléoanthropologie virtuelle",
  "Morphométrie géométrique",
  "Recalage et nuages de points",
  "Complétion de formes",
  "Rétrodéformation",
  "Intelligence artificielle",
];
const OTHER = "Autre";
let running = 0;
const waiting = [];

export class CategoryError extends Error {}

const seed = (current) => current ?? DEFAULTS.map((name) => ({ id: slugify(name), name }));

export async function allCategories() {
  const stored = await getShared(KEY);
  if (stored) return stored;
  return updateShared(KEY, seed);
}

function find(categories, id) {
  const found = categories.find((c) => c.id === id);
  if (!found) throw new CategoryError("Catégorie introuvable.");
  return found;
}

export async function createCategory(rawName) {
  const name = rawName.trim();
  if (!name) throw new CategoryError("Donne un nom à la catégorie.");
  const updated = await updateShared(KEY, (current) => {
    current = seed(current);
    if (current.some((c) => c.name.toLowerCase() === name.toLowerCase())) throw new CategoryError("Cette catégorie existe déjà.");
    const base = slugify(name);
    const ids = new Set(current.map((c) => c.id));
    let id = base;
    for (let n = 2; ids.has(id); n += 1) id = `${base}-${n}`;
    return [...current, { id, name }];
  });
  return updated[updated.length - 1];
}

export async function renameCategory(id, rawName) {
  const name = rawName.trim();
  if (!name) throw new CategoryError("Donne un nom à la catégorie.");
  const updated = await updateShared(KEY, (current) => {
    current = seed(current);
    find(current, id).name = name;
    return current;
  });
  return find(updated, id);
}

export async function deleteCategory(id) {
  await updateShared(KEY, (current) => seed(current).filter((c) => c.id !== id));
  for (const paper of await listPapers()) if (paper.category === id) await updatePaper(paper.id, { category: null });
}

export async function assignCategory(paperId, categoryId) {
  if (categoryId) find(await allCategories(), categoryId);
  return updatePaper(paperId, { category: categoryId || null, category_auto: false });
}

export async function classify(paperId, force = false) {
  let paper = await getPaper(paperId);
  if (paper.category && !force) return paper;
  try {
    paper = await ensureMetadata(paperId);
  } catch (error) {
    if (!(error instanceof LLMError)) throw error;
  }
  const categories = await allCategories();
  const info = paper.metadata || {};
  const layout = await getLayout(paperId);
  const excerpt = layout.paragraphs
    .filter((p) => p.kind === "body")
    .map((p) => p.text)
    .join(" ")
    .slice(0, 2500);
  const result = await json(
    prompts.CLASSIFY_PROMPT({
      categories: categories.map((c) => `- ${c.name}`).join("\n"),
      other: OTHER,
      title: paper.title,
      journal: info.journal || "",
      abstract: info.abstract || info.summary || "",
      excerpt,
    }),
    prompts.CLASSIFY_SCHEMA,
    { fast: true, temperature: 0 },
  );
  const wanted = result.category.trim().toLowerCase();
  const match = categories.find((c) => c.name.toLowerCase() === wanted) || categories.find((c) => slugify(c.name) === slugify(result.category));
  return updatePaper(paperId, { category: match ? match.id : null, category_auto: true });
}

export async function classifyQuietly(paperId) {
  if (running >= 2) await new Promise((resolve) => waiting.push(resolve));
  running += 1;
  try {
    return await classify(paperId);
  } catch (error) {
    console.warn(`Classement automatique impossible pour ${paperId} :`, error.message);
    return null;
  } finally {
    running -= 1;
    waiting.shift()?.();
  }
}

export async function classifyUnsorted() {
  const known = new Set((await allCategories()).map((c) => c.id));
  const updated = [];
  for (const paper of await listPapers()) {
    if (known.has(paper.category)) continue;
    updated.push(await classify(paper.id, true));
  }
  return updated;
}
