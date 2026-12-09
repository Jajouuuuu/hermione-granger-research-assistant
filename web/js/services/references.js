import { json } from "../ai/llm.js";
import * as prompts from "../ai/prompts.js";
import { findDoi, referencesText } from "../pdf/layout.js";
import { settings } from "../settings-store.js";
import { cleanDoi, crossrefSearch } from "./crossref.js";
import { documentContext, getLayout } from "./papers.js";
import { getDoc, putDoc } from "./store.js";
import { nowIso, pool } from "./util.js";

const OPENALEX = "https://api.openalex.org/works";
const UNPAYWALL = "https://api.unpaywall.org/v2";

async function openalex(doi) {
  const params = new URLSearchParams();
  if (settings.contactEmail) params.set("mailto", settings.contactEmail);
  try {
    const response = await fetch(`${OPENALEX}/https://doi.org/${encodeURIComponent(doi)}?${params}`);
    return response.ok ? await response.json() : {};
  } catch {
    return {};
  }
}

async function unpaywall(doi) {
  if (!settings.contactEmail) return "";
  try {
    const response = await fetch(`${UNPAYWALL}/${encodeURIComponent(doi)}?email=${encodeURIComponent(settings.contactEmail)}`);
    if (!response.ok) return "";
    const location = (await response.json()).best_oa_location || {};
    return location.url_for_pdf || location.url || "";
  } catch {
    return "";
  }
}

async function resolve(ref, index) {
  let doi = cleanDoi(ref.doi) || findDoi(ref.url);
  if (!doi && ref.title) {
    const found = await crossrefSearch([ref.title, ref.authors, ref.year, ref.venue].filter(Boolean).join(" "), ref.title);
    doi = found?.doi || "";
  }
  const work = doi ? await openalex(doi) : {};
  const location = work.best_oa_location || {};
  const openAccess = work.open_access || {};
  let pdf = location.pdf_url || openAccess.oa_url || "";
  if (doi && !pdf) pdf = await unpaywall(doi);

  const links = [];
  if (doi) links.push({ kind: "doi", label: "Page de l'éditeur", url: `https://doi.org/${doi}` });
  if (pdf) links.push({ kind: "pdf", label: "Version libre", url: pdf });
  if (ref.url && !findDoi(ref.url)) links.push({ kind: "web", label: "Lien cité", url: ref.url });
  if (ref.title) links.push({ kind: "scholar", label: "Google Scholar", url: `https://scholar.google.com/scholar?q=${encodeURIComponent(ref.title)}` });
  return {
    n: index + 1,
    ...ref,
    doi,
    cited_by: Number.isFinite(work.cited_by_count) ? work.cited_by_count : null,
    open_access: Boolean(openAccess.is_oa || pdf),
    links,
  };
}

export async function getReferences(paperId, refresh = false) {
  const cached = await getDoc(paperId, "references");
  if (cached && !refresh) return cached;
  const text = referencesText(await getLayout(paperId));
  const result =
    text.length > 400
      ? await json(prompts.REFERENCES_PROMPT(text), prompts.REFERENCES_SCHEMA, { fast: true, temperature: 0 })
      : await json(prompts.REFERENCES_FROM_PDF, prompts.REFERENCES_SCHEMA, { doc: await documentContext(paperId), fast: true, temperature: 0 });
  const references = result.references.filter((r) => r.title || r.authors);
  const data = { generated_at: nowIso(), references: await pool(references, 6, resolve) };
  await putDoc(paperId, "references", data);
  return data;
}
