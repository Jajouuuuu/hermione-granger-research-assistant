import { settings } from "../settings-store.js";
import { findDoi } from "../pdf/layout.js";
import { similarity } from "./util.js";

const CROSSREF = "https://api.crossref.org/works";

export function cleanDoi(doi) {
  const text = (doi || "").trim().replace(/^(https?:\/\/(dx\.)?doi\.org\/|doi:\s*)/i, "");
  return findDoi(text);
}

function mailto() {
  return settings.contactEmail ? `mailto=${encodeURIComponent(settings.contactEmail)}` : "";
}

const TYPES = {
  "journal-article": "article",
  "proceedings-article": "conference",
  "book-chapter": "chapter",
  book: "book",
  monograph: "book",
  dissertation: "thesis",
  "posted-content": "preprint",
};

export function fromCrossref(work) {
  const date = work.issued?.["date-parts"]?.[0] || work.published?.["date-parts"]?.[0] || [];
  return {
    title: (work.title || [""])[0] || "",
    authors: (work.author || []).map((a) => [a.family, a.given].filter(Boolean).join(", ") || a.name || "").filter(Boolean),
    year: Number(date[0]) || 0,
    journal: (work["container-title"] || [""])[0] || "",
    volume: work.volume || "",
    issue: work.issue || "",
    pages: work.page || "",
    publisher: work.publisher || "",
    doi: work.DOI || "",
    type: TYPES[work.type] || "other",
    url: work.URL || "",
    abstract: (work.abstract || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
    keywords: work.subject || [],
  };
}

export async function crossrefWork(doi) {
  const clean = cleanDoi(doi);
  if (!clean) return null;
  try {
    const response = await fetch(`${CROSSREF}/${encodeURIComponent(clean)}?${mailto()}`);
    if (!response.ok) return null;
    return fromCrossref((await response.json()).message);
  } catch {
    return null;
  }
}

export async function crossrefSearch(query, title = "", minSimilarity = 0.82) {
  const params = new URLSearchParams({ "query.bibliographic": query.slice(0, 400), rows: "3" });
  if (settings.contactEmail) params.set("mailto", settings.contactEmail);
  try {
    const response = await fetch(`${CROSSREF}?${params}`);
    if (!response.ok) return null;
    for (const item of (await response.json()).message?.items || []) {
      const found = (item.title || [""])[0];
      if (found && (!title || similarity(found, title) >= minSimilarity)) return fromCrossref(item);
    }
  } catch {}
  return null;
}
