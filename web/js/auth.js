import { continueLocally, resetPassword, sendMagicLink, signIn, signUp } from "./data/db.js";
import { el } from "./ui.js";

export function showAuth(onReady) {
  const root = document.getElementById("auth");
  const email = el("input", { class: "input", type: "email", name: "email", autocomplete: "email", required: true, placeholder: "prenom.nom@exemple.fr" });
  const password = el("input", { class: "input", type: "password", name: "password", autocomplete: "current-password", minlength: 6, placeholder: "6 caractères minimum" });
  const message = el("p", { class: "auth-message", role: "status" });
  const submit = el("button", { class: "btn primary", type: "submit" }, "Se connecter");
  let mode = "signin";

  const tabs = el(
    "div",
    { class: "auth-tabs", role: "tablist" },
    el("button", { type: "button", role: "tab", "aria-selected": "true", dataset: { mode: "signin" } }, "Connexion"),
    el("button", { type: "button", role: "tab", "aria-selected": "false", dataset: { mode: "signup" } }, "Créer un compte"),
  );

  const setMode = (next) => {
    mode = next;
    for (const tab of tabs.children) tab.setAttribute("aria-selected", tab.dataset.mode === mode);
    submit.textContent = mode === "signin" ? "Se connecter" : "Créer mon compte";
    password.autocomplete = mode === "signin" ? "current-password" : "new-password";
    message.textContent = "";
  };
  tabs.addEventListener("click", (event) => {
    const tab = event.target.closest("[data-mode]");
    if (tab) setMode(tab.dataset.mode);
  });

  const say = (text, kind = "info") => {
    message.textContent = text;
    message.dataset.kind = kind;
  };

  const run = async (task) => {
    for (const button of root.querySelectorAll("button")) button.disabled = true;
    try {
      await task();
    } catch (error) {
      say(error.message, "error");
    } finally {
      for (const button of root.querySelectorAll("button")) button.disabled = false;
    }
  };

  const done = async () => {
    root.hidden = true;
    root.replaceChildren();
    await onReady();
  };

  const form = el(
    "form",
    { class: "auth-form" },
    tabs,
    el("label", { class: "field" }, el("span", {}, "Adresse e-mail"), email),
    el("label", { class: "field" }, el("span", {}, "Mot de passe"), password),
    submit,
    message,
    el(
      "div",
      { class: "auth-links" },
      el("button", { class: "link", type: "button", dataset: { action: "magic" } }, "Recevoir un lien de connexion par e-mail"),
      el("button", { class: "link", type: "button", dataset: { action: "reset" } }, "Mot de passe oublié"),
    ),
  );

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    run(async () => {
      if (!password.value) return say("Saisis ton mot de passe, ou demande un lien de connexion.", "error");
      if (mode === "signin") {
        await signIn(email.value.trim(), password.value);
        await done();
      } else if (await signUp(email.value.trim(), password.value)) {
        await done();
      } else {
        say("Compte créé : ouvre le lien de confirmation reçu par e-mail, puis reviens ici pour te connecter.", "ok");
        setMode("signin");
      }
    });
  });

  form.addEventListener("click", (event) => {
    const action = event.target.closest("[data-action]")?.dataset.action;
    if (!action) return;
    if (!email.checkValidity()) return say("Saisis d'abord une adresse e-mail valide.", "error");
    run(async () => {
      if (action === "magic") {
        await sendMagicLink(email.value.trim());
        say("Lien envoyé : ouvre-le depuis cet appareil pour te connecter.", "ok");
      } else {
        await resetPassword(email.value.trim());
        say("Si un compte existe, un e-mail de réinitialisation vient d'être envoyé.", "ok");
      }
    });
  });

  const local = el("button", { class: "link", type: "button" }, "Continuer sans compte (données gardées sur cet appareil)");
  local.addEventListener("click", () => {
    continueLocally();
    done();
  });

  root.replaceChildren(
    el(
      "div",
      { class: "auth-card" },
      el("img", { class: "auth-logo", src: "logo.svg", alt: "" }),
      el("h1", { class: "auth-title" }, "Hermione"),
      el("p", { class: "auth-sub" }, "Ton assistante de lecture d'articles scientifiques. Connecte-toi pour retrouver ta bibliothèque sur tous tes appareils."),
      form,
      el("div", { class: "auth-local" }, local),
    ),
  );
  root.hidden = false;
  email.focus();
}
