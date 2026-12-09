import { api } from "./api.js";
import { catalog, categoryById, docsIn, loadCatalog, moveDoc, recentDocs } from "./catalog.js";
import { on } from "./state.js";
import { el, toast } from "./ui.js";

const $ = (selector) => document.querySelector(selector);

const html = document.documentElement;
const categoryNav = $("#category-nav");
const recentNav = $("#recent-nav");
const recentSection = $("#recents-section");
const countAll = $("#count-all");
const form = $("#new-category");
const input = form.elements.name;

let current = { view: null, categoryId: null, docId: null };

function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "icon");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
}

function navLink({ href, iconName, label, count, active, dropId, title }) {
  const link = el(
    "a",
    { href, class: "nav-item", title: title || label, "aria-current": active ? "page" : null },
    icon(iconName),
    el("span", { class: "label" }, label),
    count !== undefined ? el("span", { class: "nav-count" }, count || "") : null,
  );
  if (dropId !== undefined) makeDropTarget(link, dropId);
  return link;
}

function makeDropTarget(node, categoryId) {
  node.addEventListener("dragover", (event) => {
    if (!event.dataTransfer.types.includes("application/x-hermione-doc")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    node.classList.add("is-drop");
  });
  node.addEventListener("dragleave", () => node.classList.remove("is-drop"));
  node.addEventListener("drop", async (event) => {
    const docId = event.dataTransfer.getData("application/x-hermione-doc");
    node.classList.remove("is-drop");
    if (!docId) return;
    event.preventDefault();
    event.stopPropagation();
    try {
      await moveDoc(docId, categoryId);
      const target = categoryId ? categoryById(categoryId)?.name : "À classer";
      toast(`Article rangé dans « ${target} »`);
    } catch (error) {
      toast(error.message, "error");
    }
  });
}

export function render() {
  countAll.textContent = catalog.docs.length || "";
  for (const link of document.querySelectorAll(".nav-item[data-route]")) {
    const active = link.dataset.route === current.view && (current.view !== "library" || !current.categoryId);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }

  const openCategory = current.view === "reader" ? catalog.docs.find((d) => d.id === current.docId)?.category : current.categoryId;
  const links = catalog.categories.map((category) =>
    navLink({
      href: `#/cat/${category.id}`,
      iconName: "folder",
      label: category.name,
      count: docsIn(category.id).length,
      active: openCategory === category.id,
      dropId: category.id,
    }),
  );
  const unsorted = docsIn("unsorted").length;
  if (unsorted || current.categoryId === "unsorted") {
    links.push(
      navLink({ href: "#/cat/unsorted", iconName: "inbox", label: "À classer", count: unsorted, active: current.categoryId === "unsorted", dropId: null }),
    );
  }
  if (!catalog.categories.length) links.unshift(el("p", { class: "side-hint label" }, "Aucune catégorie : crée la première avec le « + »."));
  categoryNav.replaceChildren(...links);

  const recents = recentDocs();
  recentSection.hidden = !recents.length;
  recentNav.replaceChildren(
    ...recents.map((doc) =>
      navLink({ href: `#/doc/${doc.id}`, iconName: "clock", label: doc.title, active: current.docId === doc.id, title: doc.title }),
    ),
  );
}

function railKey() {
  return current.view === "reader" ? "sidebar-reader" : "sidebar";
}

function preferredRail() {
  try {
    const saved = localStorage.getItem(railKey());
    return saved ? saved === "rail" : current.view === "reader";
  } catch {
    return current.view === "reader";
  }
}

export function setRoute(route) {
  const viewChanged = route.view !== current.view;
  current = route;
  if (viewChanged) setRail(preferredRail(), false);
  document.getElementById("tools").hidden = route.view !== "reader";
  render();
}

on("catalog-changed", render);

$("#btn-new-category").addEventListener("click", () => {
  if (html.dataset.sidebar === "rail") setRail(false);
  form.hidden = !form.hidden;
  if (!form.hidden) input.focus();
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = input.value.trim();
  if (!name) return;
  try {
    const category = await api.createCategory(name);
    input.value = "";
    form.hidden = true;
    await loadCatalog();
    location.hash = `#/cat/${category.id}`;
  } catch (error) {
    toast(error.message, "error");
  }
});

input.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    input.value = "";
    form.hidden = true;
  }
});

function setRail(rail, persist = true) {
  if (rail) html.dataset.sidebar = "rail";
  else delete html.dataset.sidebar;
  const button = $("#btn-rail");
  const label = rail ? "Déplier le menu" : "Réduire le menu";
  button.title = label;
  button.setAttribute("aria-label", label);
  if (persist) {
    try {
      localStorage.setItem(railKey(), rail ? "rail" : "open");
    } catch {}
  }
  setTimeout(() => window.dispatchEvent(new Event("resize")), 260);
}

$("#btn-rail").addEventListener("click", () => setRail(html.dataset.sidebar !== "rail"));
setRail(html.dataset.sidebar === "rail", false);
