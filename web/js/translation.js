import { api } from "./api.js";
import { LANGUAGES, saveSettings, settings } from "./settings-store.js";
import { citationsIn, openReference } from "./sources.js";
import { emit, on, paragraphsOfPage, state } from "./state.js";
import { colorOf, el, toast } from "./ui.js";
import * as viewer from "./viewer.js";
import { markTerms } from "./vocabulary.js";

const root = document.getElementById("tab-translate");
const list = el("div", { class: "tlist" });
const pageButton = el("button", { class: "btn", type: "button" }, "Traduire cette page");
const followToggle = el("input", { type: "checkbox", id: "follow-reading" });
const counter = el("span", { class: "muted small" });
const langSelect = el(
  "select",
  { class: "input lang-select", "aria-label": "Langue de traduction", title: "Langue de traduction" },
  Object.entries(LANGUAGES).map(([code, lang]) => el("option", { value: code }, `→ ${lang.label}`)),
);
const pending = new Set();
let followTimer = 0;

root.append(
  el(
    "div",
    { class: "panel-toolbar" },
    langSelect,
    pageButton,
    el("label", { class: "switch", for: "follow-reading" }, followToggle, el("span", {}, "Traduire en lisant")),
    counter,
  ),
  list,
);

pageButton.addEventListener("click", () => translatePage(state.currentPage));

langSelect.addEventListener("change", async () => {
  await saveSettings({ targetLang: langSelect.value });
});

export async function setLanguage(lang) {
  state.lang = lang;
  langSelect.value = lang;
  if (!state.doc) return;
  const docId = state.doc.id;
  pending.clear();
  const translations = await api.translations(docId, lang).catch(() => ({}));
  if (state.doc?.id !== docId || state.lang !== lang) return;
  state.translations = translations;
  viewer.resetTranslated(Object.keys(translations));
  render();
  emit("translations-reloaded");
}

on("settings-changed", (s) => {
  if (s.targetLang !== state.lang) setLanguage(s.targetLang);
});

followToggle.addEventListener("change", () => {
  localStorageSet("follow-reading", followToggle.checked);
  if (followToggle.checked) translatePage(state.currentPage, { quiet: true });
});

function localStorageSet(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function localStorageGet(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

followToggle.checked = localStorageGet("follow-reading", false);

on("page-change", (page) => {
  pageButton.textContent = `Traduire la page ${page}`;
  if (!followToggle.checked) return;
  clearTimeout(followTimer);
  followTimer = setTimeout(() => translatePage(page, { quiet: true }), 700);
});

function cardFor(paragraph) {
  const text = state.translations[paragraph.id];
  const original = el("p", { class: "tcard-original", hidden: true }, markTerms(paragraph.text, "term_source"));
  const toggle = el(
    "button",
    {
      class: "link",
      type: "button",
      onclick: () => {
        original.hidden = !original.hidden;
        toggle.textContent = original.hidden ? "Voir l'original" : "Masquer l'original";
      },
    },
    "Voir l'original",
  );

  const citations = citationsIn(paragraph.text);
  const chips = citations.length
    ? el(
        "div",
        { class: "chips" },
        citations.map((ref) =>
          el(
            "button",
            { class: "chip", type: "button", title: ref.title, onclick: () => openReference(ref) },
            ref.marker || `${ref.first_author} ${ref.year}`,
          ),
        ),
      )
    : null;

  return el(
    "article",
    {
      class: `tcard c-${colorOf(paragraph)} kind-${paragraph.kind}`,
      dataset: { id: paragraph.id },
      onmouseenter: () => viewer.highlight(paragraph.id, true),
      onmouseleave: () => viewer.highlight(paragraph.id, false),
    },
    el("p", { class: "tcard-text", onclick: () => window.getSelection()?.isCollapsed && viewer.scrollToParagraph(paragraph.id) }, markTerms(text, "term_target")),
    original,
    chips,
    el(
      "footer",
      { class: "tcard-actions" },
      el("button", { class: "link", type: "button", onclick: () => viewer.scrollToParagraph(paragraph.id) }, `p. ${paragraph.page}`),
      toggle,
      el("button", { class: "link", type: "button", onclick: () => emit("explain", paragraph.id) }, "Expliquer"),
      el(
        "button",
        {
          class: "link",
          type: "button",
          onclick: async () => {
            await navigator.clipboard.writeText(text);
            toast("Traduction copiée");
          },
        },
        "Copier",
      ),
    ),
  );
}

function placeholderFor(paragraph) {
  return el("article", { class: `tcard is-pending c-${colorOf(paragraph)}`, dataset: { id: paragraph.id } }, el("div", { class: "shimmer" }), el("div", { class: "shimmer short" }));
}

export function render() {
  if (!state.layout) return;
  const shown = state.layout.paragraphs.filter((p) => state.translations[p.id] || pending.has(p.id));
  counter.textContent = shown.length ? `${Object.keys(state.translations).length} paragraphes traduits` : "";

  if (!shown.length) {
    list.replaceChildren(
      el(
        "div",
        { class: "empty" },
        el("p", {}, `Clique sur un paragraphe du PDF pour le traduire en ${LANGUAGES[state.lang]?.name || "français"}, ou traduis toute la page en cours.`),
        el("p", { class: "muted" }, "Chaque traduction prend la couleur de son paragraphe dans le PDF."),
      ),
    );
    return;
  }

  const nodes = [];
  let lastPage = 0;
  for (const paragraph of shown) {
    if (paragraph.page !== lastPage) {
      lastPage = paragraph.page;
      nodes.push(el("h3", { class: "page-heading", dataset: { page: paragraph.page } }, `Page ${paragraph.page}`));
    }
    nodes.push(pending.has(paragraph.id) && !state.translations[paragraph.id] ? placeholderFor(paragraph) : cardFor(paragraph));
  }
  list.replaceChildren(...nodes);
}

function card(id) {
  return list.querySelector(`.tcard[data-id="${CSS.escape(id)}"]`);
}

export function focusCard(id) {
  const node = card(id);
  if (!node) return;
  node.scrollIntoView({ behavior: "smooth", block: "center" });
  node.classList.remove("is-flash");
  void node.offsetWidth;
  node.classList.add("is-flash");
}

export function setActive(id, on) {
  card(id)?.classList.toggle("is-active", on);
}

export async function translateIds(ids, { focus = true, quiet = false } = {}) {
  const todo = ids.filter((id) => !state.translations[id] && !pending.has(id));
  if (!todo.length) {
    if (focus && ids.length) focusCard(ids[0]);
    return;
  }
  todo.forEach((id) => pending.add(id));
  render();
  if (focus) focusCard(todo[0]);
  const docId = state.doc.id;
  const lang = state.lang;
  try {
    const { translations } = await api.translate(docId, todo, lang);
    if (state.doc?.id !== docId || state.lang !== lang) return;
    Object.assign(state.translations, translations);
    viewer.markTranslated(Object.keys(translations));
  } catch (error) {
    if (!quiet) toast(error.message, "error");
  } finally {
    todo.forEach((id) => pending.delete(id));
    if (state.doc?.id === docId) {
      render();
      if (focus) focusCard(todo[0]);
    }
  }
}

export function translatePage(page, options = {}) {
  const ids = paragraphsOfPage(page).map((p) => p.id);
  if (ids.length) return translateIds(ids, options);
}

export function setVocabActive(id, on) {
  for (const node of list.querySelectorAll(`.vword[data-vocab="${CSS.escape(id)}"]`)) node.classList.toggle("is-active", on);
}

list.addEventListener("mouseup", (event) => {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed) return;
  const text = selection.toString().trim();
  const start = selection.anchorNode?.nodeType === 1 ? selection.anchorNode : selection.anchorNode?.parentElement;
  const block = start?.closest(".tcard-text, .tcard-original");
  if (!text || !block || !list.contains(block)) return;
  emit("text-select", {
    side: block.classList.contains("tcard-text") ? "target" : "source",
    text,
    paragraphId: block.closest(".tcard").dataset.id,
    x: event.clientX,
    y: event.clientY,
  });
});

on("references-loaded", render);
on("vocabulary-changed", render);

langSelect.value = settings.targetLang;
state.lang = settings.targetLang;
