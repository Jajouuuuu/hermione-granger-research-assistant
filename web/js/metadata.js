import { api } from "./api.js";
import { catalog, categoryById, moveDoc, patchDoc } from "./catalog.js";
import { settings } from "./settings-store.js";
import { citeKey, toBibtex } from "./services/bibtex.js";
import { crossrefWork } from "./services/crossref.js";
import { downloadBlob } from "./services/util.js";
import { desktopLink, sendToZotero, webLink, zoteroConfigured } from "./services/zotero.js";
import { emit, on, state } from "./state.js";
import { el, formatDate, setBusy, toast } from "./ui.js";

const root = document.getElementById("tab-metadata");

export const TYPE_LABELS = {
  article: "Article de revue",
  conference: "Article de conférence",
  chapter: "Chapitre d'ouvrage",
  book: "Livre",
  thesis: "Thèse",
  preprint: "Prépublication",
  other: "Autre",
};

export const STATUS_LABELS = { to_read: "À lire", reading: "En cours", done: "Lu" };

const FIELDS = [
  ["title", "Titre", "textarea", 2],
  ["authors", "Auteurs (un par ligne, « Nom, Prénom »)", "textarea", 3],
  ["year", "Année", "number"],
  ["type", "Type", "select"],
  ["journal", "Revue, conférence ou ouvrage", "text"],
  ["volume", "Volume", "text"],
  ["issue", "Numéro", "text"],
  ["pages", "Pages", "text"],
  ["publisher", "Éditeur", "text"],
  ["doi", "DOI", "text"],
  ["url", "URL", "url"],
  ["keywords", "Mots-clés (séparés par des virgules)", "text"],
  ["citekey", "Clé de citation BibTeX", "text"],
  ["abstract", "Résumé de l'article", "textarea", 5],
];

let form = null;
let dirty = false;

function values(paper) {
  const info = paper.metadata || {};
  return {
    ...info,
    title: paper.title || info.title || "",
    authors: (info.authors || []).join("\n"),
    year: info.year || "",
    type: info.type || "article",
    doi: paper.doi || info.doi || "",
    keywords: (info.keywords || []).join(", "),
  };
}

function field([name, label, kind, rows], value) {
  let input;
  if (kind === "textarea") input = el("textarea", { class: "input", name, rows }, value ?? "");
  else if (kind === "select") {
    input = el(
      "select",
      { class: "input", name },
      Object.entries(TYPE_LABELS).map(([key, text]) => el("option", { value: key, selected: key === value }, text)),
    );
  } else input = el("input", { class: "input", name, type: kind, value: value ?? "", ...(kind === "number" ? { min: 0, max: 2100 } : {}) });
  return el("label", { class: `field field-${name}` }, el("span", {}, label), input);
}

function readForm() {
  const data = Object.fromEntries(new FormData(form));
  return {
    title: data.title.trim(),
    authors: data.authors
      .split("\n")
      .map((a) => a.trim())
      .filter(Boolean),
    year: Number(data.year) || 0,
    type: data.type,
    journal: data.journal.trim(),
    volume: data.volume.trim(),
    issue: data.issue.trim(),
    pages: data.pages.trim(),
    publisher: data.publisher.trim(),
    doi: data.doi.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, ""),
    url: data.url.trim(),
    keywords: data.keywords
      .split(/[,;]/)
      .map((k) => k.trim())
      .filter(Boolean),
    citekey: data.citekey.trim(),
    abstract: data.abstract.trim(),
  };
}

async function saveForm(button) {
  const data = readForm();
  setBusy(button, true, "Enregistrement…");
  try {
    const paper = await api.updatePaper(state.doc.id, (p) => ({
      ...p,
      title: data.title || p.title,
      doi: data.doi,
      metadata: { ...(p.metadata || {}), ...data },
    }));
    applyPaper(paper);
    dirty = false;
    toast("Métadonnées enregistrées");
  } catch (error) {
    toast(error.message, "error");
  } finally {
    setBusy(button, false);
  }
}

function applyPaper(paper) {
  state.doc = paper;
  patchDoc(paper);
  emit("doc-updated", paper);
}

function fill(data, overwrite) {
  for (const [key, value] of Object.entries(data)) {
    const input = form.elements[key];
    if (!input || value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length)) continue;
    const text = Array.isArray(value) ? value.join(key === "authors" ? "\n" : ", ") : String(value);
    if (overwrite || !input.value.trim()) input.value = text;
  }
  dirty = true;
  updateBibtex();
}

function bibtexText() {
  if (!form) return "";
  const draft = { ...state.doc, title: form.elements.title.value, doi: form.elements.doi.value, metadata: { ...(state.doc.metadata || {}), ...readForm() } };
  return toBibtex(draft, readForm().citekey || citeKey(draft), categoryById(state.doc.category)?.name || "");
}

let bibPre = null;
function updateBibtex() {
  if (bibPre) bibPre.textContent = bibtexText();
}

function zoteroSection() {
  const paper = state.doc;
  const box = el("section", { class: "meta-block" }, el("h3", { class: "section-title" }, "Zotero"));
  if (!zoteroConfigured()) {
    box.append(el("p", { class: "muted small" }, "Connecte ta bibliothèque Zotero dans les Réglages pour y envoyer cet article, son PDF et tes notes."), el("a", { class: "btn", href: "#/settings" }, "Ouvrir les Réglages"));
    return box;
  }
  const withPdf = el("input", { type: "checkbox", checked: !paper.zotero?.pdf });
  const withNotes = el("input", { type: "checkbox", checked: true });
  const send = el("button", { class: "btn primary", type: "button" }, paper.zotero ? "Mettre à jour dans Zotero" : "Envoyer vers Zotero");
  send.addEventListener("click", async () => {
    setBusy(send, true, "Envoi vers Zotero…");
    try {
      const { warnings } = await sendToZotero(paper.id, { categoryName: categoryById(paper.category)?.name || "", withPdf: withPdf.checked, withNotes: withNotes.checked });
      applyPaper(await api.paper(paper.id));
      toast(warnings.length ? `Envoyé, mais ${warnings.join(" ; ")}` : "Article envoyé dans Zotero", warnings.length ? "error" : "info");
      render();
    } catch (error) {
      toast(error.message, "error");
      setBusy(send, false);
    }
  });
  if (paper.zotero) {
    box.append(
      el("p", { class: "small" }, `Lié à ta bibliothèque Zotero, mis à jour le ${formatDate(paper.zotero.synced_at)}${paper.zotero.pdf ? ", PDF inclus" : ""}.`),
      el(
        "p",
        { class: "row small" },
        el("a", { class: "link", href: webLink(paper.zotero.key), target: "_blank", rel: "noopener" }, "Ouvrir sur zotero.org"),
        el("a", { class: "link", href: desktopLink(paper.zotero.key) }, "Ouvrir dans l'application Zotero"),
      ),
    );
  }
  box.append(
    el("label", { class: "check" }, withPdf, el("span", {}, paper.zotero?.pdf ? "Renvoyer le PDF" : "Joindre le PDF")),
    el("label", { class: "check" }, withNotes, el("span", {}, "Joindre mes notes et annotations (note Zotero)")),
    el("div", { class: "row" }, send),
  );
  return box;
}

export function render() {
  const paper = state.doc;
  if (!paper) return;
  const data = values(paper);
  form = el("form", { class: "meta-form", autocomplete: "off" }, FIELDS.map((f) => field(f, data[f[0]])));
  form.addEventListener("input", () => {
    dirty = true;
    updateBibtex();
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    saveForm(form.querySelector("[type=submit]"));
  });
  form.append(el("div", { class: "row meta-save" }, el("button", { class: "btn primary", type: "submit" }, "Enregistrer")));

  const category = el(
    "select",
    { class: "input" },
    el("option", { value: "" }, "À classer"),
    catalog.categories.map((c) => el("option", { value: c.id, selected: c.id === paper.category }, c.name)),
  );
  category.addEventListener("change", async () => {
    try {
      applyPaper(await moveDoc(paper.id, category.value || null));
    } catch (error) {
      toast(error.message, "error");
    }
  });
  const status = el(
    "select",
    { class: "input" },
    Object.entries(STATUS_LABELS).map(([key, label]) => el("option", { value: key, selected: key === (paper.read_status || "to_read") }, label)),
  );
  status.addEventListener("change", async () => applyPaper(await api.updatePaper(paper.id, { read_status: status.value })));

  const doiButton = el("button", { class: "btn", type: "button" }, "Compléter avec le DOI");
  doiButton.addEventListener("click", async () => {
    const doi = form.elements.doi.value.trim();
    if (!doi) return toast("Renseigne d'abord le DOI.", "error");
    setBusy(doiButton, true, "Recherche Crossref…");
    const found = await crossrefWork(doi);
    setBusy(doiButton, false);
    if (!found) return toast("Aucune notice Crossref pour ce DOI.", "error");
    fill(found, true);
    toast("Champs remplis depuis Crossref : vérifie puis enregistre.");
  });
  const aiButton = el("button", { class: "btn", type: "button", disabled: !state.status?.llm }, "Relire avec l'IA");
  aiButton.addEventListener("click", async () => {
    setBusy(aiButton, true, "Lecture de l'article…");
    try {
      const updated = await api.refreshMetadata(paper.id);
      applyPaper(updated);
      dirty = false;
      render();
      toast("Métadonnées mises à jour");
    } catch (error) {
      toast(error.message, "error");
      setBusy(aiButton, false);
    }
  });

  bibPre = el("pre", { class: "bibtex" });
  const copy = el("button", { class: "btn", type: "button" }, "Copier");
  copy.addEventListener("click", async () => {
    await navigator.clipboard.writeText(bibtexText());
    toast("BibTeX copié");
  });
  const download = el("button", { class: "btn", type: "button" }, "Télécharger .bib");
  download.addEventListener("click", () => downloadBlob(new Blob([bibtexText()], { type: "application/x-bibtex" }), `${readForm().citekey || citeKey(state.doc)}.bib`));

  root.replaceChildren(
    ...[
    el(
      "section",
      { class: "meta-block meta-quick" },
      el("label", { class: "field" }, el("span", {}, "Catégorie"), category),
      el("label", { class: "field" }, el("span", {}, "Lecture"), status),
    ),
    paper.metadata?.summary
      ? el("section", { class: "meta-block" }, el("h3", { class: "section-title" }, "En bref"), el("p", { class: "meta-summary" }, paper.metadata.summary))
      : null,
    el("section", { class: "meta-block" }, el("header", { class: "notes-head" }, el("h3", { class: "section-title" }, "Notice"), el("span", { class: "row" }, doiButton, aiButton)), form),
    el("section", { class: "meta-block" }, el("header", { class: "notes-head" }, el("h3", { class: "section-title" }, "BibTeX"), el("span", { class: "row" }, copy, download)), bibPre),
    zoteroSection(),
    ].filter(Boolean),
  );
  updateBibtex();
  dirty = false;
}

on("tab-shown", (name) => {
  if (name === "metadata" && !dirty) render();
});
on("document-open", () => {
  dirty = false;
  root.replaceChildren();
});
on("doc-updated", () => {
  if (!root.hidden && !dirty && document.activeElement?.closest("#tab-metadata") === null) render();
});
on("settings-changed", () => {
  if (state.doc && !root.hidden && !dirty) render();
});
