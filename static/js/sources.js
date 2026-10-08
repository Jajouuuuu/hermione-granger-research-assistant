import { api } from "./api.js";
import { emit, on, state } from "./state.js";
import { el, spinner } from "./ui.js";

const root = document.getElementById("tab-sources");
const search = el("input", { type: "search", class: "input", placeholder: "Filtrer par auteur, titre, année…", "aria-label": "Filtrer les sources" });
const refresh = el("button", { class: "btn", type: "button", title: "Relancer l'extraction des références" }, "Actualiser");
const list = el("div", { class: "slist" });
let loading = null;

root.append(el("div", { class: "panel-toolbar" }, search, refresh), list);

search.addEventListener("input", render);
refresh.addEventListener("click", () => load(true));

function fold(text) {
  return (text || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function expandNumbers(group) {
  const numbers = [];
  for (const part of group.split(/[,;]/)) {
    const range = part.trim().match(/^(\d+)\s*[-–]\s*(\d+)$/);
    if (range) {
      const [a, b] = [Number(range[1]), Number(range[2])];
      for (let n = a; n <= Math.min(b, a + 50); n += 1) numbers.push(String(n));
    } else if (/^\d+$/.test(part.trim())) {
      numbers.push(part.trim());
    }
  }
  return numbers;
}

export function citationsIn(text) {
  const refs = state.references?.references;
  if (!refs?.length || !text) return [];
  const numeric = refs.filter((r) => /^\d+$/.test(r.marker)).length > refs.length / 2;
  const found = [];

  if (numeric) {
    const byMarker = new Map(refs.map((r) => [r.marker, r]));
    for (const match of text.matchAll(/\[([\d,;\s–-]+)\]/g)) {
      for (const n of expandNumbers(match[1])) if (byMarker.has(n)) found.push(byMarker.get(n));
    }
  } else {
    const plain = fold(text);
    for (const ref of refs) {
      const surname = fold(ref.first_author || (ref.marker || "").split(/[ ,]/)[0]);
      const year = fold(ref.year || "");
      if (surname.length < 2 || !year) continue;
      const strictYear = /[a-z]$/.test(year) ? escapeRegex(year) : `${escapeRegex(year)}(?![a-z])`;
      const pattern = new RegExp(`\\b${escapeRegex(surname)}\\b[^()\\[\\]]{0,60}?${strictYear}`);
      if (pattern.test(plain)) found.push(ref);
    }
  }
  return [...new Set(found)];
}

function cardFor(ref) {
  const details = [ref.authors, ref.year, ref.venue].filter(Boolean).join(", ");
  return el(
    "article",
    { class: "scard", dataset: { n: ref.n } },
    el(
      "header",
      { class: "scard-head" },
      el("span", { class: "marker" }, ref.marker || ref.n),
      ref.open_access ? el("span", { class: "badge badge-open" }, "Accès libre") : null,
      Number.isFinite(ref.cited_by) ? el("span", { class: "muted small" }, `cité ${ref.cited_by} fois`) : null,
    ),
    el("h4", { class: "scard-title" }, ref.title || "Titre non détecté"),
    el("p", { class: "muted small" }, details),
    el(
      "div",
      { class: "scard-links" },
      ref.links.map((link) => el("a", { class: `source-link link-${link.kind}`, href: link.url, target: "_blank", rel: "noopener" }, link.label)),
    ),
  );
}

function render() {
  const data = state.references;
  if (!data) return;
  const query = fold(search.value.trim());
  const refs = data.references.filter((r) => !query || fold(`${r.authors} ${r.title} ${r.year} ${r.venue} ${r.marker}`).includes(query));
  if (!data.references.length) {
    list.replaceChildren(el("div", { class: "empty" }, el("p", {}, "Aucune référence trouvée dans ce PDF.")));
    return;
  }
  list.replaceChildren(
    el("p", { class: "muted small" }, `${refs.length} référence${refs.length > 1 ? "s" : ""}`),
    ...refs.map(cardFor),
  );
}

export async function load(force = false) {
  if (!state.doc) return;
  if (state.references && !force) return render();
  if (loading) return loading;
  const docId = state.doc.id;
  list.replaceChildren(spinner("Lecture de la bibliographie et recherche des pages web des sources…"));
  refresh.disabled = true;
  loading = api
    .references(docId, force)
    .then((data) => {
      if (state.doc?.id !== docId) return;
      state.references = data;
      render();
      emit("references-loaded");
    })
    .catch((error) => {
      if (state.doc?.id !== docId) return;
      list.replaceChildren(
        el("div", { class: "empty" }, el("p", {}, error.message), el("button", { class: "btn", type: "button", onclick: () => load(force) }, "Réessayer")),
      );
    })
    .finally(() => {
      loading = null;
      refresh.disabled = false;
    });
  return loading;
}

export function openReference(ref) {
  emit("open-tab", "sources");
  search.value = "";
  render();
  const node = list.querySelector(`.scard[data-n="${ref.n}"]`);
  if (!node) return;
  node.scrollIntoView({ behavior: "smooth", block: "center" });
  node.classList.remove("is-flash");
  void node.offsetWidth;
  node.classList.add("is-flash");
}

on("document-open", () => {
  search.value = "";
  list.replaceChildren(el("div", { class: "empty" }, el("p", {}, "Les sources s'affichent quand tu ouvres cet onglet.")));
});
