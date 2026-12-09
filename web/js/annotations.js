import { api } from "./api.js";
import { emit, on, state } from "./state.js";
import { el, toast } from "./ui.js";
import * as viewer from "./viewer.js";

export const COLORS = {
  yellow: "Jaune",
  green: "Vert",
  blue: "Bleu",
  pink: "Rose",
  orange: "Orange",
  red: "Rouge",
};

const container = document.getElementById("viewer");
const tools = document.getElementById("annot-tools");
const palette = document.getElementById("annot-colors");
const popover = el("div", { class: "annot-pop", hidden: true, role: "dialog", "aria-label": "Annotation" });
document.body.append(popover);

let mode = "select";
let color = readColor();
let stroke = null;

function readColor() {
  try {
    return localStorage.getItem("annot-color") || "yellow";
  } catch {
    return "yellow";
  }
}

for (const [key, label] of Object.entries(COLORS)) {
  palette.append(
    el("button", {
      type: "button",
      class: `swatch c-${key}`,
      role: "radio",
      title: label,
      "aria-label": label,
      "aria-checked": key === color,
      dataset: { color: key },
    }),
  );
}

palette.addEventListener("click", (event) => {
  const button = event.target.closest("[data-color]");
  if (!button) return;
  color = button.dataset.color;
  try {
    localStorage.setItem("annot-color", color);
  } catch {}
  for (const b of palette.children) b.setAttribute("aria-checked", b.dataset.color === color);
});

export function setMode(next) {
  mode = next;
  container.dataset.mode = next;
  for (const button of tools.querySelectorAll("[data-mode]")) button.setAttribute("aria-pressed", button.dataset.mode === next);
  for (const layer of container.querySelectorAll(".annots")) layer.classList.toggle("is-capturing", next === "text" || next === "ink");
  closePopover();
  if (next !== "select") window.getSelection()?.removeAllRanges();
}

tools.addEventListener("click", (event) => {
  const button = event.target.closest("[data-mode]");
  if (button) setMode(button.dataset.mode === mode && mode !== "select" ? "select" : button.dataset.mode);
});

document.addEventListener("keydown", (event) => {
  if (event.target.closest?.("input, textarea, [contenteditable='true']") || document.body.dataset.view !== "reader") return;
  const keys = { v: "select", h: "highlight", t: "text", d: "ink", e: "erase" };
  if (keys[event.key] && !event.ctrlKey && !event.metaKey && !event.altKey) setMode(keys[event.key]);
  if (event.key === "Escape" && mode !== "select") setMode("select");
});

function layer(page) {
  return viewer.pageNodes()[page - 1]?.querySelector(".annots");
}

function boxStyle([x0, y0, x1, y1]) {
  return `left:${x0 * 100}%;top:${y0 * 100}%;width:${(x1 - x0) * 100}%;height:${(y1 - y0) * 100}%`;
}

function inkSvg(page) {
  const target = layer(page);
  if (!target) return null;
  let svg = target.querySelector("svg.ink");
  if (!svg) {
    const node = viewer.pageNodes()[page - 1];
    const ratio = node.offsetHeight / Math.max(node.offsetWidth, 1);
    svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "ink");
    svg.setAttribute("viewBox", `0 0 1000 ${Math.round(1000 * ratio)}`);
    svg.setAttribute("preserveAspectRatio", "none");
    svg.dataset.ratio = ratio;
    target.prepend(svg);
  }
  return svg;
}

function pathData(points, ratio) {
  if (!points.length) return "";
  const h = 1000 * ratio;
  const [first, ...rest] = points;
  let d = `M${(first[0] * 1000).toFixed(1)} ${(first[1] * h).toFixed(1)}`;
  if (!rest.length) d += ` l0.1 0`;
  for (const [x, y] of rest) d += ` L${(x * 1000).toFixed(1)} ${(y * h).toFixed(1)}`;
  return d;
}

function renderOne(annotation) {
  const target = layer(annotation.page);
  if (!target) return;
  if (annotation.type === "highlight") {
    const group = el("div", { class: `annot hl c-${annotation.color}${annotation.note ? " has-note" : ""}`, dataset: { id: annotation.id }, title: annotation.note || "" });
    for (const rect of annotation.rects) group.append(el("div", { class: "hl-rect", style: boxStyle(rect) }));
    if (annotation.note) {
      const last = annotation.rects[annotation.rects.length - 1];
      group.append(el("span", { class: "hl-pin", style: `left:${last[2] * 100}%;top:${last[1] * 100}%` }));
    }
    target.append(group);
  } else if (annotation.type === "text") {
    const box = el("div", {
      class: `annot tbox c-${annotation.color}`,
      dataset: { id: annotation.id },
      style: `left:${annotation.x * 100}%;top:${annotation.y * 100}%;width:${(annotation.w || 0.3) * 100}%`,
    });
    box.textContent = annotation.text || "";
    target.append(box);
  } else if (annotation.type === "ink") {
    const svg = inkSvg(annotation.page);
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", pathData(annotation.points, Number(svg.dataset.ratio)));
    path.setAttribute("class", `annot ink-path c-${annotation.color}`);
    path.setAttribute("stroke-width", String((annotation.width || 0.0025) * 1000));
    path.dataset.id = annotation.id;
    svg.append(path);
  }
}

export function render() {
  for (const node of container.querySelectorAll(".annots")) {
    node.replaceChildren();
    node.classList.toggle("is-capturing", mode === "text" || mode === "ink");
  }
  for (const annotation of state.annotations) renderOne(annotation);
}

function changed() {
  render();
  emit("annotations-changed");
}

async function save(annotation) {
  const docId = state.doc.id;
  try {
    const saved = await api.addAnnotation(docId, annotation);
    if (state.doc?.id !== docId) return null;
    state.annotations.push(saved);
    changed();
    return saved;
  } catch (error) {
    toast(error.message, "error");
    return null;
  }
}

export async function update(id, changes) {
  const annotation = state.annotations.find((a) => a.id === id);
  if (!annotation) return;
  Object.assign(annotation, changes);
  changed();
  try {
    await api.updateAnnotation(state.doc.id, id, changes);
  } catch (error) {
    toast(error.message, "error");
  }
}

export async function remove(id) {
  state.annotations = state.annotations.filter((a) => a.id !== id);
  closePopover();
  changed();
  try {
    await api.removeAnnotation(state.doc.id, id);
  } catch (error) {
    toast(error.message, "error");
  }
}

function rangeRects(range) {
  const byPage = new Map();
  for (const rect of range.getClientRects()) {
    if (rect.width < 1 || rect.height < 1) continue;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const pageNode = viewer.pageNodes().find((node) => {
      const r = node.getBoundingClientRect();
      return cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom;
    });
    if (!pageNode) continue;
    const r = pageNode.getBoundingClientRect();
    const page = Number(pageNode.dataset.page);
    const box = [(rect.left - r.left) / r.width, (rect.top - r.top) / r.height, (rect.right - r.left) / r.width, (rect.bottom - r.top) / r.height];
    if (!byPage.has(page)) byPage.set(page, []);
    const list = byPage.get(page);
    const same = list.find((b) => Math.abs(b[1] - box[1]) < 0.004 && Math.abs(b[3] - box[3]) < 0.004 && box[0] - b[2] < 0.01);
    if (same) {
      same[0] = Math.min(same[0], box[0]);
      same[2] = Math.max(same[2], box[2]);
    } else list.push(box);
  }
  return byPage;
}

export async function highlightSelection(selection, { withNote = false } = {}) {
  if (!selection?.range || !state.doc) return null;
  const byPage = rangeRects(selection.range);
  window.getSelection()?.removeAllRanges();
  let first = null;
  for (const [page, rects] of byPage) {
    const round = (v) => Math.round(Math.min(Math.max(v, 0), 1) * 1e5) / 1e5;
    const saved = await save({ type: "highlight", page, rects: rects.map((r) => r.map(round)), color, text: selection.text, note: "" });
    first ||= saved;
  }
  if (first && withNote) openPopover(first.id, true);
  return first;
}

function eventPoint(event) {
  const pageNode = event.target.closest(".page");
  if (!pageNode) return null;
  return viewer.pagePoint(pageNode, event.clientX, event.clientY);
}

container.addEventListener("pointerdown", (event) => {
  if (mode === "ink" && event.button === 0) {
    const point = eventPoint(event);
    if (!point) return;
    event.preventDefault();
    container.setPointerCapture(event.pointerId);
    const svg = inkSvg(point.page);
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("class", `annot ink-path c-${color} is-drawing`);
    const width = event.pointerType === "pen" && event.pressure ? 0.0015 + event.pressure * 0.002 : 0.0025;
    path.setAttribute("stroke-width", String(width * 1000));
    svg.append(path);
    stroke = { page: point.page, node: viewer.pageNodes()[point.page - 1], points: [[point.x, point.y]], path, ratio: Number(svg.dataset.ratio), width };
    path.setAttribute("d", pathData(stroke.points, stroke.ratio));
  }
});

container.addEventListener("pointermove", (event) => {
  if (!stroke) return;
  const r = stroke.node.getBoundingClientRect();
  const x = Math.min(Math.max((event.clientX - r.left) / r.width, 0), 1);
  const y = Math.min(Math.max((event.clientY - r.top) / r.height, 0), 1);
  const [lx, ly] = stroke.points[stroke.points.length - 1];
  if (Math.hypot((x - lx) * r.width, (y - ly) * r.height) < 1.5) return;
  stroke.points.push([x, y]);
  stroke.path.setAttribute("d", pathData(stroke.points, stroke.ratio));
});

async function endStroke() {
  if (!stroke) return;
  const current = stroke;
  stroke = null;
  current.path.remove();
  const round = (v) => Math.round(v * 1e4) / 1e4;
  await save({ type: "ink", page: current.page, color, width: current.width, points: current.points.map(([x, y]) => [round(x), round(y)]) });
}

container.addEventListener("pointerup", endStroke);
container.addEventListener("pointercancel", endStroke);

container.addEventListener("click", async (event) => {
  const target = event.target.closest(".annot");
  if (mode === "erase") {
    if (target) remove(target.dataset.id);
    return;
  }
  if (mode === "text") {
    if (target?.classList.contains("tbox")) return editText(target);
    const point = eventPoint(event);
    if (!point) return;
    const saved = await save({ type: "text", page: point.page, x: Math.min(point.x, 0.8), y: point.y, w: 0.28, color, text: "" });
    if (saved) editText(layer(saved.page)?.querySelector(`.tbox[data-id="${saved.id}"]`));
    return;
  }
  if (mode === "select" && target) {
    event.stopPropagation();
    if (target.classList.contains("hl")) openPopover(target.dataset.id);
    else if (target.classList.contains("tbox")) editText(target);
  }
});

function editText(node) {
  if (!node || node.isContentEditable) return;
  const id = node.dataset.id;
  node.contentEditable = "true";
  node.classList.add("is-editing");
  node.focus();
  const range = document.createRange();
  range.selectNodeContents(node);
  range.collapse(false);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  node.addEventListener(
    "blur",
    () => {
      node.contentEditable = "false";
      node.classList.remove("is-editing");
      const text = node.innerText.trim();
      if (!text) remove(id);
      else if (text !== state.annotations.find((a) => a.id === id)?.text) update(id, { text });
    },
    { once: true },
  );
  node.addEventListener("keydown", (event) => {
    if (event.key === "Escape") node.blur();
    event.stopPropagation();
  });
}

function closePopover() {
  popover.hidden = true;
  popover.replaceChildren();
  container.querySelector(".annot.hl.is-open")?.classList.remove("is-open");
}

export function openPopover(id, focusNote = false) {
  const annotation = state.annotations.find((a) => a.id === id);
  const node = container.querySelector(`.annot.hl[data-id="${CSS.escape(id)}"]`);
  if (!annotation || !node) return;
  closePopover();
  node.classList.add("is-open");
  const note = el("textarea", { class: "input", rows: 3, placeholder: "Ajoute une note à ce passage…" }, annotation.note || "");
  const swatches = el(
    "div",
    { class: "annot-colors" },
    Object.entries(COLORS)
      .filter(([key]) => key !== "red")
      .map(([key, label]) =>
        el("button", { type: "button", class: `swatch c-${key}`, title: label, "aria-label": label, "aria-checked": key === annotation.color, onclick: () => update(id, { color: key }).then(() => openPopover(id)) }),
      ),
  );
  popover.append(
    el("p", { class: "annot-pop-quote" }, `« ${annotation.text.slice(0, 180)}${annotation.text.length > 180 ? "…" : ""} »`),
    note,
    el(
      "div",
      { class: "annot-pop-actions" },
      swatches,
      el("button", { class: "link", type: "button", onclick: () => emit("ask-about", { text: annotation.text, page: annotation.page }) }, "Demander"),
      el("button", { class: "link danger", type: "button", onclick: () => remove(id) }, "Supprimer"),
    ),
  );
  let timer = 0;
  note.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => update(id, { note: note.value.trim() }), 500);
  });
  note.addEventListener("blur", () => {
    clearTimeout(timer);
    if (note.value.trim() !== (annotation.note || "")) update(id, { note: note.value.trim() });
  });
  popover.hidden = false;
  const rects = [...node.querySelectorAll(".hl-rect")].map((r) => r.getBoundingClientRect());
  const rect = rects.length
    ? { left: Math.min(...rects.map((r) => r.left)), top: Math.min(...rects.map((r) => r.top)), bottom: Math.max(...rects.map((r) => r.bottom)) }
    : node.getBoundingClientRect();
  const pop = popover.getBoundingClientRect();
  popover.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - pop.width - 12))}px`;
  const below = rect.bottom + 8;
  popover.style.top = `${below + pop.height > window.innerHeight - 8 ? Math.max(8, rect.top - pop.height - 8) : below}px`;
  if (focusNote) note.focus();
}

document.addEventListener("pointerdown", (event) => {
  if (!popover.hidden && !popover.contains(event.target) && !event.target.closest(".annot.hl")) closePopover();
});

container.addEventListener("scroll", () => !popover.hidden && closePopover(), { passive: true });

export function scrollTo(annotation) {
  const box =
    annotation.type === "highlight"
      ? annotation.rects[0]
      : annotation.type === "text"
        ? [annotation.x, annotation.y, annotation.x + 0.1, annotation.y + 0.02]
        : [annotation.points[0][0], annotation.points[0][1], annotation.points[0][0], annotation.points[0][1]];
  viewer.scrollToBox(annotation.page, box);
  setTimeout(() => {
    const node = container.querySelector(`.annot[data-id="${CSS.escape(annotation.id)}"]`);
    if (!node) return;
    node.classList.remove("is-flash");
    void node.getBoundingClientRect();
    node.classList.add("is-flash");
  }, 350);
}

export function currentMode() {
  return mode;
}

on("pdf-ready", render);
on("zoom-change", () => {
  for (const svg of container.querySelectorAll("svg.ink")) svg.remove();
  render();
});
on("document-open", async (meta) => {
  setMode("select");
  state.annotations = [];
  try {
    const list = await api.annotations(meta.id);
    if (state.doc?.id !== meta.id) return;
    state.annotations = list;
    render();
    emit("annotations-changed");
  } catch (error) {
    toast(error.message, "error");
  }
});
