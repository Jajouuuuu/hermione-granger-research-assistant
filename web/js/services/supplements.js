import { getLayout } from "./papers.js";
import { files, getDoc, updateDoc } from "./store.js";
import { nowIso, uid } from "./util.js";

const MAX_SIZE = 50 * 1024 * 1024;

export const list = (paperId) => getDoc(paperId, "supplements", []);

function guessMime(file) {
  if (file.type) return file.type;
  const ext = file.name.split(".").pop().toLowerCase();
  return (
    { pdf: "application/pdf", csv: "text/csv", tsv: "text/tab-separated-values", txt: "text/plain", md: "text/markdown", json: "application/json", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", mp4: "video/mp4", zip: "application/zip" }[ext] ||
    "application/octet-stream"
  );
}

export async function addFiles(paperId, fileList) {
  const added = [];
  for (const file of fileList) {
    if (file.size > MAX_SIZE) throw new Error(`« ${file.name} » dépasse 50 Mo.`);
    const id = uid(10);
    const safe = file.name.replace(/[^\w.\-]+/g, "_").slice(-80);
    const path = `${paperId}/supp/${id}-${safe}`;
    const mime = guessMime(file);
    await files.put(path, new Blob([file], { type: mime }));
    added.push({ id, kind: "file", name: file.name, mime, size: file.size, path, include: true, added_at: nowIso() });
  }
  return updateDoc(paperId, "supplements", (current) => [...current, ...added], []);
}

export function addLink(paperId, url, name = "") {
  const clean = url.trim();
  if (!/^https?:\/\//i.test(clean)) throw new Error("Le lien doit commencer par http:// ou https://");
  return updateDoc(paperId, "supplements", (current) => [...current, { id: uid(10), kind: "link", name: name.trim() || clean, url: clean, added_at: nowIso() }], []);
}

export function update(paperId, id, changes) {
  return updateDoc(paperId, "supplements", (current) => current.map((s) => (s.id === id ? { ...s, ...changes } : s)), []);
}

export async function remove(paperId, id) {
  const current = await list(paperId);
  const item = current.find((s) => s.id === id);
  if (item?.path) await files.remove([item.path]).catch(() => {});
  return updateDoc(paperId, "supplements", (items) => items.filter((s) => s.id !== id), []);
}

export async function blob(item) {
  const data = await files.get(item.path);
  return data ? new Blob([data], { type: item.mime }) : null;
}

const SUPP_RE = /(supplementa(ry|l)|supporting information|electronic supplementary|additional file|appendix s\d|online resource|data availability|suppl\.)/i;
const URL_RE = /\bhttps?:\/\/[^\s<>"')\]]+|\b(?:doi\.org\/|doi:\s*)?10\.\d{4,9}\/[^\s"<>)\]]+/gi;

export async function suggestions(paperId) {
  const layout = await getLayout(paperId);
  const existing = new Set((await list(paperId)).map((s) => s.url).filter(Boolean));
  const found = new Map();
  for (const paragraph of layout.paragraphs) {
    if (!SUPP_RE.test(paragraph.text)) continue;
    for (const match of paragraph.text.matchAll(URL_RE)) {
      let url = match[0].replace(/[.,;]+$/, "");
      if (!/^https?:/i.test(url)) url = `https://doi.org/${url.replace(/^(doi\.org\/|doi:\s*)/i, "")}`;
      if (existing.has(url) || found.has(url)) continue;
      found.set(url, { url, page: paragraph.page, context: paragraph.text.slice(0, 220) });
    }
  }
  return [...found.values()].slice(0, 12);
}
