import { api } from "./api.js";
import { emit, on, state } from "./state.js";
import { el, toast } from "./ui.js";
import * as viewer from "./viewer.js";

const DOMAINS = { info: "Informatique", paleo: "Paléo", autre: "Général" };

const root = document.getElementById("tab-vocabulary");
const search = el("input", { type: "search", class: "input", placeholder: "Chercher un terme…", "aria-label": "Chercher dans le vocabulaire" });
const counter = el("span", { class: "muted small" });
const list = el("div", { class: "vlist" });
const pending = new Map();
const unseen = new Set();
const badge = el("span", { class: "tab-badge", hidden: true, "aria-hidden": "true" });
const tabButton = document.querySelector('.nav-item[data-tab="vocabulary"]');
tabButton.append(badge);

function updateBadge() {
  const count = unseen.size + pending.size;
  badge.hidden = count === 0;
  badge.textContent = count;
  badge.classList.toggle("is-busy", pending.size > 0);
  tabButton.setAttribute(
    "aria-label",
    count ? `Vocabulaire, ${unseen.size} nouveau${unseen.size > 1 ? "x" : ""}${pending.size ? `, ${pending.size} en cours` : ""}` : "Vocabulaire",
  );
}

function panelVisible() {
  return !root.hidden && !document.getElementById("reader").classList.contains("is-panel-closed");
}

root.append(el("div", { class: "panel-toolbar" }, search, counter), list);
search.addEventListener("input", render);

function fold(text) {
  return (text || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function termPattern(term) {
  const body = term
    .trim()
    .split(/\s+/)
    .map(escapeRegex)
    .join("\\s+");
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}(?:s|x|es)?(?![\\p{L}\\p{N}])`, "giu");
}

export function markTerms(text, field) {
  const ranges = [];
  for (const word of state.vocabulary) {
    if (field === "term_target" && (word.lang || "fr") !== state.lang) continue;
    const term = field === "term_target" ? word.term_target ?? word.term_fr : word[field];
    if (!term || term.length < 2) continue;
    for (const match of text.matchAll(termPattern(term))) {
      const start = match.index;
      const end = start + match[0].length;
      if (ranges.some((r) => start < r.end && end > r.start)) continue;
      ranges.push({ start, end, word });
    }
  }
  if (!ranges.length) return [text];
  ranges.sort((a, b) => a.start - b.start);
  const nodes = [];
  let cursor = 0;
  for (const { start, end, word } of ranges) {
    if (start > cursor) nodes.push(text.slice(cursor, start));
    nodes.push(
      el(
        "mark",
        {
          class: `vword domain-${word.domain}`,
          dataset: { vocab: word.id },
          title: word.definition,
          onclick: (event) => {
            event.stopPropagation();
            focusEntry(word.id);
          },
          onmouseenter: () => emit("vocab-hover", { id: word.id, on: true }),
          onmouseleave: () => emit("vocab-hover", { id: word.id, on: false }),
        },
        text.slice(start, end),
      ),
    );
    cursor = end;
  }
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

function cardFor(word) {
  const occurrences = word.marks.length;
  const remove = el("button", { class: "link danger", type: "button" }, "Supprimer");
  remove.addEventListener("click", () => removeEntry(word.id));

  return el(
    "article",
    {
      class: `vcard domain-${word.domain}${word.isNew ? " is-new" : ""}`,
      dataset: { id: word.id },
      onmouseenter: () => emit("vocab-hover", { id: word.id, on: true }),
      onmouseleave: () => emit("vocab-hover", { id: word.id, on: false }),
    },
    el(
      "header",
      { class: "vcard-head" },
      el("h4", { class: "vcard-word" }, word.headword),
      el("span", { class: `badge badge-${word.domain}` }, DOMAINS[word.domain] || DOMAINS.autre),
    ),
    el(
      "p",
      { class: "vcard-terms small" },
      el("span", { class: "muted" }, "Dans le texte "),
      el("strong", {}, word.term_source || word.selection),
      word.term_target || word.term_fr ? [el("span", { class: "muted" }, ", traduit par "), el("strong", {}, word.term_target || word.term_fr)] : null,
    ),
    el("p", { class: "vcard-def" }, word.definition),
    word.in_context ? el("div", { class: "vcard-context" }, el("p", { class: "small strong" }, "Dans cet article"), el("p", {}, word.in_context)) : null,
    word.related?.length ? el("p", { class: "small muted" }, `Voir aussi : ${word.related.join(", ")}`) : null,
    el(
      "footer",
      { class: "vcard-actions" },
      el("button", { class: "link", type: "button", onclick: () => viewer.scrollToVocab(word.id) }, `Voir p. ${word.page}`),
      el("span", { class: "muted small" }, occurrences > 1 ? `${occurrences} occurrences dans le PDF` : occurrences === 1 ? "1 occurrence" : "repéré dans la traduction"),
      remove,
    ),
  );
}

function pendingCard(selection) {
  return el(
    "article",
    { class: "vcard is-pending" },
    el("h4", { class: "vcard-word" }, selection),
    el("p", { class: "muted small" }, "Recherche de la définition…"),
    el("div", { class: "shimmer neutral" }),
    el("div", { class: "shimmer neutral short" }),
  );
}

export function render() {
  const query = fold(search.value.trim());
  const words = [...state.vocabulary]
    .reverse()
    .filter((w) => !query || fold(`${w.headword} ${w.term_source} ${w.term_target || w.term_fr || ""} ${w.translation} ${w.definition}`).includes(query));
  counter.textContent = state.vocabulary.length ? `${state.vocabulary.length} terme${state.vocabulary.length > 1 ? "s" : ""}` : "";

  const nodes = [...pending.values()].map(pendingCard).concat(words.map(cardFor));
  if (!nodes.length) {
    list.replaceChildren(
      el(
        "div",
        { class: "empty" },
        el("p", {}, "Double-clique sur un mot, dans le PDF ou dans la traduction, ou sélectionne une expression, puis choisis « Ajouter au vocabulaire »."),
        el("p", { class: "muted" }, "Le terme est surligné aux deux endroits et sa définition s'affiche ici."),
      ),
    );
    return;
  }
  list.replaceChildren(...nodes);
}

export function focusEntry(id) {
  emit("open-tab", "vocabulary");
  search.value = "";
  render();
  const node = list.querySelector(`.vcard[data-id="${CSS.escape(id)}"]`);
  if (!node) return;
  node.scrollIntoView({ behavior: "smooth", block: "center" });
  node.classList.remove("is-flash");
  void node.offsetWidth;
  node.classList.add("is-flash");
}

export function setActive(id, on) {
  list.querySelector(`.vcard[data-id="${CSS.escape(id)}"]`)?.classList.toggle("is-active", on);
}

export async function add(text, paragraphId, side) {
  const selection = text.replace(/\s+/g, " ").trim();
  if (!selection || !state.doc) return;
  if (!paragraphId) return toast("Impossible de rattacher cette sélection à un paragraphe.", "error");
  const existing = state.vocabulary.find((w) => [w.selection, w.term_source, w.term_target, w.term_fr, w.headword].some((t) => t && fold(t) === fold(selection)));
  if (existing) {
    viewer.flashVocab(existing.id);
    return toast(`« ${existing.headword} » est déjà dans ton vocabulaire.`);
  }
  if (selection.length > 120) return toast("Sélectionne un mot ou une courte expression.", "error");

  const key = `${paragraphId}:${selection}`;
  if (pending.has(key)) return;
  const docId = state.doc.id;
  pending.set(key, selection);
  updateBadge();
  render();
  try {
    const { entry, translation, lang } = await api.addVocabulary(docId, selection, paragraphId, side, viewer.getPdfDocument());
    if (state.doc?.id !== docId) return;
    if (translation && lang === state.lang && !state.translations[paragraphId]) {
      state.translations[paragraphId] = translation;
      viewer.markTranslated([paragraphId]);
    }
    if (!panelVisible()) {
      entry.isNew = true;
      unseen.add(entry.id);
    }
    state.vocabulary.push(entry);
    emit("vocabulary-changed");
    viewer.flashVocab(entry.id);
    toast(`« ${entry.headword} » ajouté au vocabulaire.`);
  } catch (error) {
    toast(error.message, "error");
  } finally {
    pending.delete(key);
    if (state.doc?.id === docId) {
      updateBadge();
      render();
    }
  }
}

async function removeEntry(id) {
  try {
    await api.removeVocabulary(state.doc.id, id);
    state.vocabulary = state.vocabulary.filter((w) => w.id !== id);
    emit("vocabulary-changed");
    render();
  } catch (error) {
    toast(error.message, "error");
  }
}

on("tab-shown", (name) => {
  if (name !== "vocabulary") {
    for (const word of state.vocabulary) delete word.isNew;
    return;
  }
  unseen.clear();
  updateBadge();
  render();
});

on("document-open", () => {
  pending.clear();
  unseen.clear();
  updateBadge();
  search.value = "";
  render();
});
