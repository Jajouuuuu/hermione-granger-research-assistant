import { api } from "./api.js";
import * as chat from "./chat.js";
import { catalog, categoryById, loadCatalog, patchDoc, rememberRecent } from "./catalog.js";
import { renderLibrary } from "./library.js";
import * as quiz from "./quiz.js";
import * as sidebar from "./sidebar.js";
import * as sources from "./sources.js";
import { emit, on, resetDocument, state } from "./state.js";
import * as translation from "./translation.js";
import { el, toast } from "./ui.js";
import * as viewer from "./viewer.js";
import * as vocabulary from "./vocabulary.js";

const $ = (selector) => document.querySelector(selector);

const library = $("#library");
const reader = $("#reader");
const crumbs = $("#crumbs");
const fileInput = $("#file-input");
const paraMenu = $("#para-menu");
const selectMenu = $("#select-menu");
const zoomLabel = $("#zoom-value");
const statusDot = $("#status");
const panel = $("#panel");
const dropHint = $("#drop-hint");
const panelTitle = $("#panel-title");
const panelToggle = $("#panel-toggle");
const toolButtons = document.querySelectorAll(".nav-item[data-tab]");

const TOOL_TITLES = {
  translate: "Traduction",
  chat: "Assistant",
  vocabulary: "Vocabulaire",
  sources: "Sources",
  quiz: "Test de compréhension",
};

let menuParagraph = null;
let menuSelection = null;
let activeTab = "translate";

function readPanelOpen() {
  try {
    return localStorage.getItem("panel") !== "closed";
  } catch {
    return true;
  }
}

let panelOpen = readPanelOpen();

function setPanel(open) {
  panelOpen = open;
  reader.classList.toggle("is-panel-closed", !open);
  panelToggle.setAttribute("aria-pressed", open);
  for (const button of toolButtons) button.setAttribute("aria-pressed", open && button.dataset.tab === activeTab);
  try {
    localStorage.setItem("panel", open ? "open" : "closed");
  } catch {}
  if (open) emit("tab-shown", activeTab);
  else emit("tab-shown", null);
}

function selectTab(name) {
  activeTab = name;
  panelTitle.textContent = TOOL_TITLES[name];
  for (const body of document.querySelectorAll(".tab-body")) body.hidden = body.id !== `tab-${name}`;
}

function showTab(name) {
  selectTab(name);
  setPanel(true);
  if (name === "sources") sources.load();
  if (name === "chat") chat.focusInput();
}

for (const button of toolButtons) {
  button.addEventListener("click", () => {
    if (panelOpen && activeTab === button.dataset.tab) setPanel(false);
    else showTab(button.dataset.tab);
  });
}

panelToggle.addEventListener("click", () => (panelOpen ? setPanel(false) : showTab(activeTab)));
$("#panel-close").addEventListener("click", () => setPanel(false));

on("open-tab", showTab);

function hideMenu() {
  paraMenu.hidden = true;
  selectMenu.hidden = true;
  menuParagraph = null;
  menuSelection = null;
}

function placeMenu(menu, x, y) {
  menu.hidden = false;
  const rect = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(x + 8, window.innerWidth - rect.width - 12))}px`;
  menu.style.top = `${Math.max(8, Math.min(y + 8, window.innerHeight - rect.height - 12))}px`;
}

on("para-click", ({ id, x, y }) => {
  const paragraph = state.paragraphs.get(id);
  if (!paragraph) return;
  if (state.translations[id] && panelOpen) {
    if (activeTab !== "translate") showTab("translate");
    translation.focusCard(id);
  }
  hideMenu();
  menuParagraph = paragraph;
  placeMenu(paraMenu, x, y);
  paraMenu.querySelector("button").focus({ preventScroll: true });
});

on("text-select", (selection) => {
  hideMenu();
  menuSelection = selection;
  placeMenu(selectMenu, selection.x, selection.y);
});

selectMenu.addEventListener("mousedown", (event) => event.preventDefault());

selectMenu.addEventListener("click", (event) => {
  const action = event.target.closest("button")?.dataset.action;
  const selection = menuSelection;
  if (!action || !selection) return;
  hideMenu();
  window.getSelection()?.removeAllRanges();
  if (action === "vocabulary") {
    vocabulary.add(selection.text, selection.paragraphId, selection.side);
  } else if (action === "ask") {
    const paragraph = state.paragraphs.get(selection.paragraphId);
    showTab("chat");
    chat.setContext({ page: paragraph?.page ?? state.currentPage, text: selection.text });
    chat.focusInput();
  }
});

on("vocab-click", (id) => vocabulary.focusEntry(id));

on("vocab-hover", ({ id, on: active }) => {
  viewer.highlightVocab(id, active);
  translation.setVocabActive(id, active);
  vocabulary.setActive(id, active);
});

on("vocabulary-changed", () => viewer.renderMarks());

paraMenu.addEventListener("click", (event) => {
  const action = event.target.closest("button")?.dataset.action;
  const paragraph = menuParagraph;
  if (!action || !paragraph) return;
  hideMenu();
  if (action === "translate") {
    showTab("translate");
    translation.translateIds([paragraph.id]);
  } else if (action === "explain") {
    showTab("chat");
    chat.explain(paragraph);
  } else if (action === "ask") {
    showTab("chat");
    chat.setContext(paragraph);
    chat.focusInput();
  }
});

document.addEventListener("pointerdown", (event) => {
  const menus = [paraMenu, selectMenu].filter((m) => !m.hidden);
  if (menus.length && !menus.some((m) => m.contains(event.target))) hideMenu();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") hideMenu();
});

$("#viewer").addEventListener("scroll", hideMenu, { passive: true });

on("para-hover", ({ id, on: active }) => translation.setActive(id, active));

on("explain", (id) => {
  const paragraph = state.paragraphs.get(id);
  if (!paragraph) return;
  showTab("chat");
  chat.explain(paragraph);
});

on("zoom-change", (zoom) => {
  zoomLabel.textContent = `${Math.round(zoom * 100)} %`;
});

$("#zoom-out").addEventListener("click", () => viewer.setZoom(viewer.getZoom() - 0.15));
$("#zoom-in").addEventListener("click", () => viewer.setZoom(viewer.getZoom() + 0.15));
$("#zoom-fit").addEventListener("click", () => viewer.fitWidth());

const pageLabel = $("#page-value");
function showPage(page) {
  const total = viewer.pageCount();
  pageLabel.textContent = total ? `Page ${page} / ${total}` : "";
}
on("page-change", showPage);

function crumb(label, href) {
  return href ? el("a", { class: "crumb", href }, label) : el("span", { class: "crumb is-current", "aria-current": "page" }, label);
}

function setCrumbs(items) {
  const nodes = [];
  items.forEach(([label, href], i) => {
    if (i) nodes.push(el("span", { class: "crumb-sep", "aria-hidden": "true" }, "›"));
    nodes.push(crumb(label, i === items.length - 1 ? null : href));
  });
  crumbs.replaceChildren(...nodes);
}

function readerCrumbs(meta) {
  const category = categoryById(meta.category);
  const items = [["Bibliothèque", "#/"]];
  items.push(category ? [category.name, `#/cat/${category.id}`] : ["À classer", "#/cat/unsorted"]);
  items.push([meta.title]);
  setCrumbs(items);
  const info = meta.metadata;
  const last = crumbs.lastElementChild;
  last.title = info?.authors?.length ? `${info.authors.join(", ")} (${info.year || "?"})` : meta.filename;
}

function setTitle(meta) {
  readerCrumbs(meta);
  document.title = `${meta.title} | Hermione`;
}

function showView(view) {
  const [shown, other] = view === "reader" ? [reader, library] : [library, reader];
  other.hidden = true;
  shown.hidden = false;
  document.body.dataset.view = view;
}

let categoryPoll = null;

async function openDocument(id) {
  hideMenu();
  clearTimeout(categoryPoll);
  showView("reader");
  sidebar.setRoute({ view: "reader", docId: id });
  setCrumbs([["Bibliothèque", "#/"], ["Ouverture…"]]);
  pageLabel.textContent = "";
  try {
    const data = await api.document(id);
    resetDocument(data);
    setTitle(data.meta);
    rememberRecent(id);
    selectTab(activeTab);
    setPanel(panelOpen);
    translation.render();
    emit("document-open", data.meta);
    await viewer.openPdf(api.pdfUrl(id), data.layout);
    showPage(1);
    if (!data.meta.metadata && state.status?.llm) {
      api
        .metadata(id)
        .then((meta) => {
          if (state.doc?.id !== id) return;
          state.doc = meta;
          setTitle(meta);
          patchDoc(meta);
        })
        .catch(() => {});
    }
    if (!data.meta.category && state.status?.llm) watchCategory(id, 4);
  } catch (error) {
    toast(error.message, "error");
    location.hash = "#/";
  }
}

function watchCategory(id, tries) {
  categoryPoll = setTimeout(async () => {
    if (state.doc?.id !== id) return;
    await loadCatalog();
    const doc = catalog.docs.find((d) => d.id === id);
    if (state.doc?.id !== id) return;
    if (doc?.category) {
      state.doc = { ...state.doc, category: doc.category };
      setTitle(state.doc);
    } else if (tries > 1) watchCategory(id, tries - 1);
  }, 5000);
}

function showLibrary(categoryId = null) {
  clearTimeout(categoryPoll);
  viewer.closePdf();
  state.doc = null;
  state.layout = null;
  showView("library");
  sidebar.setRoute({ view: "library", categoryId });
  const name = categoryId === "unsorted" ? "À classer" : categoryById(categoryId)?.name;
  setCrumbs(categoryId ? [["Bibliothèque", "#/"], [name || "…"]] : [["Bibliothèque"]]);
  document.title = name ? `${name} | Hermione` : "Hermione";
  if (catalog.loaded) loadCatalog();
  renderLibrary({ categoryId, onOpen: (id) => (location.hash = `#/doc/${id}`), onUpload: () => fileInput.click() });
}

on("catalog-changed", () => {
  if (!library.hidden) {
    const categoryId = currentCategory();
    const name = categoryId === "unsorted" ? "À classer" : categoryById(categoryId)?.name;
    setCrumbs(categoryId ? [["Bibliothèque", "#/"], [name || "…"]] : [["Bibliothèque"]]);
    renderLibrary();
  } else if (state.doc) {
    const doc = catalog.docs.find((d) => d.id === state.doc.id);
    if (doc && doc.category !== state.doc.category) {
      state.doc = { ...state.doc, category: doc.category };
      setTitle(state.doc);
    }
  }
});

function currentCategory() {
  return location.hash.match(/^#\/cat\/([a-z0-9-]+)$/)?.[1] ?? null;
}

function route() {
  const match = location.hash.match(/^#\/doc\/([a-f0-9]+)$/);
  if (match) openDocument(match[1]);
  else showLibrary(currentCategory());
}

window.addEventListener("hashchange", route);
$("#btn-upload").addEventListener("click", () => fileInput.click());

async function upload(file) {
  if (!file) return;
  if (!file.name.toLowerCase().endsWith(".pdf")) return toast("Seuls les PDF sont acceptés.", "error");
  toast(`Import de ${file.name}…`);
  try {
    const meta = await api.upload(file);
    if (!meta.created) toast("Cet article est déjà dans ta bibliothèque.");
    patchDoc(meta);
    location.hash = `#/doc/${meta.id}`;
  } catch (error) {
    toast(error.message, "error");
  }
}

fileInput.addEventListener("change", () => {
  upload(fileInput.files[0]);
  fileInput.value = "";
});

let dragDepth = 0;
window.addEventListener("dragenter", (event) => {
  if (!event.dataTransfer?.types.includes("Files")) return;
  dragDepth += 1;
  dropHint.hidden = false;
});
window.addEventListener("dragleave", () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) dropHint.hidden = true;
});
window.addEventListener("dragover", (event) => event.preventDefault());
window.addEventListener("drop", (event) => {
  event.preventDefault();
  dragDepth = 0;
  dropHint.hidden = true;
  upload(event.dataTransfer?.files?.[0]);
});

const splitter = $("#splitter");
function setPanelWidth(width) {
  const clamped = Math.min(Math.max(width, 320), window.innerWidth * 0.6);
  panel.style.width = `${clamped}px`;
  return clamped;
}
try {
  const saved = Number(localStorage.getItem("panel-width"));
  if (saved) setPanelWidth(saved);
} catch {}

splitter.addEventListener("pointerdown", (event) => {
  splitter.setPointerCapture(event.pointerId);
  document.body.classList.add("is-resizing");
  const move = (e) => setPanelWidth(window.innerWidth - e.clientX);
  const up = () => {
    document.body.classList.remove("is-resizing");
    splitter.removeEventListener("pointermove", move);
    try {
      localStorage.setItem("panel-width", parseInt(panel.style.width, 10));
    } catch {}
  };
  splitter.addEventListener("pointermove", move);
  splitter.addEventListener("pointerup", up, { once: true });
});

splitter.addEventListener("keydown", (event) => {
  const step = event.key === "ArrowLeft" ? 24 : event.key === "ArrowRight" ? -24 : 0;
  if (step) setPanelWidth(panel.getBoundingClientRect().width + step);
});

let lastFallbackNotice = 0;
on("provider-used", (provider) => {
  if (provider === "Gemini" || Date.now() - lastFallbackNotice < 120000) return;
  lastFallbackNotice = Date.now();
  toast(`Gemini ne répond pas pour l'instant : ${provider} prend le relais.`);
});

async function loadStatus() {
  try {
    state.status = await api.status();
  } catch {
    state.status = null;
  }
  const s = state.status;
  const problems = [];
  if (!s) problems.push("serveur injoignable");
  else {
    if (!s.llm) problems.push("aucune clé d'IA dans .env");
    else if (!s.gemini) problems.push(`clé Gemini manquante, secours : ${s.fallbacks.join(", ")}`);
    if (!s.anytype.configured) problems.push("Anytype non configuré");
    else if (!s.anytype.reachable) problems.push("Anytype fermé");
  }
  statusDot.dataset.state = !s || !s.llm ? "error" : problems.length ? "warn" : "ok";
  const backup = s?.fallbacks?.length ? `, secours : ${s.fallbacks.join(", ")}` : ", aucun modèle de secours";
  statusDot.title = problems.length ? problems.join(" ; ") : `Gemini (${s.model}) et Anytype connectés${backup}`;
  statusDot.querySelector(".status-text").textContent = problems.length ? problems[0] : "Tout est connecté";
}

const html = document.documentElement;
const themeButtons = document.querySelectorAll("[data-theme-choice]");
const pdfButton = $("#pdf-toggle");

function remember(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

function syncThemeControls() {
  const dark = html.dataset.theme === "dark";
  for (const button of themeButtons) button.setAttribute("aria-pressed", button.dataset.themeChoice === html.dataset.theme);
  pdfButton.hidden = !dark;
  pdfButton.setAttribute("aria-pressed", html.dataset.pdf === "dark");
}

for (const button of themeButtons) {
  button.addEventListener("click", () => {
    html.dataset.theme = button.dataset.themeChoice;
    remember("theme", html.dataset.theme);
    syncThemeControls();
  });
}

pdfButton.addEventListener("click", () => {
  html.dataset.pdf = html.dataset.pdf === "dark" ? "light" : "dark";
  remember("pdf-theme", html.dataset.pdf);
  syncThemeControls();
});

syncThemeControls();
setPanel(panelOpen);
loadStatus();
route();
loadCatalog();
