import { marked } from "../vendor/marked.esm.js";
import DOMPurify from "../vendor/purify.es.mjs";

marked.setOptions({ breaks: true, gfm: true });

export const PALETTE = ["amber", "sky", "sage", "coral", "lilac", "teal", "rose", "ochre"];

export function colorOf(paragraph) {
  return PALETTE[paragraph.index % PALETTE.length];
}

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key === "html") node.innerHTML = value;
    else node.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function markdown(text) {
  const withPages = text.replace(/\[(p\.|pp?\.)\s?(\d+)(?:\s?[-–]\s?(\d+))?\]/gi, (match, _p, page) => {
    return `<a href="#" class="page-link" data-page="${page}">${match.slice(1, -1)}</a>`;
  });
  return DOMPurify.sanitize(marked.parse(withPages), { ADD_ATTR: ["data-page"] });
}

export function toast(message, kind = "info") {
  const host = document.getElementById("toasts");
  const node = el("div", { class: `toast toast-${kind}`, role: "status" }, message);
  host.append(node);
  setTimeout(() => node.classList.add("is-leaving"), 4200);
  setTimeout(() => node.remove(), 4600);
}

export function spinner(label) {
  return el("div", { class: "loading" }, el("span", { class: "loading-dot" }), label);
}

export function formatDate(iso) {
  return new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
}

export function setBusy(button, busy, label) {
  if (busy) {
    button.dataset.label = button.textContent;
    button.textContent = label;
    button.disabled = true;
  } else {
    button.textContent = button.dataset.label || button.textContent;
    button.disabled = false;
  }
}

export function portrait(size = "") {
  return el("img", { class: `portrait ${size}`.trim(), src: "/hermione.jpg", alt: "", onerror: (event) => event.target.remove() });
}
