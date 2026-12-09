import { markdown } from "../ui.js";
import { settings } from "../settings-store.js";
import { md5 } from "./md5.js";
import { getPdf } from "./papers.js";
import { getDoc, getPaper, updatePaper } from "./store.js";
import { nowIso } from "./util.js";

const API = "https://api.zotero.org";

export class ZoteroError extends Error {}

const TYPES_IN = {
  journalArticle: "article",
  conferencePaper: "conference",
  bookSection: "chapter",
  book: "book",
  thesis: "thesis",
  preprint: "preprint",
};
const TYPES_OUT = { article: "journalArticle", conference: "conferencePaper", chapter: "bookSection", book: "book", thesis: "thesis", preprint: "preprint", other: "document" };
const VENUE_FIELDS = ["publicationTitle", "proceedingsTitle", "bookTitle", "university", "repository", "websiteTitle"];
const templates = new Map();

export function zoteroConfigured() {
  return Boolean(settings.zoteroKey && settings.zoteroUserId);
}

async function call(method, path, { body, headers = {}, raw = false, key = settings.zoteroKey } = {}) {
  let response;
  try {
    response = await fetch(path.startsWith("http") ? path : `${API}${path}`, {
      method,
      headers: { "Zotero-API-Key": key, "Zotero-API-Version": "3", ...(body && typeof body !== "string" && !(body instanceof Blob) ? { "Content-Type": "application/json" } : {}), ...headers },
      body: body === undefined ? undefined : typeof body === "string" || body instanceof Blob ? body : JSON.stringify(body),
    });
  } catch {
    throw new ZoteroError("Zotero est injoignable (connexion ou bloqueur de publicités).");
  }
  if (response.status === 403) throw new ZoteroError("Clé Zotero refusée ou sans droit d'écriture : vérifie-la dans les Réglages.");
  if (response.status === 429) throw new ZoteroError("Zotero limite les requêtes : réessaie dans une minute.");
  if (!response.ok && response.status !== 304) {
    const text = await response.text().catch(() => "");
    throw new ZoteroError(`Zotero a refusé la requête (${response.status}) : ${text.slice(0, 200)}`);
  }
  if (raw) return response;
  const text = await response.text();
  return { data: text ? JSON.parse(text) : null, response };
}

const userPath = () => `/users/${settings.zoteroUserId}`;

export async function verifyKey(key) {
  const { data } = await call("GET", "/keys/current", { key });
  if (!data?.userID) throw new ZoteroError("Clé Zotero invalide.");
  return { userId: String(data.userID), username: data.username || "", canWrite: Boolean(data.access?.user?.write) };
}

export async function collections() {
  const all = [];
  for (let start = 0; ; start += 100) {
    const { data, response } = await call("GET", `${userPath()}/collections?limit=100&start=${start}`);
    all.push(...data.map((c) => ({ key: c.key, name: c.data.name, parent: c.data.parentCollection || null })));
    if (all.length >= Number(response.headers.get("Total-Results") || 0) || !data.length) break;
  }
  return all.sort((a, b) => a.name.localeCompare(b.name));
}

export async function searchItems({ q = "", collection = "", start = 0, limit = 50 } = {}) {
  const params = new URLSearchParams({ limit: String(limit), start: String(start), sort: "dateAdded", direction: "desc", itemType: "-attachment" });
  if (q) params.set("q", q);
  const base = collection ? `${userPath()}/collections/${collection}/items/top` : `${userPath()}/items/top`;
  const { data, response } = await call("GET", `${base}?${params}`);
  const items = data
    .filter((item) => item.data.itemType !== "note" && item.data.itemType !== "annotation")
    .map((item) => ({
      key: item.key,
      version: item.version,
      data: item.data,
      hasPdf: Boolean(item.links?.attachment?.attachmentType === "application/pdf"),
      meta: fromZotero(item.data),
    }));
  return { items, total: Number(response.headers.get("Total-Results") || items.length) };
}

export function fromZotero(data) {
  const authors = (data.creators || [])
    .filter((c) => !c.creatorType || c.creatorType === "author")
    .map((c) => (c.lastName ? [c.lastName, c.firstName].filter(Boolean).join(", ") : c.name || ""))
    .filter(Boolean);
  const venue = VENUE_FIELDS.map((f) => data[f]).find(Boolean) || "";
  const doi = data.DOI || (data.extra || "").match(/DOI:\s*(\S+)/i)?.[1] || "";
  return {
    title: data.title || "",
    authors,
    year: Number((data.date || "").match(/\d{4}/)?.[0]) || 0,
    journal: venue,
    volume: data.volume || "",
    issue: data.issue || "",
    pages: data.pages || "",
    publisher: data.publisher || "",
    doi,
    type: TYPES_IN[data.itemType] || "other",
    url: data.url || "",
    keywords: (data.tags || []).map((t) => t.tag).filter((t) => t && t !== "Hermione"),
    abstract: data.abstractNote || "",
  };
}

export async function downloadPdf(itemKey) {
  const { data } = await call("GET", `${userPath()}/items/${itemKey}/children`);
  const attachment = data.find((c) => c.data.itemType === "attachment" && c.data.contentType === "application/pdf" && /imported/.test(c.data.linkMode || ""));
  if (!attachment) return null;
  try {
    const response = await call("GET", `${userPath()}/items/${attachment.key}/file`, { raw: true });
    const blob = await response.blob();
    return new File([blob], attachment.data.filename || `${itemKey}.pdf`, { type: "application/pdf" });
  } catch {
    return null;
  }
}

async function template(itemType) {
  if (!templates.has(itemType)) templates.set(itemType, call("GET", `/items/new?itemType=${itemType}`).then((r) => r.data));
  return structuredClone(await templates.get(itemType));
}

async function toZotero(paper, categoryName) {
  const info = paper.metadata || {};
  const itemType = TYPES_OUT[info.type] || "journalArticle";
  const item = await template(itemType);
  const set = (field, value) => {
    if (value && field in item) {
      item[field] = String(value);
      return true;
    }
    return false;
  };
  set("title", paper.title || info.title);
  item.creators = (info.authors || []).map((name) => {
    const [last, first] = name.includes(",") ? name.split(",").map((s) => s.trim()) : [name.split(" ").pop(), name.split(" ").slice(0, -1).join(" ")];
    return { creatorType: "author", lastName: last, firstName: first || "" };
  });
  set("date", info.year ? String(info.year) : "");
  VENUE_FIELDS.some((f) => set(f, info.journal));
  set("volume", info.volume);
  set("issue", info.issue);
  set("pages", info.pages);
  set("publisher", info.publisher);
  set("url", info.url || (paper.doi ? `https://doi.org/${paper.doi}` : ""));
  set("abstractNote", info.abstract);
  const doi = paper.doi || info.doi;
  if (doi && !set("DOI", doi)) item.extra = `DOI: ${doi}`;
  item.tags = [...new Set([...(info.keywords || []), categoryName, "Hermione"].filter(Boolean))].map((tag) => ({ tag }));
  if (settings.zoteroCollection) item.collections = [settings.zoteroCollection];
  return item;
}

function written(result) {
  const ok = result.data?.successful?.["0"] || result.data?.success?.["0"];
  if (!ok) {
    const failed = result.data?.failed?.["0"];
    throw new ZoteroError(`Zotero a refusé l'élément : ${failed?.message || "erreur inconnue"}`);
  }
  return typeof ok === "string" ? { key: ok } : { key: ok.key, version: ok.version };
}

async function notesHtml(paperId) {
  const [notes, annotations] = await Promise.all([getDoc(paperId, "notes", { text: "" }), getDoc(paperId, "annotations", [])]);
  const parts = [];
  if (notes.text?.trim()) parts.push(`<h1>Notes de lecture (Hermione)</h1>${markdown(notes.text)}`);
  const highlights = annotations.filter((a) => a.type === "highlight" && (a.text || a.note));
  const texts = annotations.filter((a) => a.type === "text" && a.text);
  if (highlights.length || texts.length) {
    parts.push("<h2>Annotations</h2><ul>");
    for (const a of highlights) parts.push(`<li><p>« ${escapeHtml(a.text || "")} » (p. ${a.page})</p>${a.note ? `<p>${escapeHtml(a.note)}</p>` : ""}</li>`);
    for (const a of texts) parts.push(`<li><p>${escapeHtml(a.text)} (p. ${a.page})</p></li>`);
    parts.push("</ul>");
  }
  return parts.join("");
}

function escapeHtml(text) {
  return text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}

async function uploadPdf(parentKey, file) {
  const created = written(
    await call("POST", `${userPath()}/items`, {
      body: [{ itemType: "attachment", parentItem: parentKey, linkMode: "imported_file", title: "PDF", contentType: "application/pdf", filename: file.name, tags: [], relations: {} }],
    }),
  );
  const hash = await md5(file);
  const form = new URLSearchParams({ md5: hash, filename: file.name, filesize: String(file.size), mtime: String(Date.now()) });
  const { data: auth } = await call("POST", `${userPath()}/items/${created.key}/file`, {
    body: form.toString(),
    headers: { "Content-Type": "application/x-www-form-urlencoded", "If-None-Match": "*" },
  });
  if (auth?.exists) return;
  let response;
  try {
    response = await fetch(auth.url, { method: "POST", headers: { "Content-Type": auth.contentType }, body: new Blob([auth.prefix, file, auth.suffix]) });
  } catch {
    throw new ZoteroError("le navigateur a bloqué l'envoi du fichier vers le stockage Zotero");
  }
  if (!response.ok) throw new ZoteroError(`stockage Zotero (${response.status})`);
  await call("POST", `${userPath()}/items/${created.key}/file`, {
    body: new URLSearchParams({ upload: auth.uploadKey }).toString(),
    headers: { "Content-Type": "application/x-www-form-urlencoded", "If-None-Match": "*" },
  });
}

export async function sendToZotero(paperId, { categoryName = "", withPdf = true, withNotes = true } = {}) {
  if (!zoteroConfigured()) throw new ZoteroError("Zotero n'est pas connecté : ajoute ta clé dans les Réglages.");
  const paper = await getPaper(paperId);
  const item = await toZotero(paper, categoryName);
  const warnings = [];
  let key = paper.zotero?.key;
  if (key) {
    const { data: current } = await call("GET", `${userPath()}/items/${key}`).catch(() => ({ data: null }));
    if (current) {
      await call("PATCH", `${userPath()}/items/${key}`, { body: item, headers: { "If-Unmodified-Since-Version": String(current.version) } });
    } else key = null;
  }
  const isNew = !key;
  if (!key) key = written(await call("POST", `${userPath()}/items`, { body: [item] })).key;

  if (withNotes) {
    const html = await notesHtml(paperId);
    if (html) {
      try {
        if (paper.zotero?.noteKey) {
          const { data: note } = await call("GET", `${userPath()}/items/${paper.zotero.noteKey}`);
          await call("PATCH", `${userPath()}/items/${paper.zotero.noteKey}`, { body: { note: html }, headers: { "If-Unmodified-Since-Version": String(note.version) } });
        } else {
          paper.zotero = { ...(paper.zotero || {}), noteKey: written(await call("POST", `${userPath()}/items`, { body: [{ itemType: "note", parentItem: key, note: html, tags: [], relations: {} }] })).key };
        }
      } catch (error) {
        warnings.push(`notes non envoyées (${error.message})`);
      }
    }
  }
  let pdfSent = Boolean(paper.zotero?.pdf);
  if (withPdf && paper.has_pdf !== false && (isNew || !pdfSent)) {
    try {
      const blob = await getPdf(paperId);
      if (blob) {
        await uploadPdf(key, new File([blob], paper.filename || `${paper.id}.pdf`, { type: "application/pdf" }));
        pdfSent = true;
      }
    } catch (error) {
      warnings.push(`PDF non envoyé : ${error.message}`);
    }
  }
  const record = { key, noteKey: paper.zotero?.noteKey || null, pdf: pdfSent, synced_at: nowIso() };
  await updatePaper(paperId, { zotero: record });
  return { record, warnings };
}

export function webLink(key) {
  return settings.zoteroUsername ? `https://www.zotero.org/${encodeURIComponent(settings.zoteroUsername)}/items/${key}` : `https://www.zotero.org/mylibrary/items/${key}`;
}

export function desktopLink(key) {
  return `zotero://select/library/items/${key}`;
}
