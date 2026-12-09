import { restoreSession } from "./data/db.js";
import { showAuth } from "./auth.js";
import { loadSettings } from "./settings-store.js";

const boot = document.getElementById("boot");

async function start() {
  await loadSettings();
  await import("./main.js");
  boot.remove();
}

function fail(error) {
  boot.replaceChildren();
  const box = document.createElement("div");
  box.className = "boot-error";
  box.innerHTML = "<h1>Hermione n'a pas pu démarrer</h1><p></p>";
  box.querySelector("p").textContent = error?.message || String(error);
  boot.append(box);
  console.error(error);
}

(async () => {
  try {
    if (await restoreSession()) await start();
    else {
      boot.hidden = true;
      showAuth(async () => {
        boot.hidden = false;
        try {
          await start();
        } catch (error) {
          fail(error);
        }
      });
    }
  } catch (error) {
    fail(error);
  }
})();
