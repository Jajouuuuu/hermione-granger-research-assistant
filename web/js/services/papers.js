import { json, LLMError } from "../ai/llm.js";
import * as prompts from "../ai/prompts.js";
import { extractLayout, layoutText, plainText } from "../pdf/layout.js";
import { languageName } from "../settings-store.js";
import { crossrefWork } from "./crossref.js";
import { files, getDoc, getPaper, listPapers, putDoc, putPaper, updatePaper } from "./store.js";
import { nowIso, sha256 } from "./util.js";

const MAX_SIZE = 50 * 1024 * 1024;
const metadataTasks = new Map();
const layoutCache = new Map();

export const pdfPath = (id) => `${id}/paper.pdf`;

export class ImportError extends Error {}

export async function importPdf(file) {
  if (!file.name.toLowerCase().endsWith(".pdf")) throw new ImportError("Seuls les fichiers PDF sont acceptés.");
  if (file.size > MAX_SIZE) throw new ImportError("PDF trop volumineux (50 Mo maximum).");
  const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  if (String.fromCharCode(...head) !== "%PDF-") throw new ImportError("Ce fichier n'est pas un PDF valide.");

  const hash = await sha256(file);
  const id = hash.slice(0, 16);
  try {
    return { ...(await getPaper(id)), created: false };
  } catch {}

  let layout;
  try {
    layout = await extractLayout(file);
  } catch (error) {
    throw new ImportError(`Impossible de lire ce PDF : ${error.message}`);
  }
  const pdf = new Blob([file], { type: "application/pdf" });
  await files.put(pdfPath(id), pdf);
  await putDoc(id, "layout", layout);
  layoutCache.set(id, layout);

  const stem = file.name.replace(/\.pdf$/i, "");
  const paper = {
    id,
    sha256: hash,
    filename: file.name,
    title: layout.pdf_title && layout.pdf_title.length > 15 ? layout.pdf_title : stem,
    added_at: nowIso(),
    size: file.size,
    pages: layout.pages.length,
    doi: layout.doi || "",
    metadata: null,
    category: null,
    has_pdf: true,
  };
  await putPaper(paper);
  return { ...paper, created: true };
}

export async function createPaperWithoutPdf(metadata, extra = {}) {
  const id = `n${crypto.randomUUID().replace(/-/g, "").slice(0, 15)}`;
  const paper = {
    id,
    filename: "",
    title: metadata.title || "Sans titre",
    added_at: nowIso(),
    size: 0,
    pages: 0,
    doi: metadata.doi || "",
    metadata: { ...emptyMetadata(), ...metadata },
    category: null,
    has_pdf: false,
    ...extra,
  };
  await putPaper(paper);
  return paper;
}

export async function attachPdf(id, file) {
  const paper = await getPaper(id);
  const layout = await extractLayout(file);
  await files.put(pdfPath(id), new Blob([file], { type: "application/pdf" }));
  await putDoc(id, "layout", layout);
  layoutCache.set(id, layout);
  return updatePaper(id, {
    has_pdf: true,
    filename: file.name,
    size: file.size,
    pages: layout.pages.length,
    doi: paper.doi || layout.doi || "",
  });
}

export async function getLayout(id) {
  if (layoutCache.has(id)) return layoutCache.get(id);
  let layout = await getDoc(id, "layout");
  if (!layout) {
    const pdf = await files.get(pdfPath(id));
    if (!pdf) return { pages: [], paragraphs: [], pdf_title: "", doi: "" };
    layout = await extractLayout(pdf);
    await putDoc(id, "layout", layout);
  }
  layoutCache.set(id, layout);
  return layout;
}

export async function getPdf(id) {
  const blob = await files.get(pdfPath(id));
  return blob ? new Blob([blob], { type: "application/pdf" }) : null;
}

export function emptyMetadata() {
  return {
    title: "",
    authors: [],
    year: 0,
    journal: "",
    volume: "",
    issue: "",
    pages: "",
    publisher: "",
    doi: "",
    type: "article",
    url: "",
    keywords: [],
    abstract: "",
    summary: "",
    citekey: "",
  };
}

const supplementTexts = new Map();

export async function documentContext(id, { supplements = false } = {}) {
  const [layout, pdf] = await Promise.all([getLayout(id), getPdf(id)]);
  const attachments = [];
  if (supplements) {
    const list = (await getDoc(id, "supplements", [])).filter((s) => s.kind === "file" && s.include !== false);
    for (const item of list) {
      const blob = await files.get(item.path).catch(() => null);
      if (!blob) continue;
      let text = "";
      if (/^text\/|csv|json|xml|markdown/.test(item.mime) || /\.(txt|csv|tsv|md|json)$/i.test(item.name)) {
        text = (await blob.text()).slice(0, 150_000);
      } else if (item.mime === "application/pdf") {
        if (!supplementTexts.has(item.path)) supplementTexts.set(item.path, plainText(blob, 150_000).catch(() => ""));
        text = await supplementTexts.get(item.path);
      }
      attachments.push({ name: item.name, mime: item.mime, blob: item.mime === "application/pdf" ? new Blob([blob], { type: "application/pdf" }) : null, text });
    }
  }
  return { id, pdf, text: () => layoutText(layout), attachments };
}

async function extractMetadata(id) {
  const paper = await getPaper(id);
  let result = emptyMetadata();
  let llmError = null;
  try {
    result = { ...result, ...(await json(prompts.METADATA_PROMPT(languageName()), prompts.METADATA_SCHEMA, { doc: await documentContext(id), fast: true, temperature: 0 })) };
  } catch (error) {
    llmError = error;
  }
  const doi = paper.doi || result.doi;
  const crossref = doi ? await crossrefWork(doi) : null;
  if (!crossref && llmError) throw llmError;
  const merged = { ...result };
  if (crossref) {
    for (const [key, value] of Object.entries(crossref)) {
      if (key === "keywords" && merged.keywords?.length) continue;
      if (key === "abstract" && merged.abstract) continue;
      if (value && (!Array.isArray(value) || value.length)) merged[key] = value;
    }
  }
  return updatePaper(id, (current) => ({
    ...current,
    metadata: { ...emptyMetadata(), ...(current.metadata || {}), ...merged },
    title: merged.title || current.title,
    doi: current.doi || merged.doi || "",
  }));
}

export async function ensureMetadata(id) {
  const paper = await getPaper(id);
  if (paper.metadata?.authors?.length || paper.metadata?.summary) return paper;
  if (!metadataTasks.has(id)) {
    const task = extractMetadata(id).finally(() => metadataTasks.delete(id));
    metadataTasks.set(id, task);
  }
  return metadataTasks.get(id);
}

export async function refreshMetadata(id) {
  await updatePaper(id, (p) => ({ ...p, metadata: null }));
  return ensureMetadata(id);
}

export async function deletePaper(id) {
  const supplements = await getDoc(id, "supplements", []);
  const paths = [pdfPath(id), ...supplements.filter((s) => s.path).map((s) => s.path)];
  await files.remove(paths).catch(() => {});
  const { db } = await import("../data/db.js");
  await db.records.removePaper(id);
  layoutCache.delete(id);
}

export { listPapers, getPaper, updatePaper, LLMError };
