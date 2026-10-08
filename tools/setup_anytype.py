import asyncio
import re
import sys

from app.config import BASE_DIR, Settings
from app.services.anytype import AnytypeClient, AnytypeError, fold

ENV_FILE = BASE_DIR / ".env"
ENV_EXAMPLE = BASE_DIR / ".env.example"
COLORS = ["grey", "yellow", "orange", "red", "pink", "purple", "blue", "ice", "teal", "lime"]


def write_env(values: dict[str, str]) -> None:
    if not ENV_FILE.exists() and ENV_EXAMPLE.exists():
        ENV_FILE.write_text(ENV_EXAMPLE.read_text(encoding="utf-8"), encoding="utf-8")
    lines = ENV_FILE.read_text(encoding="utf-8").splitlines() if ENV_FILE.exists() else []
    remaining = dict(values)
    for i, line in enumerate(lines):
        match = re.match(r"^\s*([A-Z0-9_]+)\s*=", line)
        if match and match.group(1) in remaining:
            lines[i] = f"{match.group(1)}={remaining.pop(match.group(1))}"
    lines += [f"{k}={v}" for k, v in remaining.items()]
    ENV_FILE.write_text("\n".join(lines) + "\n", encoding="utf-8")


def choose(title: str, items: list[dict], label, default: int | None = None, allow_none: bool = False) -> dict | None:
    print(f"\n{title}")
    if allow_none:
        print("  0. Aucun")
    for i, item in enumerate(items, 1):
        print(f"  {i}. {label(item)}")
    hint = f" [{default + 1}]" if default is not None else ""
    while True:
        raw = input(f"Numéro{hint} : ").strip()
        if not raw and default is not None:
            return items[default]
        if raw == "0" and allow_none:
            return None
        if raw.isdigit() and 1 <= int(raw) <= len(items):
            return items[int(raw) - 1]
        print("Choix invalide.")


def ask(question: str, default: str = "") -> str:
    hint = f" [{default}]" if default else ""
    return input(f"{question}{hint} : ").strip() or default


def guess(items: list[dict], words: tuple[str, ...]) -> int | None:
    for i, item in enumerate(items):
        if any(w in fold(item.get("name", "")) for w in words):
            return i
    return None


async def main() -> None:
    settings = Settings()
    client = AnytypeClient(settings)

    print("Configuration de la connexion à Anytype")
    print("L'application Anytype doit être ouverte sur cet ordinateur.\n")

    if not client.api_key or not await client.ping():
        challenge = await client.create_challenge("Hermione")
        code = ask("Entre le code à 4 chiffres affiché dans Anytype")
        client.api_key = await client.create_api_key(challenge, code)
        write_env({"ANYTYPE_API_KEY": client.api_key})
        print("Clé API enregistrée.")

    spaces = await client.spaces()
    space = choose("Espace où se trouve ta bibliothèque :", spaces, lambda s: s["name"], default=0)
    space_id = space["id"]

    types = [t for t in await client.types(space_id) if not t.get("archived")]
    type_ = choose(
        "Type d'objet à créer pour chaque article :",
        types,
        lambda t: f"{t['name']} ({t['key']})",
        default=guess(types, ("article", "biblio", "paper", "lecture")) or guess(types, ("page",)),
    )

    lists = await client.collections(space_id)
    target = None
    if lists:
        target = choose(
            "Collection dans laquelle ranger les fiches :",
            lists,
            lambda o: o.get("name") or o["id"],
            default=guess(lists, ("biblio",)),
            allow_none=True,
        )

    properties = await client.properties(space_id)
    multi = [p for p in properties if p.get("format") == "multi_select"]
    tag_prop = choose(
        "Propriété qui porte les tags info / paléo :",
        multi,
        lambda p: f"{p['name']} ({p['key']})",
        default=next((i for i, p in enumerate(multi) if p["key"] == "tag"), 0),
    )

    existing = {fold(t["name"]): t for t in await client.tags(space_id, tag_prop["id"])}
    if existing:
        print("\nTags existants : " + ", ".join(f"{t['name']} ({t['color']})" for t in existing.values()))
    tag_info = ask("Nom du tag informatique", existing.get("info", {}).get("name", "info"))
    tag_paleo = ask("Nom du tag paléo", existing.get("paleo", {}).get("name", "paléo"))
    color_info = existing.get(fold(tag_info), {}).get("color") or ask(f"Couleur du tag {tag_info} ({', '.join(COLORS)})", "blue")
    color_paleo = existing.get(fold(tag_paleo), {}).get("color") or ask(f"Couleur du tag {tag_paleo} ({', '.join(COLORS)})", "orange")

    values = {
        "ANYTYPE_API_KEY": client.api_key,
        "ANYTYPE_SPACE_ID": space_id,
        "ANYTYPE_TYPE_KEY": type_["key"],
        "ANYTYPE_LIST_ID": target["id"] if target else "",
        "ANYTYPE_TAG_PROPERTY": tag_prop["key"],
        "ANYTYPE_TAG_INFO": tag_info,
        "ANYTYPE_TAG_PALEO": tag_paleo,
        "ANYTYPE_TAG_INFO_COLOR": color_info,
        "ANYTYPE_TAG_PALEO_COLOR": color_paleo,
    }

    mappable = [p for p in (type_.get("properties") or properties) if p.get("format") in ("text", "number", "url", "date")]
    if mappable:
        print("\nPropriétés du type pouvant recevoir les métadonnées (Entrée pour ignorer) :")
        for p in mappable:
            print(f"  - {p['key']}  ({p['name']}, {p['format']})")
        for env, label in (
            ("ANYTYPE_PROP_AUTHORS", "auteurs"),
            ("ANYTYPE_PROP_YEAR", "année"),
            ("ANYTYPE_PROP_JOURNAL", "revue"),
            ("ANYTYPE_PROP_DOI", "DOI"),
        ):
            values[env] = ask(f"Clé de la propriété pour {label}", getattr(settings, env.lower()))

    write_env(values)
    print(f"\nConfiguration enregistrée dans {ENV_FILE}. Relance l'application pour la prendre en compte.")


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except AnytypeError as exc:
        print(f"\n{exc}")
        sys.exit(1)
    except KeyboardInterrupt:
        sys.exit(1)
