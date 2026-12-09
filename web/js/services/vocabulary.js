import { json } from "../ai/llm.js";
import * as prompts from "../ai/prompts.js";
import { openDocument } from "../pdf/pdfjs.js";
import { locateTerm } from "../pdf/terms.js";
import { languageName, settings } from "../settings-store.js";
import { getLayout, getPdf } from "./papers.js";
import { getDoc, getPaper, updateDoc } from "./store.js";
import { translate } from "./translation.js";
import { nowIso, uid } from "./util.js";

const MAX_SELECTION = 120;

export class VocabularyError extends Error {}

export const entries = (paperId) => getDoc(paperId, "vocabulary", []);

function findIn(haystack, needle) {
  if (!needle?.trim()) return "";
  const pattern = new RegExp(needle.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  return haystack.match(pattern)?.[0] || "";
}

function inside(box, container, margin = 0.01) {
  const cx = (box[0] + box[2]) / 2;
  const cy = (box[1] + box[3]) / 2;
  return container[0] - margin <= cx && cx <= container[2] + margin && container[1] - margin <= cy && cy <= container[3] + margin;
}

export async function add(paperId, text, paragraphId, side, openPdf = null) {
  const selection = text.replace(/-\n/g, "").replace(/\s+/g, " ").trim();
  if (!selection) throw new VocabularyError("Sélectionne un mot ou une expression.");
  if (selection.length > MAX_SELECTION) throw new VocabularyError("Sélection trop longue : choisis un mot ou une courte expression.");
  const layout = await getLayout(paperId);
  const paragraph = layout.paragraphs.find((p) => p.id === paragraphId);
  if (!paragraph) throw new VocabularyError("Paragraphe introuvable pour cette sélection.");

  const lang = settings.targetLang;
  const name = languageName(lang);
  const translation = (await translate(paperId, [paragraphId], lang).catch(() => ({})))[paragraphId] || "";
  const paper = await getPaper(paperId);
  const result = await json(
    prompts.VOCABULARY_PROMPT({
      title: paper.title,
      selection,
      side: side === "target" ? "la traduction" : "le texte original",
      original: paragraph.text,
      translation: translation || "(pas de traduction)",
      lang: name,
    }),
    prompts.VOCABULARY_SCHEMA,
    { system: prompts.VOCABULARY_SYSTEM(name), temperature: 0.2 },
  );

  const termSource = findIn(paragraph.text, result.term_source) || (side === "source" ? selection : result.term_source);
  const termTarget = findIn(translation, result.term_target) || (side === "target" ? selection : result.term_target);

  let pdf = openPdf;
  let opened = null;
  if (!pdf) {
    const blob = await getPdf(paperId);
    if (blob) pdf = opened = await openDocument(blob);
  }
  let marks = [];
  try {
    if (pdf) marks = await locateTerm(pdf, termSource);
  } finally {
    opened?.destroy();
  }
  for (const mark of marks) mark.primary = mark.page === paragraph.page && inside(mark.box, paragraph.box);

  const entry = {
    id: uid(10),
    ...result,
    term_source: termSource.trim(),
    term_target: termTarget.trim(),
    lang,
    domain: ["info", "paleo"].includes(result.domain) ? result.domain : "autre",
    selection,
    side,
    paragraph_id: paragraphId,
    page: paragraph.page,
    marks,
    created_at: nowIso(),
  };
  await updateDoc(paperId, "vocabulary", (current) => [...current, entry], []);
  return { entry, translation, lang };
}

export const remove = (paperId, entryId) => updateDoc(paperId, "vocabulary", (current) => current.filter((e) => e.id !== entryId), []);
