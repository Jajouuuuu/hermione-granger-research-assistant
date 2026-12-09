import { json } from "../ai/llm.js";
import * as prompts from "../ai/prompts.js";
import { languageName, settings } from "../settings-store.js";
import { anytype, AnytypeError, anytypeConfigured, tagIds } from "./anytype.js";
import { documentContext, ensureMetadata } from "./papers.js";
import { getDoc, getPaper, putDoc, updatePaper } from "./store.js";
import { fold, nowIso } from "./util.js";

export async function getSynthesis(paperId, refresh = false) {
  const cached = await getDoc(paperId, "synthesis");
  if (cached && !refresh) return cached;
  const result = await json(prompts.SYNTHESIS_PROMPT(prompts.thesisLine(settings.thesisTopic), languageName()), prompts.SYNTHESIS_SCHEMA, {
    doc: await documentContext(paperId),
    temperature: 0.3,
  });
  const tags = [...new Set(result.tags.map(fold).map((t) => (t.startsWith("pal") ? "paleo" : t)))].filter((t) => t === "info" || t === "paleo");
  const data = { ...result, tags: tags.length ? tags : ["paleo"], lang: settings.targetLang };
  await putDoc(paperId, "synthesis", data);
  return data;
}

const bullets = (items) => items.filter((i) => i.trim()).map((i) => `- ${i}`).join("\n");

export function renderMarkdown(paper, synthesis, vocabulary = [], notes = "") {
  const info = paper.metadata || {};
  const authors = (info.authors || []).join(", ");
  const doi = paper.doi || info.doi || "";
  const reference = [
    authors ? `${authors} (${info.year || "s. d."}).` : "",
    `${paper.title}.`,
    info.journal ? `*${info.journal}*.` : "",
    doi ? `https://doi.org/${doi}` : "",
  ]
    .filter(Boolean)
    .join(" ");
  const sections = [`> ${reference}`];
  if (synthesis.title_translated) sections.push(`**Titre traduit** : ${synthesis.title_translated}`);
  sections.push(`## En bref\n${synthesis.tldr}`);
  sections.push(`## Question de recherche\n${synthesis.research_question}`);
  if (synthesis.material) sections.push(`## Matériel\n${synthesis.material}`);
  if (synthesis.methods?.length) sections.push(`## Méthodes\n${bullets(synthesis.methods)}`);
  if (synthesis.results?.length) sections.push(`## Résultats principaux\n${bullets(synthesis.results)}`);
  if (synthesis.limits?.length) sections.push(`## Limites\n${bullets(synthesis.limits)}`);
  if (synthesis.thesis_relevance) sections.push(`## Intérêt pour ma thèse\n${synthesis.thesis_relevance}`);
  if (synthesis.key_concepts?.length) sections.push(`## Notions clés\n${synthesis.key_concepts.map((c) => `- **${c.term}** : ${c.definition}`).join("\n")}`);
  if (vocabulary.length) {
    const lines = [...vocabulary]
      .sort((a, b) => a.headword.localeCompare(b.headword))
      .map((e) => `- **${e.headword}**${e.translation ? ` (${e.translation})` : ""} : ${e.definition}`);
    sections.push(`## Vocabulaire\n${lines.join("\n")}`);
  }
  if (notes.trim()) sections.push(`## Mes notes\n${notes.trim()}`);
  if (synthesis.to_read?.length) sections.push(`## À lire ensuite\n${bullets(synthesis.to_read)}`);
  if (paper.quiz_passed) {
    const date = new Date(paper.quiz_passed.at).toLocaleDateString("fr-FR");
    sections.push(`---\nTest de compréhension validé le ${date} avec ${paper.quiz_passed.score}/${paper.quiz_passed.total}.`);
  }
  return sections.join("\n\n");
}

export async function synthesisMarkdown(paperId) {
  const paper = await getPaper(paperId);
  const [synthesis, vocabulary, notes] = await Promise.all([getSynthesis(paperId), getDoc(paperId, "vocabulary", []), getDoc(paperId, "notes", { text: "" })]);
  return { paper, synthesis, markdown: renderMarkdown(paper, synthesis, vocabulary, notes.text || "") };
}

async function extraProperties(properties, paper) {
  const info = paper.metadata || {};
  const formats = new Map(properties.map((p) => [p.key, p.format]));
  const wanted = {
    [settings.anytypePropAuthors || ""]: (info.authors || []).join(", "),
    [settings.anytypePropYear || ""]: info.year || "",
    [settings.anytypePropJournal || ""]: info.journal || "",
    [settings.anytypePropDoi || ""]: paper.doi || info.doi || "",
  };
  const values = [];
  for (const [key, value] of Object.entries(wanted)) {
    if (!key || !value) continue;
    const format = formats.get(key);
    const text = String(value);
    if (format === "text") values.push({ key, text });
    else if (format === "number" && /^\d+$/.test(text)) values.push({ key, number: Number(text) });
    else if (format === "url") values.push({ key, url: text.startsWith("http") ? text : `https://doi.org/${text}` });
    else if (format === "date" && /^\d+$/.test(text)) values.push({ key, date: `${text}-01-01T00:00:00Z` });
  }
  return values;
}

export async function exportToAnytype(paperId, force = false) {
  if (!anytypeConfigured()) throw new AnytypeError("Anytype n'est pas connecté : configure-le dans les Réglages.");
  let paper = await getPaper(paperId);
  if (paper.anytype && !force) return paper.anytype;
  paper = await ensureMetadata(paperId).catch(() => paper);
  const { synthesis, markdown } = await synthesisMarkdown(paperId);
  const space = settings.anytypeSpaceId;
  const tags = await tagIds(space, synthesis.tags);
  const created = await anytype.createObject(space, {
    name: paper.title || paper.filename,
    icon: { format: "emoji", emoji: "📄" },
    type_key: settings.anytypeTypeKey,
    body: markdown,
    properties: [{ key: tags.key, multi_select: tags.ids }, ...(await extraProperties(tags.properties, paper))],
  });
  if (settings.anytypeListId) await anytype.addToList(space, settings.anytypeListId, [created.id]);
  const record = { object_id: created.id, tags: synthesis.tags, created_at: nowIso() };
  await updatePaper(paperId, { anytype: record });
  return record;
}
