import { json, LLMError } from "../ai/llm.js";
import * as prompts from "../ai/prompts.js";
import { LANGUAGES } from "../settings-store.js";
import { getLayout } from "./papers.js";
import { getDoc, getPaper, updateDoc } from "./store.js";
import { pool } from "./util.js";

const BATCH_CHARS = 6000;
const BATCH_SIZE = 12;

export async function cachedTranslations(paperId, lang) {
  const all = await getDoc(paperId, "translations", {});
  return all[lang] || {};
}

function batches(paragraphs) {
  const out = [];
  let current = [];
  let size = 0;
  for (const paragraph of paragraphs) {
    if (current.length && (size + paragraph.text.length > BATCH_CHARS || current.length >= BATCH_SIZE)) {
      out.push(current);
      current = [];
      size = 0;
    }
    current.push(paragraph);
    size += paragraph.text.length;
  }
  if (current.length) out.push(current);
  return out;
}

async function translateBatch(title, batch, lang) {
  const name = LANGUAGES[lang].name;
  const listing = batch.map((p) => `[${p.id}]\n${p.text}`).join("\n\n");
  const result = await json(prompts.TRANSLATION_PROMPT(title, listing, name), prompts.TRANSLATION_SCHEMA, {
    system: prompts.TRANSLATION_SYSTEM(name),
    fast: true,
    temperature: 0.2,
  });
  const norm = (id) => String(id).replace(/[\[\]\s"'«»]/g, "").toLowerCase();
  const ids = new Map(batch.map((p) => [norm(p.id), p.id]));
  const items = result.items.filter((i) => i.text && i.text.trim());
  const out = {};
  for (const item of items) {
    const id = ids.get(norm(item.id));
    if (id) out[id] = item.text.trim();
  }
  if (!Object.keys(out).length && items.length === batch.length) batch.forEach((p, i) => (out[p.id] = items[i].text.trim()));
  if (!Object.keys(out).length) throw new LLMError("Le modèle de secours n'a pas renvoyé de traduction exploitable. Réessaie dans un instant.");
  return out;
}

export async function translate(paperId, ids, lang) {
  const layout = await getLayout(paperId);
  const byId = new Map(layout.paragraphs.map((p) => [p.id, p]));
  const cache = await cachedTranslations(paperId, lang);
  const missing = [...new Set(ids)].filter((id) => byId.has(id) && !cache[id]).map((id) => byId.get(id));
  let merged = cache;
  if (missing.length) {
    const title = (await getPaper(paperId)).title;
    const results = await pool(batches(missing), 3, (batch) => translateBatch(title, batch, lang));
    const fresh = Object.assign({}, ...results);
    const all = await updateDoc(paperId, "translations", (current) => ({ ...current, [lang]: { ...(current[lang] || {}), ...fresh } }), {});
    merged = all[lang];
  }
  return Object.fromEntries(ids.filter((id) => merged[id]).map((id) => [id, merged[id]]));
}
