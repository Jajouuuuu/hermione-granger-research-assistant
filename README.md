<p align="center">
  <img src="static/logo.svg" width="128" alt="Logo de Hermione : un livre ouvert et une baguette magique">
</p>

<h1 align="center">Hermione</h1>

<p align="center">
  Hermione Granger, version numérique, qui t'aide à lire et à vraiment comprendre les articles de recherche.
</p>

> « C'est pas Leviosaaa, c'est Leviosa. »

Hermione est une application qui tourne en local sur ton ordinateur. Tu lui donnes un PDF scientifique et elle t'accompagne pendant la lecture. Elle traduit les paragraphes en français, explique le vocabulaire, retrouve les sources citées et répond à tes questions sur l'article. À la fin, elle vérifie que tu as compris avec un petit test. Si tu le réussis, elle range une fiche de lecture dans ta bibliothèque Anytype.

Le modèle de langage utilisé est Google Gemini, via l'offre gratuite de Google AI Studio.

## Fonctionnalités

### Lecture et traduction

- Le PDF s'affiche à gauche et le panneau de travail à droite.
- Clique sur un paragraphe pour le traduire, ou traduis toute la page en cours d'un seul clic.
- Chaque traduction prend la couleur de son paragraphe dans le PDF. Survoler l'un met l'autre en évidence, et cliquer sur une traduction ramène au passage d'origine.
- L'option « Traduire en lisant » traduit automatiquement les pages au fil du défilement.
- Les traductions sont gardées en mémoire : un paragraphe n'est jamais traduit deux fois.

### Vocabulaire

- Double-clique sur un mot, ou sélectionne une expression, dans le PDF ou dans la traduction, puis choisis « Ajouter au vocabulaire ».
- Le terme est surligné aux deux endroits : en version originale dans le PDF et dans sa traduction française. Toutes ses occurrences dans l'article sont marquées.
- La couleur du surlignage dépend du domaine : bleu pour l'informatique, orange pour la paléontologie, violet pour les termes généraux.
- L'onglet Vocabulaire réunit, pour chaque terme, sa définition, son sens précis dans l'article et quelques notions liées. Tu restes sur ta lecture pendant que la définition se prépare ; un compteur sur l'onglet t'indique les nouveaux mots.

### Assistant

- Un chat pour poser tes questions sur l'article. Les réponses renvoient aux pages concernées, et ces renvois sont cliquables.
- « Expliquer » sur un paragraphe, ou « Demander à l'assistant » sur une sélection, lui envoie directement le passage concerné.

### Sources

- Hermione lit la bibliographie et retrouve, pour chaque référence, la page de l'éditeur (DOI), une version en accès libre quand elle existe, et un lien Google Scholar.
- Les références citées dans un paragraphe apparaissent sous sa traduction et mènent à la source correspondante.

### Test de compréhension et fiche Anytype

- Quand tu as fini de lire, lance un test de 10 questions à choix multiples sur le fond de l'article : question de recherche, méthode, résultats, limites.
- La correction est faite par le code, pas par le modèle. Chaque erreur est expliquée, avec un lien vers la page à relire.
- À partir de 8 bonnes réponses, une fiche de lecture est créée automatiquement dans Anytype. Elle contient le résumé, la question de recherche, les méthodes, les résultats, les limites, l'intérêt pour ta thèse, les notions clés et ton vocabulaire. Le tag `info` ou `paléo` est choisi d'après le contenu de l'article.

### Le reste

- Une bibliothèque de tous tes articles, avec leur statut (test validé, fiche dans Anytype).
- Trois thèmes : Gryffondor (rouge et ocre, par défaut), Jour et Nuit. En mode Nuit, une option assombrit aussi les pages du PDF.
- Si tu places une image `static/hermione.jpg` (portrait carré), elle apparaît sur la page d'accueil et à côté des réponses de l'assistante. Ce fichier n'est pas versionné.
- Toutes les données (PDF, traductions, conversations, vocabulaire) restent dans le dossier `data/` sur ta machine.

## Installation

### Prérequis

- Python 3.10 ou plus récent.
- Une clé API Gemini gratuite, à créer sur [Google AI Studio](https://aistudio.google.com/apikey).
- L'application de bureau [Anytype](https://anytype.io), seulement si tu veux les fiches de lecture automatiques.

### Mise en place

Clone le dépôt puis crée un environnement Python.

```bash
git clone git@github.com:Jajouuuuu/hermione-granger-research-assistant.git
cd hermione-granger-research-assistant
python -m venv .venv
```

Active l'environnement.

```bash
# Windows (PowerShell)
.venv\Scripts\Activate.ps1

# macOS / Linux
source .venv/bin/activate
```

Installe les dépendances et crée ton fichier de configuration.

```bash
pip install -r requirements.txt
cp .env.example .env        # sous Windows : copy .env.example .env
```

Ouvre `.env` et colle ta clé dans `GEMINI_API_KEY=`.

### Lancement

```bash
python -m uvicorn app.main:app --host 127.0.0.1 --port 8765
```

Ouvre ensuite [http://127.0.0.1:8765](http://127.0.0.1:8765) dans ton navigateur. Le point de couleur en haut à droite indique si Gemini et Anytype sont bien connectés.

### Connecter Anytype

Ouvre l'application Anytype, puis lance l'assistant de configuration.

```bash
python -m tools.setup_anytype
```

Le script te demande le code à 4 chiffres affiché dans Anytype, puis te fait choisir :

1. l'espace où se trouve ta bibliothèque ;
2. le type d'objet à créer pour chaque article ;
3. la collection dans laquelle ranger les fiches ;
4. la propriété qui porte les tags `info` et `paléo`, ainsi que leurs couleurs ;
5. éventuellement, les propriétés où écrire les auteurs, l'année, la revue et le DOI.

Tout est enregistré dans `.env`. Relance ensuite le serveur.

## Configuration

Toutes les options se règlent dans `.env`.

| Variable | Rôle |
| --- | --- |
| `GEMINI_API_KEY` | Clé Google AI Studio (obligatoire). |
| `GEMINI_MODEL` | Modèle utilisé pour le chat, le test, la fiche et le vocabulaire. |
| `GEMINI_FAST_MODEL` | Modèle plus léger pour la traduction et l'extraction des références. |
| `THESIS_TOPIC` | Sujet de ta thèse, en une phrase. Sert à rédiger la section « Intérêt pour ma thèse » de la fiche. |
| `CONTACT_EMAIL` | Facultatif. Améliore la recherche des sources (Crossref) et des versions en accès libre (Unpaywall). |
| `OPENALEX_API_KEY` | Facultatif. Clé gratuite OpenAlex, pour des recherches de sources plus fiables. |
| `QUIZ_QUESTIONS` | Nombre de questions du test (10 par défaut). |
| `QUIZ_PASS_SCORE` | Score minimum pour valider le test (8 par défaut). |
| `ANYTYPE_*` | Connexion à Anytype, remplie automatiquement par `tools.setup_anytype`. |

Si Gemini répond qu'un modèle est introuvable, remplace `GEMINI_MODEL` et `GEMINI_FAST_MODEL` par des modèles de la [liste officielle](https://ai.google.dev/gemini-api/docs/models).

## Confidentialité

L'application, la bibliothèque et toutes les données restent sur ton ordinateur. Seuls les contenus nécessaires à chaque fonction sont envoyés à l'API Gemini : le PDF, les paragraphes à traduire et tes questions. Sur l'offre gratuite, Google peut utiliser ces contenus pour améliorer ses modèles : évite d'y charger des documents confidentiels.

## Structure du projet

```
app/
  main.py            application FastAPI et routes de statut
  config.py          lecture de la configuration (.env)
  llm.py             client Gemini
  pdf_parser.py      découpage du PDF en paragraphes, repérage des termes
  prompts.py         consignes envoyées au modèle
  storage.py         stockage local des documents
  routes/            API : documents, lecture, test
  services/          traduction, chat, sources, vocabulaire, test, fiche, Anytype
static/
  index.html         interface
  css/ js/           styles et logique de l'interface
  vendor/            PDF.js, marked, DOMPurify, polices
tools/
  setup_anytype.py   configuration interactive d'Anytype
```

## Dépannage

- **« Limite de requêtes Gemini atteinte »** : l'offre gratuite limite le nombre de requêtes par minute. Attends un peu, ou traduis paragraphe par paragraphe plutôt que page par page.
- **« Anytype ne répond pas »** : l'application de bureau Anytype doit être ouverte pendant l'envoi de la fiche. Le bouton « Réessayer l'envoi vers Anytype » permet de relancer sans refaire le test.
- **Un PDF scanné ne se traduit pas** : Hermione a besoin d'une couche de texte dans le PDF. Passe d'abord le document dans un outil d'OCR.
- **L'ancienne interface s'affiche après une mise à jour** : recharge la page avec Ctrl+F5.

## Crédits

Polices [Alegreya](https://github.com/huertatipografica/Alegreya), Alegreya Sans et [Cinzel Decorative](https://github.com/NDISCOVER/Cinzel), sous licence SIL Open Font License, incluses dans `static/vendor/fonts`.

Construit avec [FastAPI](https://fastapi.tiangolo.com), [PyMuPDF](https://pymupdf.readthedocs.io), [PDF.js](https://mozilla.github.io/pdf.js/), [marked](https://marked.js.org) et [DOMPurify](https://github.com/cure53/DOMPurify). Les sources sont retrouvées grâce à [Crossref](https://www.crossref.org), [OpenAlex](https://openalex.org) et [Unpaywall](https://unpaywall.org).

Projet personnel, sans lien avec les ayants droit de Harry Potter.
