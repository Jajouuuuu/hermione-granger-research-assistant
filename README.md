<p align="left">
  <img src="static/logo.svg" width="128" alt="Logo de Hermione : un livre ouvert et une baguette magique">
</p>

<h1 align="left">Hermione</h1>

<p align="left">
  Hermione Granger, version numérique, qui t'aide à lire et à vraiment comprendre les articles de recherche.
</p>

> « C'est pas Leviosaaa, c'est Leviosa. »

Hermione est une application qui tourne en local sur ton ordinateur. Tu lui donnes un PDF scientifique et elle t'accompagne pendant la lecture. Elle traduit les paragraphes en français, explique le vocabulaire, retrouve les sources citées et répond à tes questions sur l'article. À la fin, elle vérifie que tu as compris avec un petit test. Si tu le réussis, elle range une fiche de lecture dans ta bibliothèque Anytype.

Le modèle de langage principal est Google Gemini, via l'offre gratuite de Google AI Studio. Quand Gemini est saturé ou que ton quota du jour est épuisé, des modèles gratuits de secours prennent le relais automatiquement (Cohere, puis OpenRouter).

## Fonctionnalités

### Bibliothèque rangée par catégorie

- Les articles sont classés par thème : segmentation, reconstruction virtuelle, symétrisation, paléoanthropologie, paléoanthropologie virtuelle, morphométrie géométrique, etc.
- À l'import, Hermione range l'article toute seule dans la catégorie qui lui correspond le mieux. Ceux qu'elle n'arrive pas à placer vont dans « À classer », avec un bouton pour relancer le classement.
- Pour changer un article de catégorie, glisse-le sur une catégorie du menu de gauche, ou choisis-la dans la liste qui apparaît au survol.
- Le bouton « + » du menu crée une catégorie. Depuis la page d'une catégorie, tu peux la renommer ou la supprimer (ses articles retournent dans « À classer »).
- Une barre de recherche filtre par titre, auteur ou revue.

### Lecture et traduction

- Le menu de gauche donne accès aux outils de lecture : Traduction, Assistant, Vocabulaire, Sources et Test. Recliquer sur l'outil ouvert referme le panneau pour lire le PDF en grand.
- Le menu se replie en une barre d'icônes (replié par défaut pendant la lecture) ; le fil d'Ariane en haut ramène à la catégorie ou à la bibliothèque.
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

- Chaque article affiche son statut (test validé, fiche dans Anytype), et les derniers articles ouverts restent accessibles dans « Récents ».
- Trois thèmes : Gryffondor (rouge et ocre, par défaut), Jour et Nuit. En mode Nuit, une option assombrit aussi les pages du PDF.
- Le nom « Hermione » du menu utilise la police Harry P si tu places son fichier dans `static/vendor/fonts/harry-p.ttf` (non versionné) ; sinon, il s'affiche en Oooh Baby.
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

### Modèles de secours (facultatif)

Les offres gratuites ont des limites. Pour que Hermione continue de répondre quand Gemini est saturé, ajoute une ou plusieurs clés de secours dans `.env`. Elles sont essayées dans l'ordre de `FALLBACK_ORDER`.

| Service | Clé gratuite | Remarques |
| --- | --- | --- |
| Cohere | [dashboard.cohere.com](https://dashboard.cohere.com/api-keys) | Clé « Trial » gratuite, sans carte bancaire : 1 000 requêtes par mois, 20 par minute, usage non commercial uniquement. Le modèle Command A+ lit un article entier et répond bien en français. |
| OpenRouter | [openrouter.ai](https://openrouter.ai/settings/keys) | Modèles gratuits (suffixe `:free`) : 20 requêtes par minute et 50 par jour et par modèle. Par défaut, Gemma 4 de Google, à l'aise en français. La liste des modèles gratuits change souvent : vérifie `OPENROUTER_MODEL` sur [openrouter.ai/models](https://openrouter.ai/models?max_price=0), ou mets `openrouter/free` pour laisser OpenRouter choisir un modèle gratuit disponible. Certains fournisseurs gratuits peuvent conserver les requêtes pour entraîner leurs modèles. |

Contrairement à Gemini, ces modèles ne lisent pas le PDF lui-même mais son texte extrait, découpé par pages : les figures ne sont donc pas prises en compte. Quand un secours répond, un message l'indique, et la réponse du chat porte la mention « via Cohere » (par exemple).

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
| `GEMINI_API_KEY` | Clé Google AI Studio (recommandée). |
| `GEMINI_MODEL` | Modèle utilisé pour le chat, le test, la fiche et le vocabulaire. |
| `GEMINI_FAST_MODEL` | Modèle plus léger pour la traduction et l'extraction des références. |
| `FALLBACK_ORDER` | Ordre d'essai des modèles de secours (`cohere,openrouter` par défaut). |
| `COHERE_API_KEY`, `OPENROUTER_API_KEY` | Clés des modèles de secours (facultatives). |
| `*_MODEL`, `*_FAST_MODEL` | Modèle utilisé par chaque secours, et sa version rapide pour la traduction. |
| `THESIS_TOPIC` | Sujet de ta thèse, en une phrase. Sert à rédiger la section « Intérêt pour ma thèse » de la fiche. |
| `CONTACT_EMAIL` | Facultatif. Améliore la recherche des sources (Crossref) et des versions en accès libre (Unpaywall). |
| `OPENALEX_API_KEY` | Facultatif. Clé gratuite OpenAlex, pour des recherches de sources plus fiables. |
| `QUIZ_QUESTIONS` | Nombre de questions du test (10 par défaut). |
| `QUIZ_PASS_SCORE` | Score minimum pour valider le test (8 par défaut). |
| `ANYTYPE_*` | Connexion à Anytype, remplie automatiquement par `tools.setup_anytype`. |

Si Gemini répond qu'un modèle est introuvable, remplace `GEMINI_MODEL` et `GEMINI_FAST_MODEL` par des modèles de la [liste officielle](https://ai.google.dev/gemini-api/docs/models).

## Confidentialité

L'application, la bibliothèque et toutes les données restent sur ton ordinateur. Seuls les contenus nécessaires à chaque fonction sont envoyés à l'API Gemini, ou au modèle de secours qui prend le relais : le PDF ou son texte, les paragraphes à traduire et tes questions. Sur les offres gratuites, Google et certains fournisseurs d'OpenRouter peuvent utiliser ces contenus pour améliorer leurs modèles : évite d'y charger des documents confidentiels.

## Structure du projet

```
app/
  main.py            application FastAPI et routes de statut
  config.py          lecture de la configuration (.env)
  llm/               Gemini et modèles de secours (Cohere, OpenRouter)
  pdf_parser.py      découpage du PDF en paragraphes, repérage des termes
  prompts.py         consignes envoyées au modèle
  storage.py         stockage local des documents et des catégories
  routes/            API : documents, catégories, lecture, test
  services/          catégories, traduction, chat, sources, vocabulaire, test, fiche, Anytype
static/
  index.html         interface
  css/ js/           styles et logique de l'interface
  vendor/            PDF.js, marked, DOMPurify, polices
tools/
  setup_anytype.py   configuration interactive d'Anytype
```

## Dépannage

- **« Aucun modèle n'a pu répondre »** : Gemini et tous les secours configurés sont saturés. Le message détaille la raison pour chacun. Attends une minute, ou ajoute une clé de secours supplémentaire.
- **« Anytype ne répond pas »** : l'application de bureau Anytype doit être ouverte pendant l'envoi de la fiche. Le bouton « Réessayer l'envoi vers Anytype » permet de relancer sans refaire le test.
- **Un PDF scanné ne se traduit pas** : Hermione a besoin d'une couche de texte dans le PDF. Passe d'abord le document dans un outil d'OCR.
- **L'ancienne interface s'affiche après une mise à jour** : recharge la page avec Ctrl+F5.

## Crédits

Polices [Alegreya](https://github.com/huertatipografica/Alegreya), Alegreya Sans et [Oooh Baby](https://github.com/googlefonts/oooh-baby), sous licence SIL Open Font License, incluses dans `static/vendor/fonts`.

Construit avec [FastAPI](https://fastapi.tiangolo.com), [PyMuPDF](https://pymupdf.readthedocs.io), [PDF.js](https://mozilla.github.io/pdf.js/), [marked](https://marked.js.org) et [DOMPurify](https://github.com/cure53/DOMPurify). Les sources sont retrouvées grâce à [Crossref](https://www.crossref.org), [OpenAlex](https://openalex.org) et [Unpaywall](https://unpaywall.org).

Projet personnel, sans lien avec les ayants droit de Harry Potter.
