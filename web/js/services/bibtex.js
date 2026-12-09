import { fold } from "./util.js";

const TYPES = {
  article: ["article", "journal"],
  conference: ["inproceedings", "booktitle"],
  chapter: ["incollection", "booktitle"],
  book: ["book", null],
  thesis: ["phdthesis", "school"],
  preprint: ["misc", "howpublished"],
  other: ["misc", "howpublished"],
};

const STOPWORDS = new Set(["a", "an", "the", "of", "on", "in", "for", "and", "to", "with", "la", "le", "les", "de", "des", "du", "un", "une", "et", "der", "die", "das", "een", "het", "o", "os", "um", "uma"]);

function escape(text) {
  return String(text)
    .replace(/\\/g, "\\textbackslash{}")
    .replace(/([&%$#_{}])/g, "\\$1")
    .replace(/~/g, "\\textasciitilde{}")
    .replace(/\^/g, "\\textasciicircum{}")
    .replace(/\s+/g, " ")
    .trim();
}

function surname(author) {
  const text = (author || "").trim();
  if (!text) return "";
  return text.includes(",") ? text.split(",")[0] : text.split(/\s+/).pop();
}

export function citeKey(paper) {
  const info = paper.metadata || {};
  if (info.citekey) return info.citekey;
  const name = fold(surname(info.authors?.[0])).replace(/[^a-z]/g, "") || "anon";
  const year = info.year || "nd";
  const word = fold(paper.title || info.title || "")
    .split(/[^a-z0-9]+/)
    .find((w) => w.length > 2 && !STOPWORDS.has(w)) || "";
  return `${name}${year}${word}`;
}

export function toBibtex(paper, key = citeKey(paper), categoryName = "") {
  const info = paper.metadata || {};
  const [type, venueField] = TYPES[info.type] || TYPES.article;
  const keywords = [...(info.keywords || []), categoryName].filter(Boolean);
  const fields = [
    ["title", paper.title || info.title],
    ["author", (info.authors || []).join(" and ")],
    ["year", info.year || ""],
    [venueField, info.journal],
    ["volume", info.volume],
    ["number", info.issue],
    ["pages", (info.pages || "").replace(/\s*[-–—]+\s*/g, "--")],
    ["publisher", info.publisher],
    ["doi", paper.doi || info.doi],
    ["url", info.url],
    ["keywords", keywords.join(", ")],
    ["abstract", info.abstract],
  ].filter(([name, value]) => name && value);
  const body = fields.map(([name, value]) => `  ${name} = {${name === "url" || name === "doi" ? String(value).trim() : escape(value)}}`).join(",\n");
  return `@${type}{${key},\n${body}\n}`;
}

export function bibliography(papers, categoryName = () => "") {
  const used = new Map();
  return papers
    .map((paper) => {
      const base = citeKey(paper);
      const count = used.get(base) || 0;
      used.set(base, count + 1);
      const key = count ? `${base}${String.fromCharCode(97 + count)}` : base;
      return toBibtex(paper, key, categoryName(paper));
    })
    .join("\n\n");
}
