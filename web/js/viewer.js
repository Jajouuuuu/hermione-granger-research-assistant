import { openDocument, pdfjsLib } from "./pdf/pdfjs.js";
import { emit, state } from "./state.js";
import { colorOf, el } from "./ui.js";

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;
const HIT_MARGIN = 0.004;
const INTERACTIVE = new Set(["body", "heading", "caption", "reference"]);

const container = document.getElementById("viewer");
let pdf = null;
let pages = [];
let zoom = 1;
let observer = null;
let session = 0;
let paragraphsByPage = new Map();
let hovered = null;
let pointerStart = null;
const visible = new Set();

function boxStyle([x0, y0, x1, y1]) {
  return `left:${x0 * 100}%;top:${y0 * 100}%;width:${(x1 - x0) * 100}%;height:${(y1 - y0) * 100}%`;
}

function paragraphNode(paragraph) {
  const node = el("div", {
    class: `para kind-${paragraph.kind} c-${colorOf(paragraph)}`,
    style: boxStyle(paragraph.box),
    dataset: { id: paragraph.id },
  });
  if (state.translations[paragraph.id]) node.classList.add("is-translated");
  return node;
}

function sizePage(entry) {
  entry.node.style.width = `${entry.width * zoom}px`;
  entry.node.style.height = `${entry.height * zoom}px`;
}

async function renderTextLayer(entry) {
  const viewport = entry.page.getViewport({ scale: zoom });
  if (entry.textLayer) {
    if (entry.textReady) entry.textLayer.update({ viewport });
    return;
  }
  const div = el("div", { class: "textLayer" });
  entry.node.querySelector(".page-number").before(div);
  entry.textLayer = new pdfjsLib.TextLayer({ textContentSource: entry.page.streamTextContent(), container: div, viewport });
  try {
    await entry.textLayer.render();
    entry.textReady = true;
    if (viewport.scale !== zoom) entry.textLayer.update({ viewport: entry.page.getViewport({ scale: zoom }) });
  } catch {
    div.remove();
    entry.textLayer = null;
  }
}

async function renderPage(entry) {
  if (entry.renderedZoom === zoom || entry.rendering) return;
  entry.rendering = true;
  const target = zoom;
  const ratio = window.devicePixelRatio || 1;
  const viewport = entry.page.getViewport({ scale: target * ratio });
  const canvas = el("canvas", { width: Math.floor(viewport.width), height: Math.floor(viewport.height) });
  try {
    await entry.page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
    entry.canvas.replaceWith(canvas);
    entry.canvas = canvas;
    entry.renderedZoom = target;
    renderTextLayer(entry);
  } finally {
    entry.rendering = false;
  }
  if (target !== zoom && visible.has(entry.number)) renderPage(entry);
}

function trackCurrentPage() {
  const top = container.scrollTop + container.clientHeight * 0.35;
  let current = 1;
  for (const entry of pages) {
    if (entry.node.offsetTop <= top) current = entry.number;
    else break;
  }
  if (current !== state.currentPage) {
    state.currentPage = current;
    emit("page-change", current);
  }
}

export function annotating() {
  return container.dataset.mode && container.dataset.mode !== "select";
}

function inside(box, x, y, margin = HIT_MARGIN) {
  return x >= box[0] - margin && x <= box[2] + margin && y >= box[1] - margin && y <= box[3] + margin;
}

export function pagePoint(pageNode, clientX, clientY) {
  const rect = pageNode.getBoundingClientRect();
  return { page: Number(pageNode.dataset.page), x: (clientX - rect.left) / rect.width, y: (clientY - rect.top) / rect.height };
}

function paragraphAt({ page, x, y }) {
  const candidates = paragraphsByPage.get(page) || [];
  const hit = candidates.find((p) => inside(p.box, x, y));
  if (hit) return hit;
  let best = null;
  let distance = 0.03;
  for (const p of candidates) {
    const dx = Math.max(p.box[0] - x, 0, x - p.box[2]);
    const dy = Math.max(p.box[1] - y, 0, y - p.box[3]);
    const d = Math.hypot(dx, dy);
    if (d < distance) [best, distance] = [p, d];
  }
  return best;
}

function vocabAt({ page, x, y }) {
  for (const entry of state.vocabulary) {
    if (entry.marks.some((m) => m.page === page && inside(m.box, x, y, 0))) return entry;
  }
  return null;
}

function setHovered(id) {
  if (id === hovered) return;
  if (hovered) {
    paraNode(hovered)?.classList.remove("is-hover");
    emit("para-hover", { id: hovered, on: false });
  }
  hovered = id;
  container.classList.toggle("is-pointing", Boolean(id));
  if (id) {
    paraNode(id)?.classList.add("is-hover");
    emit("para-hover", { id, on: true });
  }
}

let scrollFrame = 0;
container.addEventListener("scroll", () => {
  cancelAnimationFrame(scrollFrame);
  scrollFrame = requestAnimationFrame(trackCurrentPage);
});

let moveFrame = 0;
container.addEventListener("mousemove", (event) => {
  cancelAnimationFrame(moveFrame);
  moveFrame = requestAnimationFrame(() => {
    const pageNode = event.target.closest?.(".page");
    if (!pageNode || event.buttons || annotating()) return setHovered(null);
    setHovered(paragraphAt(pagePoint(pageNode, event.clientX, event.clientY))?.id ?? null);
  });
});

container.addEventListener("mouseleave", () => setHovered(null));

container.addEventListener("pointerdown", (event) => {
  pointerStart = { x: event.clientX, y: event.clientY };
});

container.addEventListener("mouseup", (event) => {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !container.contains(selection.anchorNode)) return;
  const text = selection.toString().trim();
  if (!text) return;
  const range = selection.getRangeAt(0);
  const rect = [...range.getClientRects()].find((r) => r.width > 0) || range.getBoundingClientRect();
  const startNode = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
  const pageNode = startNode?.closest(".page");
  if (!pageNode) return;
  const paragraph = paragraphAt(pagePoint(pageNode, rect.left + rect.width / 2, rect.top + rect.height / 2));
  emit("text-select", { side: "source", text, paragraphId: paragraph?.id ?? null, x: event.clientX, y: event.clientY, range: range.cloneRange(), page: Number(pageNode.dataset.page) });
});

container.addEventListener("click", (event) => {
  const selection = window.getSelection();
  if (selection && !selection.isCollapsed) return;
  if (pointerStart && Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) > 4) return;
  const pageNode = event.target.closest(".page");
  if (!pageNode || annotating() || event.target.closest(".annot")) return;
  const point = pagePoint(pageNode, event.clientX, event.clientY);
  const word = vocabAt(point);
  if (word) return emit("vocab-click", word.id);
  const paragraph = paragraphAt(point);
  if (paragraph) emit("para-click", { id: paragraph.id, x: event.clientX, y: event.clientY });
});

export function closePdf() {
  session += 1;
  observer?.disconnect();
  visible.clear();
  pdf?.destroy();
  pdf = null;
  pages = [];
  hovered = null;
  paragraphsByPage = new Map();
  container.replaceChildren();
}

export function getPdfDocument() {
  return pdf;
}

export function pageNodes() {
  return pages.map((p) => p.node);
}

export async function openPdf(blob, layout) {
  closePdf();
  const current = session;
  const loaded = await openDocument(blob);
  if (current !== session) return loaded.destroy();
  pdf = loaded;

  const first = await pdf.getPage(1);
  const base = first.getViewport({ scale: 1 });
  zoom = Math.min(Math.max((container.clientWidth - 64) / base.width, MIN_ZOOM), 1.3);
  container.style.setProperty("--scale-factor", zoom);

  for (const paragraph of layout.paragraphs) {
    if (!INTERACTIVE.has(paragraph.kind)) continue;
    if (!paragraphsByPage.has(paragraph.page)) paragraphsByPage.set(paragraph.page, []);
    paragraphsByPage.get(paragraph.page).push(paragraph);
  }

  observer = new IntersectionObserver(
    (entries) => {
      for (const item of entries) {
        const number = Number(item.target.dataset.page);
        if (item.isIntersecting) {
          visible.add(number);
          renderPage(pages[number - 1]);
        } else {
          visible.delete(number);
        }
      }
    },
    { root: container, rootMargin: "900px 0px" },
  );

  for (let number = 1; number <= pdf.numPages; number += 1) {
    const page = number === 1 ? first : await pdf.getPage(number);
    if (current !== session) return;
    const viewport = page.getViewport({ scale: 1 });
    const canvas = el("canvas");
    const node = el(
      "div",
      { class: "page", dataset: { page: number }, "aria-label": `Page ${number}` },
      canvas,
      el("div", { class: "overlay" }, (paragraphsByPage.get(number) || []).map(paragraphNode)),
      el("div", { class: "marks" }),
      el("div", { class: "annots" }),
      el("span", { class: "page-number" }, number),
    );
    const entry = { number, page, node, canvas, width: viewport.width, height: viewport.height, renderedZoom: null };
    sizePage(entry);
    pages.push(entry);
    container.append(node);
    observer.observe(node);
  }
  renderMarks();
  emit("zoom-change", zoom);
  emit("pdf-ready", pages.length);
}

export function setZoom(value) {
  if (!pages.length) return;
  const next = Math.min(Math.max(value, MIN_ZOOM), MAX_ZOOM);
  const anchor = container.scrollTop / Math.max(container.scrollHeight, 1);
  zoom = next;
  container.style.setProperty("--scale-factor", zoom);
  pages.forEach(sizePage);
  container.scrollTop = anchor * container.scrollHeight;
  for (const entry of pages) if (entry.textReady) entry.textLayer.update({ viewport: entry.page.getViewport({ scale: zoom }) });
  for (const number of visible) renderPage(pages[number - 1]);
  emit("zoom-change", zoom);
}

export function fitWidth() {
  if (!pages.length) return;
  setZoom(Math.min((container.clientWidth - 64) / pages[0].width, 1.6));
}

export function pageCount() {
  return pages.length;
}

export function getZoom() {
  return zoom;
}

function paraNode(id) {
  return container.querySelector(`.para[data-id="${CSS.escape(id)}"]`);
}

export function resetTranslated(ids) {
  for (const node of container.querySelectorAll(".para.is-translated")) node.classList.remove("is-translated");
  markTranslated(ids);
}

export function markTranslated(ids) {
  for (const id of ids) paraNode(id)?.classList.add("is-translated");
}

export function highlight(id, on) {
  paraNode(id)?.classList.toggle("is-active", on);
}

function restartAnimation(node, className) {
  node.classList.remove(className);
  void node.offsetWidth;
  node.classList.add(className);
}

export function flash(id) {
  const node = paraNode(id);
  if (node) restartAnimation(node, "is-flash");
}

export function scrollToBox(pageNumber, box) {
  const entry = pages[pageNumber - 1];
  if (!entry) return;
  const top = entry.node.offsetTop + box[1] * entry.node.offsetHeight - container.clientHeight * 0.3;
  container.scrollTo({ top, behavior: "smooth" });
}

export function scrollToParagraph(id) {
  const paragraph = state.paragraphs.get(id);
  if (!paragraph) return;
  scrollToBox(paragraph.page, paragraph.box);
  flash(id);
}

export function scrollToPage(number) {
  const entry = pages[number - 1];
  if (entry) container.scrollTo({ top: entry.node.offsetTop - 16, behavior: "smooth" });
}

export function renderMarks() {
  for (const entry of pages) entry.node.querySelector(".marks").replaceChildren();
  for (const word of state.vocabulary) {
    for (const mark of word.marks) {
      const layer = pages[mark.page - 1]?.node.querySelector(".marks");
      layer?.append(
        el("div", {
          class: `vmark domain-${word.domain}${mark.primary ? " is-primary" : ""}`,
          style: boxStyle(mark.box),
          dataset: { vocab: word.id },
        }),
      );
    }
  }
}

export function highlightVocab(id, on) {
  for (const node of container.querySelectorAll(`.vmark[data-vocab="${CSS.escape(id)}"]`)) node.classList.toggle("is-active", on);
}

export function flashVocab(id) {
  for (const node of container.querySelectorAll(`.vmark[data-vocab="${CSS.escape(id)}"]`)) restartAnimation(node, "is-flash");
}

export function scrollToVocab(id) {
  const word = state.vocabulary.find((w) => w.id === id);
  if (!word) return;
  const mark = word.marks.find((m) => m.primary) || word.marks[0];
  if (mark) scrollToBox(mark.page, mark.box);
  else scrollToParagraph(word.paragraph_id);
  for (const node of container.querySelectorAll(`.vmark[data-vocab="${CSS.escape(id)}"]`)) restartAnimation(node, "is-flash");
}
