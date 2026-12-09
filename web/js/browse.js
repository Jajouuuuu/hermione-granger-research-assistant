import { api } from "./api.js";
import { catalog, categoryById, categoryOf, loadCatalog, moveDoc } from "./catalog.js";
import { STATUS_LABELS, TYPE_LABELS } from "./metadata.js";
import { bibliography } from "./services/bibtex.js";
import { downloadBlob, fold } from "./services/util.js";
import { sendToZotero, zoteroConfigured } from "./services/zotero.js";
import { el, formatDate, portrait, setBusy, toast } from "./ui.js";
import { openZoteroImport } from "./zotero-import.js";

const root = document.getElementById("catalogue");
const STORE_KEY = "catalogue-view";

const COLUMNS = [
  ["title", "Titre"],
  ["year", "Année"],
  ["journal", "Revue"],
  ["category", "Catégorie"],
  ["status", "Lecture"],
  ["added", "Ajouté"],
];

const defaults = () => ({ query: "", category: "", status: "", type: "", from: "", to: "", flags: [], sort: "added", dir: "desc", layout: "table" });
let view = load();
const selected = new Set();

function load() {
  try {
    return { ...defaults(), ...JSON.parse(localStorage.getItem(STORE_KEY) || "{}"), query: "" };
  } catch {
    return defaults();
  }
}

function persist() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ ...view, query: "" }));
  } catch {}
}

const FLAGS = {
  notes: ["Avec notes", (d) => d.has_notes || d.annotation_count > 0],
  passed: ["Test validé", (d) => Boolean(d.quiz_passed)],
  nopdf: ["Sans PDF", (d) => d.has_pdf === false],
  zotero: ["Dans Zotero", (d) => Boolean(d.zotero)],
};

function authorsShort(doc) {
  const authors = doc.metadata?.authors || [];
  if (!authors.length) return doc.filename || "";
  const surname = (a) => a.split(",")[0].trim();
  if (authors.length === 1) return surname(authors[0]);
  if (authors.length === 2) return `${surname(authors[0])} et ${surname(authors[1])}`;
  return `${surname(authors[0])} et al.`;
}

function matches(doc) {
  const info = doc.metadata || {};
  if (view.query) {
    const hay = fold([doc.title, doc.filename, info.journal, info.year, info.doi, ...(info.authors || []), ...(info.keywords || []), info.summary].join(" "));
    if (!fold(view.query).split(/\s+/).every((w) => hay.includes(w))) return false;
  }
  if (view.category === "unsorted" ? categoryOf(doc) : view.category && doc.category !== view.category) return false;
  if (view.status && (doc.read_status || "to_read") !== view.status) return false;
  if (view.type && (info.type || "article") !== view.type) return false;
  const year = Number(info.year) || 0;
  if (view.from && (!year || year < Number(view.from))) return false;
  if (view.to && (!year || year > Number(view.to))) return false;
  return view.flags.every((flag) => FLAGS[flag]?.[1](doc));
}

function sortKey(doc) {
  const info = doc.metadata || {};
  switch (view.sort) {
    case "title":
      return fold(doc.title);
    case "year":
      return Number(info.year) || 0;
    case "journal":
      return fold(info.journal || "~");
    case "category":
      return fold(categoryOf(doc)?.name || "~");
    case "status":
      return ["to_read", "reading", "done"].indexOf(doc.read_status || "to_read");
    case "author":
      return fold(authorsShort(doc));
    default:
      return doc.added_at || "";
  }
}

function visibleDocs() {
  const docs = catalog.docs.filter(matches);
  const dir = view.dir === "asc" ? 1 : -1;
  return docs.sort((a, b) => {
    const x = sortKey(a);
    const y = sortKey(b);
    return (x > y ? 1 : x < y ? -1 : 0) * dir;
  });
}

function badges(doc) {
  return el(
    "span",
    { class: "cat-badges" },
    doc.quiz_passed ? el("span", { class: "badge badge-pass", title: "Test de compréhension validé" }, `${doc.quiz_passed.score}/${doc.quiz_passed.total}`) : null,
    doc.has_notes || doc.annotation_count ? el("span", { class: "badge", title: "Notes ou annotations" }, "Notes") : null,
    doc.zotero ? el("span", { class: "badge badge-anytype", title: "Dans Zotero" }, "Zotero") : null,
    doc.has_pdf === false ? el("span", { class: "badge badge-warn", title: "Aucun PDF joint" }, "Sans PDF") : null,
  );
}

function checkbox(doc) {
  return el("input", {
    type: "checkbox",
    class: "row-check",
    "aria-label": `Sélectionner ${doc.title}`,
    checked: selected.has(doc.id),
    onclick: (event) => event.stopPropagation(),
    onchange: (event) => {
      if (event.target.checked) selected.add(doc.id);
      else selected.delete(doc.id);
      renderBulk();
      event.target.closest(".cat-row, .cat-card")?.classList.toggle("is-selected", event.target.checked);
    },
  });
}

const openDoc = (doc) => (location.hash = `#/doc/${doc.id}`);

function headerCell([key, label]) {
  const active = view.sort === key;
  return el(
    "th",
    { scope: "col", "aria-sort": active ? (view.dir === "asc" ? "ascending" : "descending") : "none" },
    el(
      "button",
      {
        class: `sort${active ? " is-active" : ""}`,
        type: "button",
        onclick: () => {
          if (view.sort === key) view.dir = view.dir === "asc" ? "desc" : "asc";
          else [view.sort, view.dir] = [key, key === "title" || key === "journal" || key === "category" ? "asc" : "desc"];
          persist();
          renderResults();
        },
      },
      label,
      el("span", { class: "sort-arrow", "aria-hidden": "true" }, active ? (view.dir === "asc" ? "↑" : "↓") : ""),
    ),
  );
}

function table(docs) {
  const all = el("input", {
    type: "checkbox",
    "aria-label": "Tout sélectionner",
    checked: docs.length > 0 && docs.every((d) => selected.has(d.id)),
    onchange: (event) => {
      for (const d of docs) event.target.checked ? selected.add(d.id) : selected.delete(d.id);
      renderResults();
    },
  });
  return el(
    "div",
    { class: "cat-table-wrap" },
    el(
      "table",
      { class: "cat-table" },
      el("thead", {}, el("tr", {}, el("th", { class: "col-check" }, all), COLUMNS.map(headerCell))),
      el(
        "tbody",
        {},
        docs.map((doc) => {
          const info = doc.metadata || {};
          return el(
            "tr",
            {
              class: `cat-row${selected.has(doc.id) ? " is-selected" : ""}`,
              tabindex: 0,
              onclick: () => openDoc(doc),
              onkeydown: (event) => event.key === "Enter" && openDoc(doc),
            },
            el("td", { class: "col-check" }, checkbox(doc)),
            el("td", { class: "col-title" }, el("span", { class: "cat-title" }, doc.title), el("span", { class: "cat-sub" }, authorsShort(doc), badges(doc))),
            el("td", { class: "col-year" }, info.year || "—"),
            el("td", { class: "col-journal" }, info.journal ? el("em", {}, info.journal) : "—"),
            el("td", { class: "col-category" }, categoryOf(doc)?.name || el("span", { class: "muted" }, "À classer")),
            el("td", { class: "col-status" }, el("span", { class: `status-pill s-${doc.read_status || "to_read"}` }, STATUS_LABELS[doc.read_status || "to_read"])),
            el("td", { class: "col-added" }, formatDate(doc.added_at)),
          );
        }),
      ),
    ),
  );
}

function cards(docs) {
  return el(
    "div",
    { class: "cat-cards" },
    docs.map((doc) => {
      const info = doc.metadata || {};
      return el(
        "article",
        { class: `cat-card${selected.has(doc.id) ? " is-selected" : ""}`, tabindex: 0, onclick: () => openDoc(doc), onkeydown: (event) => event.key === "Enter" && openDoc(doc) },
        el("header", { class: "cat-card-head" }, checkbox(doc), el("span", { class: "entry-year" }, info.year || "—"), el("span", { class: `status-pill s-${doc.read_status || "to_read"}` }, STATUS_LABELS[doc.read_status || "to_read"])),
        el("h3", { class: "cat-card-title" }, doc.title),
        el("p", { class: "cat-sub" }, authorsShort(doc), info.journal ? [", ", el("em", {}, info.journal)] : null),
        info.summary ? el("p", { class: "cat-summary" }, info.summary) : null,
        el(
          "footer",
          { class: "cat-card-foot" },
          el("span", { class: "chip-static" }, categoryOf(doc)?.name || "À classer"),
          (info.keywords || []).slice(0, 3).map((k) => el("span", { class: "chip-static is-soft" }, k)),
          badges(doc),
        ),
      );
    }),
  );
}

let results = null;
let bulk = null;
let summary = null;

function renderResults() {
  const docs = visibleDocs();
  summary.textContent = docs.length === catalog.docs.length ? `${docs.length} article${docs.length > 1 ? "s" : ""}` : `${docs.length} sur ${catalog.docs.length} articles`;
  if (!catalog.docs.length) {
    results.replaceChildren(el("div", { class: "register shelf-empty" }, el("p", {}, "Ta bibliothèque est vide : importe des PDF ou des références Zotero.")));
  } else if (!docs.length) {
    results.replaceChildren(el("div", { class: "register shelf-empty" }, el("p", {}, "Aucun article ne correspond à ces filtres."), el("button", { class: "btn", type: "button", onclick: resetFilters }, "Réinitialiser les filtres")));
  } else results.replaceChildren(view.layout === "cards" ? cards(docs) : table(docs));
  renderBulk();
}

function selectedDocs() {
  return catalog.docs.filter((d) => selected.has(d.id));
}

function exportBib(docs, name) {
  if (!docs.length) return toast("Aucun article à exporter.", "error");
  const text = bibliography(docs, (d) => categoryOf(d)?.name || "");
  downloadBlob(new Blob([text], { type: "application/x-bibtex" }), `${name}.bib`);
  toast(`${docs.length} référence${docs.length > 1 ? "s" : ""} exportée${docs.length > 1 ? "s" : ""} en BibTeX`);
}

function renderBulk() {
  if (!bulk) return;
  for (const id of [...selected]) if (!catalog.docs.some((d) => d.id === id)) selected.delete(id);
  bulk.hidden = !selected.size;
  if (!selected.size) return bulk.replaceChildren();
  const move = el(
    "select",
    { class: "input", "aria-label": "Déplacer vers" },
    el("option", { value: "__" }, "Déplacer vers…"),
    el("option", { value: "" }, "À classer"),
    catalog.categories.map((c) => el("option", { value: c.id }, c.name)),
  );
  move.addEventListener("change", async () => {
    if (move.value === "__") return;
    const target = move.value || null;
    for (const doc of selectedDocs()) await moveDoc(doc.id, target).catch((e) => toast(e.message, "error"));
    toast(`${selected.size} article${selected.size > 1 ? "s" : ""} rangé${selected.size > 1 ? "s" : ""} dans « ${target ? categoryById(target)?.name : "À classer"} »`);
  });
  const zotero = el("button", { class: "btn", type: "button", disabled: !zoteroConfigured(), title: zoteroConfigured() ? "" : "Connecte Zotero dans les Réglages" }, "Envoyer vers Zotero");
  zotero.addEventListener("click", async () => {
    const docs = selectedDocs();
    let ok = 0;
    const problems = [];
    for (const [i, doc] of docs.entries()) {
      setBusy(zotero, true, `Zotero ${i + 1}/${docs.length}…`);
      try {
        const { warnings } = await sendToZotero(doc.id, { categoryName: categoryOf(doc)?.name || "" });
        ok += 1;
        if (warnings.length) problems.push(`${doc.title.slice(0, 40)} : ${warnings[0]}`);
      } catch (error) {
        problems.push(`${doc.title.slice(0, 40)} : ${error.message}`);
      }
    }
    setBusy(zotero, false);
    await loadCatalog();
    toast(problems.length ? `${ok} envoyé(s). ${problems[0]}${problems.length > 1 ? ` (+${problems.length - 1})` : ""}` : `${ok} article${ok > 1 ? "s" : ""} envoyé${ok > 1 ? "s" : ""} dans Zotero`, problems.length ? "error" : "info");
  });
  const remove = el("button", { class: "btn danger-btn", type: "button" }, "Supprimer");
  remove.addEventListener("click", async () => {
    if (!remove.dataset.confirm) {
      remove.dataset.confirm = "1";
      remove.textContent = `Confirmer la suppression de ${selected.size}`;
      return setTimeout(() => {
        delete remove.dataset.confirm;
        remove.textContent = "Supprimer";
      }, 3500);
    }
    setBusy(remove, true, "Suppression…");
    for (const doc of selectedDocs()) await api.remove(doc.id).catch((e) => toast(e.message, "error"));
    selected.clear();
    await loadCatalog();
  });
  bulk.replaceChildren(
    el("span", { class: "strong" }, `${selected.size} sélectionné${selected.size > 1 ? "s" : ""}`),
    move,
    el("button", { class: "btn", type: "button", onclick: () => exportBib(selectedDocs(), "selection") }, "Exporter en BibTeX"),
    zotero,
    remove,
    el(
      "button",
      {
        class: "link",
        type: "button",
        onclick: () => {
          selected.clear();
          renderResults();
        },
      },
      "Tout désélectionner",
    ),
  );
}

function resetFilters() {
  view = { ...defaults(), layout: view.layout, sort: view.sort, dir: view.dir };
  persist();
  renderCatalogue();
}

function select(name, options, label) {
  const node = el(
    "select",
    { class: "input", "aria-label": label },
    options.map(([value, text]) => el("option", { value, selected: String(view[name]) === String(value) }, text)),
  );
  node.addEventListener("change", () => {
    view[name] = node.value;
    persist();
    renderResults();
  });
  return node;
}

function yearInput(name, placeholder) {
  const node = el("input", { class: "input year-input", type: "number", min: 1800, max: 2100, placeholder, value: view[name], "aria-label": placeholder });
  node.addEventListener("input", () => {
    view[name] = node.value;
    persist();
    renderResults();
  });
  return node;
}

export function renderCatalogue() {
  if (!catalog.loaded) {
    root.replaceChildren(el("div", { class: "loading" }, el("span", { class: "loading-dot" }), "Chargement…"));
    return;
  }
  const focused = document.activeElement?.classList.contains("cat-search");
  const search = el("input", { class: "input cat-search", type: "search", placeholder: "Titre, auteur, revue, mot-clé, DOI…", value: view.query, "aria-label": "Chercher dans le catalogue" });
  search.addEventListener("input", () => {
    view.query = search.value;
    renderResults();
  });

  const layoutToggle = el(
    "div",
    { class: "segmented", role: "group", "aria-label": "Affichage" },
    [
      ["table", "Tableau"],
      ["cards", "Fiches"],
    ].map(([value, label]) =>
      el(
        "button",
        {
          type: "button",
          "aria-pressed": view.layout === value,
          onclick: (event) => {
            view.layout = value;
            persist();
            for (const b of event.target.parentElement.children) b.setAttribute("aria-pressed", b === event.target);
            renderResults();
          },
        },
        label,
      ),
    ),
  );

  const flags = el(
    "div",
    { class: "chips" },
    Object.entries(FLAGS).map(([key, [label]]) =>
      el(
        "button",
        {
          type: "button",
          class: "chip",
          "aria-pressed": view.flags.includes(key),
          onclick: (event) => {
            view.flags = view.flags.includes(key) ? view.flags.filter((f) => f !== key) : [...view.flags, key];
            event.target.setAttribute("aria-pressed", view.flags.includes(key));
            persist();
            renderResults();
          },
        },
        label,
      ),
    ),
  );

  summary = el("span", { class: "library-count" });
  results = el("div", { class: "cat-results" });
  bulk = el("div", { class: "bulk-bar", hidden: true });

  const importButton = el("button", { class: "btn", type: "button" }, "Importer depuis Zotero");
  importButton.addEventListener("click", () => openZoteroImport());

  root.replaceChildren(
    el(
      "div",
      { class: "catalogue-inner" },
      el(
        "header",
        { class: "library-head" },
        portrait(),
        el("div", { class: "library-heading" }, el("h1", { class: "library-title" }, "Catalogue"), el("p", { class: "library-sub" }, "Toute ta bibliothèque, à trier, filtrer et exporter.")),
        summary,
      ),
      el(
        "div",
        { class: "cat-toolbar" },
        el("label", { class: "search cat-search-box" }, el("span", { class: "visually-hidden" }, "Rechercher"), search),
        layoutToggle,
        el("button", { class: "btn", type: "button", onclick: () => exportBib(visibleDocs(), "bibliographie") }, "Exporter en BibTeX"),
        importButton,
      ),
      el(
        "div",
        { class: "cat-filters" },
        select(
          "category",
          [["", "Toutes les catégories"], ["unsorted", "À classer"], ...catalog.categories.map((c) => [c.id, c.name])],
          "Catégorie",
        ),
        select("status", [["", "Toutes les lectures"], ...Object.entries(STATUS_LABELS)], "Lecture"),
        select("type", [["", "Tous les types"], ...Object.entries(TYPE_LABELS)], "Type"),
        el("span", { class: "year-range" }, yearInput("from", "Depuis"), "–", yearInput("to", "Jusqu'à")),
        flags,
        el("button", { class: "link", type: "button", onclick: resetFilters }, "Réinitialiser"),
      ),
      results,
    ),
    bulk,
  );
  renderResults();
  if (focused) {
    search.focus();
    search.setSelectionRange(search.value.length, search.value.length);
  }
}

export function refreshCatalogue() {
  if (!root.hidden && results) renderResults();
}
