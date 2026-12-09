import { json } from "./ai/llm.js";
import { s } from "./ai/schema.js";
import { changePassword, cloudConfigured, db, signOut } from "./data/db.js";
import { LANGUAGES, saveSettings, settings } from "./settings-store.js";
import { loadCatalog } from "./catalog.js";
import { anytype } from "./services/anytype.js";
import { exportAll, importBundle } from "./services/backup.js";
import { downloadBlob } from "./services/util.js";
import { collections, verifyKey } from "./services/zotero.js";
import { emit } from "./state.js";
import { el, setBusy, toast } from "./ui.js";

const root = document.getElementById("settings");
const COLORS = ["grey", "yellow", "orange", "red", "pink", "purple", "blue", "ice", "teal", "lime"];

function section(title, intro, ...children) {
  return el("section", { class: "set-section" }, el("h2", { class: "set-title" }, title), intro ? el("p", { class: "set-intro" }, intro) : null, ...children);
}

async function persist(patch, message = "Réglage enregistré") {
  try {
    await saveSettings(patch);
    emit("status-refresh");
    if (message) toast(message);
  } catch (error) {
    toast(error.message, "error");
  }
}

function input(key, label, { type = "text", help = "", placeholder = "", secret = false, min, max } = {}) {
  const node = el("input", { class: "input", type: secret ? "password" : type, value: settings[key] ?? "", placeholder, autocomplete: secret ? "off" : undefined, spellcheck: "false", min, max });
  node.addEventListener("change", () => persist({ [key]: type === "number" ? Number(node.value) : node.value.trim() }, secret ? "Clé enregistrée sur cet appareil" : undefined));
  const reveal = secret
    ? el(
        "button",
        {
          class: "link small",
          type: "button",
          onclick: (event) => {
            node.type = node.type === "password" ? "text" : "password";
            event.target.textContent = node.type === "password" ? "Afficher" : "Masquer";
          },
        },
        "Afficher",
      )
    : null;
  return el("label", { class: "field" }, el("span", {}, label), el("span", { class: "field-row" }, node, reveal), help ? el("small", { class: "muted" }, help) : null);
}

function selectField(key, label, options, help = "") {
  const node = el(
    "select",
    { class: "input" },
    options.map(([value, text]) => el("option", { value, selected: String(settings[key]) === String(value) }, text)),
  );
  node.addEventListener("change", () => persist({ [key]: node.value }));
  return el("label", { class: "field" }, el("span", {}, label), node, help ? el("small", { class: "muted" }, help) : null);
}

function external(href, text) {
  return el("a", { href, target: "_blank", rel: "noopener", class: "link" }, text);
}

function accountSection() {
  if (db.mode === "cloud") {
    const password = el("input", { class: "input", type: "password", autocomplete: "new-password", minlength: 6, placeholder: "Nouveau mot de passe" });
    const change = el("button", { class: "btn", type: "button" }, "Changer le mot de passe");
    change.addEventListener("click", async () => {
      if (password.value.length < 6) return toast("Le mot de passe doit contenir au moins 6 caractères.", "error");
      setBusy(change, true, "Enregistrement…");
      try {
        await changePassword(password.value);
        password.value = "";
        toast("Mot de passe modifié");
      } catch (error) {
        toast(error.message, "error");
      } finally {
        setBusy(change, false);
      }
    });
    if (db.recovery) setTimeout(() => password.focus(), 50);
    return section(
      "Compte",
      null,
      db.recovery ? el("p", { class: "note" }, "Choisis ton nouveau mot de passe ci-dessous.") : null,
      el("p", {}, "Connectée en tant que ", el("strong", {}, db.user.email), ". Ta bibliothèque, tes catégories, tes notes et tes annotations sont synchronisées sur tous tes appareils."),
      el("p", { class: "muted small" }, "Les clés d'API (Gemini, Zotero, Anytype…) restent sur cet appareil : saisis-les une fois sur chaque appareil."),
      el("label", { class: "field" }, el("span", {}, "Mot de passe"), el("span", { class: "field-row" }, password, change)),
      el("div", { class: "row" }, el("button", { class: "btn", type: "button", onclick: signOut }, "Se déconnecter")),
    );
  }
  return section(
    "Compte",
    null,
    el("p", {}, "Mode local : tes articles et tes notes sont gardés dans ce navigateur, sur cet appareil uniquement."),
    cloudConfigured()
      ? el("div", { class: "row" }, el("button", { class: "btn primary", type: "button", onclick: signOut }, "Me connecter ou créer un compte"))
      : el("p", { class: "muted small" }, "Les comptes en ligne ne sont pas encore activés sur cette installation (voir le README : configuration Supabase)."),
  );
}

function aiSection() {
  const test = el("button", { class: "btn", type: "button" }, "Tester la connexion");
  const result = el("span", { class: "small" });
  test.addEventListener("click", async () => {
    setBusy(test, true, "Test…");
    result.textContent = "";
    try {
      const answer = await json("Réponds avec ok = \"oui\".", s.obj({ ok: s.str() }), { fast: true, temperature: 0 });
      result.textContent = answer.ok ? "Le modèle répond." : "Réponse inattendue.";
      result.className = "small ok-text";
    } catch (error) {
      result.textContent = error.message;
      result.className = "small error-text";
    } finally {
      setBusy(test, false);
    }
  });
  const cloud = db.mode === "cloud";
  return section(
    "Intelligence artificielle",
    cloud
      ? "Hermione utilise Google Gemini avec la clé partagée de cette installation : tu n'as rien à configurer. Tu peux ajouter ta propre clé si tu préfères ne pas puiser dans le quota commun."
      : "Hermione utilise Google Gemini (gratuit avec une clé AI Studio). Si Gemini est saturé, un modèle de secours prend le relais.",
    input("geminiKey", cloud ? "Ta clé API Gemini (facultatif)" : "Clé API Gemini", { secret: true, help: "Crée-la gratuitement sur aistudio.google.com/apikey.", placeholder: "AIza…" }),
    el("p", { class: "small" }, external("https://aistudio.google.com/apikey", "Obtenir une clé Gemini")),
    el("div", { class: "field-grid" }, input("geminiModel", "Modèle principal"), input("geminiFastModel", "Modèle rapide (traductions, métadonnées)")),
    el("div", { class: "row" }, test, result),
    el("h3", { class: "set-subtitle" }, "Modèles de secours"),
    el("div", { class: "field-grid" }, input("openrouterKey", "Clé OpenRouter", { secret: true, placeholder: "sk-or-…" }), input("openrouterModel", "Modèle OpenRouter")),
    el("div", { class: "field-grid" }, input("cohereKey", "Clé Cohere", { secret: true }), input("cohereModel", "Modèle Cohere")),
    el("p", { class: "small" }, external("https://openrouter.ai/settings/keys", "Clé OpenRouter"), " · ", external("https://dashboard.cohere.com/api-keys", "Clé Cohere")),
  );
}

function readingSection() {
  return section(
    "Lecture",
    null,
    el(
      "div",
      { class: "field-grid" },
      selectField(
        "targetLang",
        "Langue de travail",
        Object.entries(LANGUAGES).map(([code, l]) => [code, l.label]),
        "Langue des traductions, des définitions, des réponses de l'assistant et des tests.",
      ),
      input("contactEmail", "E-mail de contact pour les bases bibliographiques", { type: "email", help: "Crossref et Unpaywall répondent mieux quand on s'identifie." }),
    ),
    input("thesisTopic", "Sujet de thèse ou de recherche", { help: "Aide l'assistant et les fiches de lecture à faire le lien avec ton travail.", placeholder: "Reconstruction virtuelle de crânes d'hominines fossiles…" }),
    el("div", { class: "field-grid" }, input("quizQuestions", "Questions par test", { type: "number", min: 3, max: 20 }), input("quizPassScore", "Bonnes réponses pour valider", { type: "number", min: 1, max: 20 })),
  );
}

function zoteroSection() {
  const key = el("input", { class: "input", type: "password", value: settings.zoteroKey, placeholder: "Clé privée Zotero", autocomplete: "off", spellcheck: "false" });
  const connect = el("button", { class: "btn primary", type: "button" }, settings.zoteroUserId ? "Reconnecter" : "Connecter Zotero");
  const status = el("p", { class: "small" });
  const collection = el("select", { class: "input" }, el("option", { value: "" }, "Aucune (racine de la bibliothèque)"));
  collection.addEventListener("change", () => persist({ zoteroCollection: collection.value }));

  const showStatus = () => {
    status.textContent = settings.zoteroUserId ? `Connectée à la bibliothèque de ${settings.zoteroUsername || `l'utilisateur ${settings.zoteroUserId}`}.` : "Non connectée.";
    status.className = settings.zoteroUserId ? "small ok-text" : "small muted";
  };
  const loadCollections = async () => {
    if (!settings.zoteroUserId) return;
    try {
      for (const c of await collections()) collection.append(el("option", { value: c.key, selected: c.key === settings.zoteroCollection }, c.name));
    } catch {}
  };

  connect.addEventListener("click", async () => {
    setBusy(connect, true, "Vérification…");
    try {
      const info = await verifyKey(key.value.trim());
      await saveSettings({ zoteroKey: key.value.trim(), zoteroUserId: info.userId, zoteroUsername: info.username });
      toast(info.canWrite ? "Zotero connecté" : "Zotero connecté en lecture seule : l'envoi vers Zotero sera refusé.", info.canWrite ? "info" : "error");
      showStatus();
      loadCollections();
      emit("status-refresh");
    } catch (error) {
      toast(error.message, "error");
    } finally {
      setBusy(connect, false);
    }
  });
  const disconnect = el(
    "button",
    {
      class: "link",
      type: "button",
      onclick: async () => {
        await saveSettings({ zoteroKey: "", zoteroUserId: "", zoteroUsername: "", zoteroCollection: "" });
        key.value = "";
        showStatus();
      },
    },
    "Déconnecter",
  );
  showStatus();
  loadCollections();
  return section(
    "Zotero",
    "Importe des références et leurs PDF depuis ta bibliothèque Zotero, et envoie-y tes articles, leurs PDF et tes notes.",
    el("ol", { class: "steps small" }, el("li", {}, "Ouvre ", external("https://www.zotero.org/settings/keys/new", "zotero.org › Paramètres › Clés"), "."), el("li", {}, "Coche « Allow library access » et « Allow write access », puis enregistre."), el("li", {}, "Colle la clé ici.")),
    el("label", { class: "field" }, el("span", {}, "Clé API Zotero"), el("span", { class: "field-row" }, key, connect)),
    status,
    el("label", { class: "field" }, el("span", {}, "Collection où ranger les articles envoyés"), collection),
    settings.zoteroUserId ? el("div", { class: "row" }, disconnect) : null,
  );
}

function anytypeSection() {
  const status = el("p", { class: "small" });
  const space = el("select", { class: "input" }, el("option", { value: "" }, "Choisis un espace"));
  const type = el("select", { class: "input" }, el("option", { value: settings.anytypeTypeKey }, settings.anytypeTypeKey));
  const list = el("select", { class: "input" }, el("option", { value: "" }, "Aucune"));
  const challengeBox = el("div", { class: "row", hidden: true });
  const connect = el("button", { class: "btn primary", type: "button" }, settings.anytypeKey ? "Reconnecter Anytype" : "Connecter Anytype");

  const showStatus = (text, ok) => {
    status.textContent = text;
    status.className = `small ${ok ? "ok-text" : "muted"}`;
  };

  const loadSpace = async () => {
    if (!settings.anytypeKey) return showStatus("Non connecté.");
    try {
      const spaces = await anytype.spaces();
      space.replaceChildren(el("option", { value: "" }, "Choisis un espace"), ...spaces.map((sp) => el("option", { value: sp.id, selected: sp.id === settings.anytypeSpaceId }, sp.name)));
      showStatus("Anytype connecté.", true);
      if (!settings.anytypeSpaceId) return;
      const [types, lists] = await Promise.all([anytype.types(settings.anytypeSpaceId), anytype.collections(settings.anytypeSpaceId)]);
      type.replaceChildren(...types.map((t) => el("option", { value: t.key, selected: t.key === settings.anytypeTypeKey }, t.name)));
      list.replaceChildren(el("option", { value: "" }, "Aucune"), ...lists.map((l) => el("option", { value: l.id, selected: l.id === settings.anytypeListId }, l.name)));
    } catch (error) {
      showStatus(error.message);
    }
  };

  connect.addEventListener("click", async () => {
    setBusy(connect, true, "Demande à Anytype…");
    try {
      const challenge = await anytype.createChallenge();
      const code = el("input", { class: "input code-input", inputmode: "numeric", maxlength: 4, placeholder: "Code à 4 chiffres" });
      const confirm = el("button", { class: "btn primary", type: "button" }, "Valider");
      confirm.addEventListener("click", async () => {
        setBusy(confirm, true, "Connexion…");
        try {
          const key = await anytype.createApiKey(challenge, code.value.trim());
          await saveSettings({ anytypeKey: key });
          challengeBox.hidden = true;
          toast("Anytype connecté");
          loadSpace();
        } catch (error) {
          toast(error.message, "error");
          setBusy(confirm, false);
        }
      });
      challengeBox.replaceChildren(el("span", { class: "small" }, "Saisis le code affiché par Anytype :"), code, confirm);
      challengeBox.hidden = false;
      code.focus();
    } catch (error) {
      toast(error.message, "error");
    } finally {
      setBusy(connect, false);
    }
  });

  space.addEventListener("change", async () => {
    await persist({ anytypeSpaceId: space.value, anytypeListId: "" });
    loadSpace();
  });
  type.addEventListener("change", () => persist({ anytypeTypeKey: type.value }));
  list.addEventListener("change", () => persist({ anytypeListId: list.value }));
  loadSpace();

  const colors = COLORS.map((c) => [c, c]);
  return section(
    "Anytype",
    "Quand tu réussis le test de compréhension, la fiche de lecture est créée dans Anytype. Anytype doit être ouvert sur cet ordinateur.",
    el("div", { class: "field-grid" }, input("anytypeUrl", "Adresse de l'API locale"), el("div", { class: "field" }, el("span", {}, "Connexion"), connect)),
    challengeBox,
    status,
    el("div", { class: "field-grid" }, el("label", { class: "field" }, el("span", {}, "Espace"), space), el("label", { class: "field" }, el("span", {}, "Type d'objet"), type)),
    el("label", { class: "field" }, el("span", {}, "Collection où ajouter les fiches"), list),
    el(
      "div",
      { class: "field-grid" },
      input("anytypeTagProperty", "Propriété des tags"),
      input("anytypeTagInfo", "Tag informatique"),
      selectField("anytypeTagInfoColor", "Couleur", colors),
      input("anytypeTagPaleo", "Tag paléo"),
      selectField("anytypeTagPaleoColor", "Couleur", colors),
    ),
    el("p", { class: "muted small" }, "Si ton navigateur bloque l'accès à Anytype, utilise « Télécharger la fiche de lecture » dans l'onglet Test puis importe le fichier Markdown dans Anytype."),
  );
}

function dataSection() {
  const exportButton = el("button", { class: "btn", type: "button" }, "Télécharger une sauvegarde");
  const importButton = el("button", { class: "btn", type: "button" }, "Importer une sauvegarde");
  const file = el("input", { type: "file", accept: "application/json,.json", multiple: true, hidden: true });
  const progress = el("span", { class: "small muted" });
  exportButton.addEventListener("click", async () => {
    setBusy(exportButton, true, "Préparation…");
    try {
      const blob = await exportAll((i, n) => (progress.textContent = `Fichiers ${i}/${n}`));
      downloadBlob(blob, `hermione-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`);
      progress.textContent = "";
    } catch (error) {
      toast(error.message, "error");
    } finally {
      setBusy(exportButton, false);
    }
  });
  importButton.addEventListener("click", () => file.click());
  file.addEventListener("change", async () => {
    const files = [...file.files];
    if (!files.length) return;
    setBusy(importButton, true, "Import…");
    let papers = 0;
    try {
      for (const [index, part] of files.entries()) {
        const prefix = files.length > 1 ? `Fichier ${index + 1}/${files.length} : ` : "";
        const result = await importBundle(part, (i, n) => (progress.textContent = `${prefix}${i}/${n}`));
        papers += result.papers;
      }
      progress.textContent = "";
      await loadCatalog();
      toast(`${papers} article${papers > 1 ? "s" : ""} importé${papers > 1 ? "s" : ""}`);
    } catch (error) {
      toast(`${error.message}${papers ? ` (${papers} article${papers > 1 ? "s" : ""} déjà importé${papers > 1 ? "s" : ""})` : ""}`, "error");
    } finally {
      setBusy(importButton, false);
      file.value = "";
    }
  });
  return section(
    "Données",
    "La sauvegarde contient tes articles, leurs PDF, tes catégories, notes, annotations, traductions et vocabulaire. Elle sert aussi à passer du mode local à un compte, ou à récupérer la bibliothèque de l'ancienne version (voir le README).",
    el("div", { class: "row" }, exportButton, importButton, progress, file),
  );
}

export function renderSettings() {
  root.replaceChildren(
    el(
      "div",
      { class: "settings-inner" },
      el("header", { class: "library-head" }, el("div", { class: "library-heading" }, el("h1", { class: "library-title" }, "Réglages"), el("p", { class: "library-sub" }, "Ton compte, l'IA, Zotero et Anytype."))),
      accountSection(),
      aiSection(),
      readingSection(),
      zoteroSection(),
      anytypeSection(),
      dataSection(),
    ),
  );
}
