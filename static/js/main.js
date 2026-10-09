import { api } from "./api.js";
import * as chat from "./chat.js";
import { renderLibrary } from "./library.js";
import * as quiz from "./quiz.js";
import * as sources from "./sources.js";
import { emit, on, resetDocument, state } from "./state.js";
import * as translation from "./translation.js";
import { toast } from "./ui.js";
import * as viewer from "./viewer.js";
import * as vocabulary from "./vocabulary.js";

const $ = (selector) => document.querySelector(selector);

const library = $("#library");
const reader = $("#reader");
const docTitle = $("#doc-title");
const fileInput = $("#file-input");
const paraMenu = $("#para-menu");
const selectMenu = $("#select-menu");
const zoomLabel = $("#zoom-value");
const statusDot = $("#status");
const panel = $("#panel");
const dropHint = $("#drop-hint");

let menuParagraph = null;
let menuSelection = null;
let activeTab = "translate";

function showTab(name) {
  activeTab = name;
  for (const tab of document.querySelectorAll(".tab")) {
    const selected = tab.dataset.tab === name;
    tab.setAttribute("aria-selected", selected);
    tab.tabIndex = selected ? 0 : -1;
  }
  for (const body of document.querySelectorAll(".tab-body")) body.hidden = body.id !== `tab-${name}`;
  if (name === "sources") sources.load();
  if (name === "chat") chat.focusInput();
  emit("tab-shown", name);
}

for (const tab of document.querySelectorAll(".tab")) {
  tab.addEventListener("click", () => showTab(tab.dataset.tab));
}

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
  if (state.translations[id]) {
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

function setTitle(meta) {
  const info = meta.metadata;
  docTitle.textContent = meta.title;
  docTitle.title = info?.authors?.length ? `${info.authors.join(", ")} (${info.year || "?"})` : meta.filename;
  document.title = `${meta.title} | Hermione`;
}

async function openDocument(id) {
  hideMenu();
  library.hidden = true;
  reader.hidden = false;
  docTitle.textContent = "Ouverture…";
  try {
    const data = await api.document(id);
    resetDocument(data);
    setTitle(data.meta);
    showTab("translate");
    translation.render();
    emit("document-open", data.meta);
    await viewer.openPdf(api.pdfUrl(id), data.layout);
    if (!data.meta.metadata && state.status?.gemini) {
      api
        .metadata(id)
        .then((meta) => {
          if (state.doc?.id !== id) return;
          state.doc = meta;
          setTitle(meta);
        })
        .catch(() => {});
    }
  } catch (error) {
    toast(error.message, "error");
    location.hash = "#/";
  }
}

function showLibrary() {
  viewer.closePdf();
  state.doc = null;
  state.layout = null;
  reader.hidden = true;
  library.hidden = false;
  docTitle.textContent = "";
  document.title = "Hermione";
  renderLibrary({ onOpen: (id) => (location.hash = `#/doc/${id}`), onUpload: () => fileInput.click() });
}

function route() {
  const match = location.hash.match(/^#\/doc\/([a-f0-9]+)$/);
  if (match) openDocument(match[1]);
  else showLibrary();
}

window.addEventListener("hashchange", route);
$("#btn-library").addEventListener("click", () => (location.hash = "#/"));
$("#btn-upload").addEventListener("click", () => fileInput.click());

async function upload(file) {
  if (!file) return;
  if (!file.name.toLowerCase().endsWith(".pdf")) return toast("Seuls les PDF sont acceptés.", "error");
  toast(`Import de ${file.name}…`);
  try {
    const meta = await api.upload(file);
    if (!meta.created) toast("Cet article est déjà dans ta bibliothèque.");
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
  const clamped = Math.min(Math.max(width, 320), window.innerWidth * 0.65);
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
    if (!s.gemini) problems.push("clé Gemini manquante dans .env");
    if (!s.anytype.configured) problems.push("Anytype non configuré");
    else if (!s.anytype.reachable) problems.push("Anytype fermé");
  }
  statusDot.dataset.state = !s || !s.gemini ? "error" : problems.length ? "warn" : "ok";
  statusDot.title = problems.length ? problems.join(", ") : `Gemini (${s.model}) et Anytype connectés`;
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
loadStatus();
route();
