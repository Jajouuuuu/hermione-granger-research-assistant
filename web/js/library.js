import { api } from "./api.js";
import { catalog, categoryById, categoryOf, docsIn, loadCatalog, moveDoc } from "./catalog.js";
import { state } from "./state.js";
import { el, formatDate, portrait, setBusy, spinner, toast } from "./ui.js";

const root = document.getElementById("library");

let query = "";
let options = {};

function fold(text) {
  return (text || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

function matches(doc) {
  if (!query) return true;
  const info = doc.metadata || {};
  const haystack = fold([doc.title, doc.filename, info.journal, info.year, ...(info.authors || [])].join(" "));
  return fold(query)
    .split(/\s+/)
    .every((word) => haystack.includes(word));
}

function citation(doc) {
  const info = doc.metadata;
  if (!info) return [doc.filename];
  const authors = info.authors || [];
  const who = authors.length > 2 ? `${authors[0]} et al.` : authors.join(" et ");
  return [who, info.journal ? el("em", {}, info.journal) : null].filter(Boolean).flatMap((part, i) => (i ? [", ", part] : [part]));
}

function categorySelect(doc) {
  const select = el(
    "select",
    { class: "entry-category", "aria-label": "Catégorie", title: "Changer de catégorie" },
    el("option", { value: "" }, "À classer"),
    catalog.categories.map((c) => el("option", { value: c.id, selected: c.id === doc.category }, c.name)),
  );
  if (!categoryOf(doc)) select.value = "";
  select.addEventListener("click", (event) => event.stopPropagation());
  select.addEventListener("keydown", (event) => event.stopPropagation());
  select.addEventListener("change", async () => {
    try {
      await moveDoc(doc.id, select.value || null);
      toast(`Article rangé dans « ${select.value ? categoryById(select.value).name : "À classer"} »`);
    } catch (error) {
      toast(error.message, "error");
    }
  });
  return select;
}

function entry(doc) {
  const remove = el("button", { class: "link danger", type: "button" }, "Supprimer");
  remove.addEventListener("click", (event) => {
    event.stopPropagation();
    if (remove.dataset.confirm) return deleteDoc(doc);
    remove.dataset.confirm = "1";
    remove.textContent = "Confirmer la suppression";
    setTimeout(() => {
      delete remove.dataset.confirm;
      remove.textContent = "Supprimer";
    }, 3000);
  });

  const node = el(
    "li",
    {
      class: "entry",
      tabindex: 0,
      draggable: "true",
      onclick: () => options.onOpen(doc.id),
      onkeydown: (event) => event.key === "Enter" && options.onOpen(doc.id),
    },
    el("span", { class: "entry-year" }, doc.metadata?.year || "—"),
    el(
      "div",
      { class: "entry-main" },
      el("h3", { class: "entry-title" }, doc.title),
      el("p", { class: "entry-cite" }, ...citation(doc)),
      el("p", { class: "entry-meta" }, `Ajouté le ${formatDate(doc.added_at)}${doc.pages ? `, ${doc.pages} pages` : ""}`),
    ),
    el(
      "div",
      { class: "entry-status" },
      doc.quiz_passed ? el("span", { class: "badge badge-pass" }, `Test validé ${doc.quiz_passed.score}/${doc.quiz_passed.total}`) : null,
      doc.anytype ? el("span", { class: "badge badge-anytype" }, "Dans Anytype") : null,
      doc.zotero ? el("span", { class: "badge badge-anytype" }, "Zotero") : null,
      doc.has_pdf === false ? el("span", { class: "badge badge-warn" }, "Sans PDF") : null,
      el("div", { class: "entry-actions" }, categorySelect(doc), remove),
    ),
  );
  node.addEventListener("dragstart", (event) => {
    event.dataTransfer.setData("application/x-hermione-doc", doc.id);
    event.dataTransfer.effectAllowed = "move";
    node.classList.add("is-dragging");
    document.body.classList.add("is-dragging-doc");
  });
  node.addEventListener("dragend", () => {
    node.classList.remove("is-dragging");
    document.body.classList.remove("is-dragging-doc");
  });
  return node;
}

async function deleteDoc(doc) {
  try {
    await api.remove(doc.id);
    toast("Article supprimé");
    await loadCatalog();
  } catch (error) {
    toast(error.message, "error");
  }
}

function plural(n, word) {
  return `${n} ${word}${n > 1 ? "s" : ""}`;
}

function classifyButton(count) {
  const button = el("button", { class: "btn", type: "button", disabled: !state.status?.llm }, "Classer automatiquement");
  button.title = state.status?.llm ? `Hermione range ${plural(count, "article")} dans les catégories` : "Aucune clé d'IA configurée";
  button.addEventListener("click", async () => {
    setBusy(button, true, "Classement en cours…");
    try {
      const updated = await api.classifyAll();
      const placed = updated.filter((d) => d.category).length;
      toast(placed ? `${plural(placed, "article")} rangé${placed > 1 ? "s" : ""}` : "Aucune catégorie ne convient : crée-en une nouvelle.");
      await loadCatalog();
    } catch (error) {
      toast(error.message, "error");
      setBusy(button, false);
    }
  });
  return button;
}

function shelf({ id, name, docs, actions = null, open = false }) {
  const visible = docs.filter(matches);
  if (!visible.length && !open) return null;
  return el(
    "section",
    { class: "shelf", dataset: { category: id } },
    open && !actions
      ? null
      : el(
          "header",
          { class: "shelf-head" },
          open ? null : el("a", { class: "shelf-title", href: `#/cat/${id}` }, name),
          el("span", { class: "shelf-count" }, plural(visible.length, "article")),
          actions,
        ),
    visible.length
      ? el("ol", { class: "register" }, visible.map(entry))
      : el(
          "div",
          { class: "register shelf-empty" },
          el("p", {}, query ? "Aucun article ne correspond à ta recherche." : "Aucun article dans cette catégorie pour l'instant."),
          query ? null : el("p", { class: "muted small" }, "Glisse un article sur la catégorie dans le menu de gauche, ou change sa catégorie depuis la bibliothèque."),
        ),
  );
}

function categoryActions(category) {
  const rename = el("button", { class: "link", type: "button" }, "Renommer");
  const remove = el("button", { class: "link danger", type: "button" }, "Supprimer la catégorie");
  rename.addEventListener("click", () => {
    const field = el("input", { class: "input title-input", value: category.name, maxlength: 80, "aria-label": "Nouveau nom" });
    const title = root.querySelector(".library-title");
    title.replaceChildren(field);
    field.focus();
    field.select();
    const commit = async () => {
      const name = field.value.trim();
      if (name && name !== category.name) {
        try {
          await api.renameCategory(category.id, name);
        } catch (error) {
          toast(error.message, "error");
        }
      }
      await loadCatalog();
    };
    field.addEventListener("keydown", (event) => {
      if (event.key === "Enter") field.blur();
      if (event.key === "Escape") {
        field.value = category.name;
        field.blur();
      }
    });
    field.addEventListener("blur", commit, { once: true });
  });
  remove.addEventListener("click", async () => {
    if (!remove.dataset.confirm) {
      remove.dataset.confirm = "1";
      remove.textContent = "Confirmer : les articles iront dans « À classer »";
      return setTimeout(() => {
        delete remove.dataset.confirm;
        remove.textContent = "Supprimer la catégorie";
      }, 3500);
    }
    try {
      await api.deleteCategory(category.id);
      toast(`Catégorie « ${category.name} » supprimée`);
      location.hash = "#/";
      await loadCatalog();
    } catch (error) {
      toast(error.message, "error");
    }
  });
  return el("div", { class: "row head-actions" }, rename, remove);
}

function searchBox() {
  const field = el("input", {
    type: "search",
    class: "search-input",
    placeholder: "Chercher un titre, un auteur, une revue…",
    "aria-label": "Chercher dans la bibliothèque",
    value: query,
  });
  field.addEventListener("input", () => {
    query = field.value;
    renderShelves();
  });
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "icon");
  svg.innerHTML = '<use href="#i-search" />';
  return el("label", { class: "search" }, svg, field);
}

function shelvesFor(categoryId) {
  if (categoryId === "unsorted") {
    const docs = docsIn("unsorted");
    return [shelf({ id: "unsorted", name: "À classer", docs, open: true, actions: docs.length && catalog.categories.length ? classifyButton(docs.length) : null })];
  }
  if (categoryId) {
    const category = categoryById(categoryId);
    return [shelf({ id: categoryId, name: category.name, docs: docsIn(categoryId), open: true })];
  }
  const unsorted = docsIn("unsorted");
  const shelves = catalog.categories.map((c) => shelf({ id: c.id, name: c.name, docs: docsIn(c.id) }));
  shelves.push(shelf({ id: "unsorted", name: "À classer", docs: unsorted, actions: unsorted.length && catalog.categories.length ? classifyButton(unsorted.length) : null }));
  const filled = shelves.filter(Boolean);
  if (!filled.length && query) {
    return [el("div", { class: "register shelf-empty" }, el("p", {}, "Aucun article ne correspond à ta recherche."))];
  }
  return filled;
}

function renderShelves() {
  root.querySelector(".shelves")?.replaceChildren(...shelvesFor(options.categoryId));
}

function header(categoryId) {
  const category = categoryId && categoryId !== "unsorted" ? categoryById(categoryId) : null;
  const total = categoryId ? docsIn(categoryId).length : catalog.docs.length;
  const title = categoryId ? (category?.name ?? "À classer") : "Mes lectures";
  const sub = categoryId
    ? categoryId === "unsorted"
      ? "Les articles qui n'ont pas encore trouvé leur étagère."
      : "Une étagère de ta bibliothèque."
    : catalog.categories.length
      ? "Rangés par catégorie. Glisse un ou plusieurs PDF n'importe où dans la fenêtre pour les ajouter."
      : "Crée tes catégories avec le « + » du menu de gauche : Hermione y rangera ensuite tes articles. Glisse un ou plusieurs PDF n'importe où dans la fenêtre pour les ajouter.";
  return el(
    "header",
    { class: "library-head" },
    categoryId ? null : portrait(),
    el(
      "div",
      { class: "library-heading" },
      el("h1", { class: "library-title" }, title),
      el("p", { class: "library-sub" }, sub),
      category ? categoryActions(category) : null,
    ),
    total ? el("span", { class: "library-count" }, plural(total, "article")) : null,
  );
}

export function renderLibrary(next) {
  const changedView = next && next.categoryId !== options.categoryId;
  if (next) options = next;
  if (changedView) query = "";
  const { categoryId } = options;

  if (!catalog.loaded) {
    root.replaceChildren(catalog.error ? el("div", { class: "empty" }, el("p", {}, catalog.error.message)) : spinner("Chargement de la bibliothèque…"));
    return;
  }
  if (categoryId && categoryId !== "unsorted" && !categoryById(categoryId)) {
    location.hash = "#/";
    return;
  }

  const focused = document.activeElement?.classList.contains("search-input");
  if (!catalog.docs.length) {
    root.replaceChildren(
      el(
        "div",
        { class: "library-inner" },
        header(null),
        el(
          "div",
          { class: "register library-empty", onclick: options.onUpload },
          el("p", { class: "library-empty-title" }, "Aucune lecture pour l'instant"),
          el("p", { class: "muted" }, "Importe ton premier PDF pour le lire, le traduire et en discuter."),
        ),
      ),
    );
    return;
  }

  root.replaceChildren(el("div", { class: "library-inner" }, header(categoryId), searchBox(), el("div", { class: "shelves" }, shelvesFor(categoryId))));
  if (focused) {
    const field = root.querySelector(".search-input");
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }
}
