<p align="left">
  <img src="web/logo.svg" width="128" alt="Logo de Hermione : un livre ouvert et une baguette magique">
</p>

<h1 align="left">Hermione</h1>

<p align="left">
  Hermione Granger, version numérique, qui t'aide à lire et à vraiment comprendre les articles de recherche.
</p>

> « C'est pas Leviosaaa, c'est Leviosa. »

Hermione est une application web de lecture d'articles scientifiques. Tu lui donnes un PDF et elle t'accompagne pendant la lecture. Elle traduit les paragraphes, explique le vocabulaire, retrouve les sources citées et répond à tes questions sur l'article. Tu peux annoter le PDF et prendre des notes à côté, ranger tes articles par catégorie, exporter ta bibliographie en BibTeX et la synchroniser avec Zotero. À la fin, elle vérifie que tu as compris avec un petit test. Si tu le réussis, elle range une fiche de lecture dans ta bibliothèque Anytype.

Chaque personne a son compte : sa bibliothèque, ses catégories, ses notes et ses annotations lui appartiennent et la suivent sur tous ses appareils.

Le modèle de langage principal est Google Gemini, via l'offre gratuite de Google AI Studio. Une seule clé, celle de la personne qui installe Hermione, est gardée sur le serveur et partagée par tous les comptes : les utilisateurs n'ont aucune clé à créer. Chacun peut quand même ajouter sa propre clé, et des modèles gratuits de secours peuvent prendre le relais (OpenRouter, Cohere).

## Fonctionnalités

### Bibliothèque et catalogue

- Les articles sont rangés par catégorie. Chaque compte crée ses propres catégories avec le « + » du menu (par exemple segmentation, reconstruction virtuelle, symétrisation, paléoanthropologie…), et peut les renommer ou les supprimer. Un nouveau compte commence sans aucune catégorie.
- À l'import, Hermione range l'article toute seule dans la catégorie qui lui correspond le mieux parmi celles du compte. Pour le changer de catégorie, glisse-le sur une catégorie du menu de gauche ou choisis-la dans sa fiche.
- Tu peux importer plusieurs PDF d'un coup, depuis le bouton « Importer des PDF » ou en les glissant dans la fenêtre.
- Le catalogue présente toute la bibliothèque sous forme de tableau ou de fiches. Il se trie par titre, année, revue, catégorie, état de lecture ou date d'ajout. Il se filtre par catégorie, état de lecture (à lire, en cours, lu), type de document, période, présence de notes, test validé, PDF manquant ou présence dans Zotero.
- Depuis le catalogue, une sélection d'articles peut être déplacée vers une catégorie, exportée en BibTeX, envoyée vers Zotero ou supprimée.

### Lecture et traduction

- Le menu de gauche donne accès aux outils de lecture : Traduction, Assistant, Vocabulaire, Notes, Sources, Matériel supplémentaire, Métadonnées et Test. Recliquer sur l'outil ouvert referme le panneau pour lire le PDF en grand.
- Clique sur un paragraphe pour le traduire, ou traduis toute la page en cours d'un seul clic. L'option « Traduire en lisant » traduit les pages au fil du défilement.
- Les traductions sont possibles en français, anglais, néerlandais, allemand et portugais. On change de langue depuis le panneau Traduction ; chaque langue est gardée en mémoire séparément.
- Chaque traduction prend la couleur de son paragraphe dans le PDF. Survoler l'un met l'autre en évidence.

### Notes et annotations

- Le surligneur colore un passage du PDF ; on peut y accrocher une note. La zone de texte place une note n'importe où sur la page. Le stylo permet d'écrire ou de dessiner à main levée, à la souris, au stylet ou sur tablette. La gomme efface.
- Raccourcis : V (lecture), H (surligneur), T (texte), D (stylo), E (gomme), Échap pour revenir en lecture.
- Une sélection de texte propose aussi « Surligner », « Surligner et annoter » et « Citer dans mes notes ».
- Le panneau Notes contient un bloc-notes en Markdown, enregistré automatiquement, et la liste de toutes les annotations de l'article, avec un lien vers chacune. Les notes s'exportent en fichier `.md`.

### Vocabulaire

- Double-clique sur un mot, ou sélectionne une expression, dans le PDF ou dans la traduction, puis choisis « Ajouter au vocabulaire ».
- Le terme est surligné dans le PDF et dans sa traduction. Le panneau Vocabulaire donne sa définition, son sens précis dans l'article et quelques notions liées, dans ta langue de travail.

### Assistant

- Un chat pour poser tes questions sur l'article. Les réponses renvoient aux pages concernées, et ces renvois sont cliquables.
- « Expliquer » sur un paragraphe, ou « Demander à l'assistant » sur une sélection, lui envoie directement le passage concerné.
- Si l'article a du matériel supplémentaire lisible (PDF, CSV, texte), l'assistant le lit avec l'article.

### Sources et matériel supplémentaire

- Hermione lit la bibliographie et retrouve, pour chaque référence, la page de l'éditeur (DOI), une version en accès libre quand elle existe, et un lien Google Scholar.
- Le panneau Supp. mat. accueille les fichiers supplémentaires de l'article (PDF, tableurs, CSV, images, vidéos, archives) et des liens (dépôts de données, pages de l'éditeur). Hermione repère aussi dans l'article les liens placés près des mentions de matériel supplémentaire.

### Métadonnées, BibTeX et Zotero

- La notice de chaque article (titre, auteurs, année, type, revue, volume, numéro, pages, éditeur, DOI, URL, mots-clés, clé de citation, résumé) est remplie automatiquement à l'import, puis complétée par Crossref quand le DOI est connu. Elle reste modifiable.
- Chaque article a sa notice BibTeX, à copier ou télécharger. Le catalogue exporte toute la bibliographie, une sélection ou le résultat d'un filtre en un seul fichier `.bib`.
- Zotero fonctionne dans les deux sens. Tu peux importer des références et leurs PDF depuis ta bibliothèque Zotero (toute la bibliothèque ou une collection). Tu peux aussi envoyer un article vers Zotero avec son PDF, et tes notes et annotations sous forme de note Zotero. Les articles envoyés gardent un lien vers leur fiche Zotero, sur le web et dans l'application.

### Test de compréhension et fiche Anytype

- Quand tu as fini de lire, lance un test à choix multiples sur le fond de l'article : question de recherche, méthode, résultats, limites.
- La correction est faite par le code, pas par le modèle. Chaque erreur est expliquée, avec un lien vers la page à relire.
- Avec assez de bonnes réponses, l'article passe en « Lu ». La fiche de lecture est alors créée dans Anytype, avec le tag `info` ou `paléo`. La fiche peut aussi être téléchargée en Markdown.

### Le reste

- Trois thèmes : Gryffondor (rouge et ocre, par défaut), Jour et Nuit. En mode Nuit, une option assombrit aussi les pages du PDF.
- Les réglages de chaque personne (langue de travail, sujet de thèse, nombre de questions du test, Zotero, Anytype) sont enregistrés avec son compte.
- Une sauvegarde complète de la bibliothèque (PDF, notes, annotations, traductions, vocabulaire) se télécharge depuis les Réglages et se réimporte sur un autre compte.

## Utiliser Hermione

1. Ouvre l'adresse de l'application et crée ton compte avec ton adresse e-mail. Confirme-le grâce au lien reçu par e-mail.
2. Importe tes PDF. Le reste se trouve dans le menu de gauche. L'IA fonctionne tout de suite avec la clé partagée.

Chaque compte a droit à un nombre limité de requêtes d'IA par jour sur la clé partagée (400 par défaut). Pour ne pas en dépendre, ajoute ta propre clé Gemini dans **Réglages** : elle est gratuite et se crée sur [Google AI Studio](https://aistudio.google.com/apikey). Elle reste dans ton navigateur et passe avant la clé partagée.

Sans compte, « Continuer sans compte » ouvre Hermione en mode local : tout reste dans le navigateur de cet appareil, et il faut alors sa propre clé Gemini.

## Mettre Hermione en ligne

Hermione est un site statique : il est hébergé gratuitement par GitHub Pages, et les comptes et les données sont gérés par Supabase (offre gratuite).

### 1. Créer la base Supabase

1. Crée un projet sur [supabase.com](https://supabase.com).
2. Dans **SQL Editor**, colle le contenu de [`supabase/schema.sql`](supabase/schema.sql) et exécute-le. Le script crée la table des données et l'espace de stockage des PDF. Il ajoute aussi les règles qui empêchent chaque personne de voir les données des autres.
3. Dans **Authentication › URL Configuration**, renseigne l'adresse du site comme « Site URL » et ajoute-la aux « Redirect URLs ». Par exemple : `https://jajouuuuu.github.io/hermione-granger-research-assistant/`.
4. Dans **Project Settings › API**, note l'URL du projet et la clé publique `anon`. Cette clé peut être publiée sans risque : ce sont les règles de la base qui protègent les données.

### 2. Installer la clé Gemini partagée

La clé reste sur le serveur Supabase : elle n'apparaît jamais dans le site, et seules les personnes connectées à Hermione peuvent s'en servir.

1. Crée une clé sur [Google AI Studio](https://aistudio.google.com/apikey).
2. Dans Supabase, ouvre **Edge Functions › Secrets** et ajoute le secret `GEMINI_API_KEY` avec ta clé. Tu peux aussi ajouter `DAILY_LIMIT`, le nombre de requêtes d'IA autorisées par compte et par jour (400 par défaut, 0 pour ne pas limiter).
3. Dans **Edge Functions**, choisis « Deploy a new function » puis « Via Editor ». Nomme la fonction `gemini`, colle le contenu de [`supabase/functions/gemini/index.ts`](supabase/functions/gemini/index.ts) et déploie-la. Laisse l'option « Verify JWT » activée. Pour une mise à jour, ouvre la fonction existante, remplace son code et redéploie-la.

Avec la ligne de commande Supabase, l'équivalent est :

```bash
npx supabase login
npx supabase secrets set GEMINI_API_KEY=ta-cle --project-ref ton-projet
npx supabase functions deploy gemini --project-ref ton-projet
```

Toutes les requêtes passent par cette clé : son quota gratuit est partagé entre tous les comptes. La limite par compte évite qu'une seule personne épuise le quota de tout le monde.

Quand le modèle principal de Gemini est saturé, Hermione passe automatiquement au modèle rapide (Gemini Flash Lite), qui a son propre quota. Tu peux ajouter d'autres modèles de secours partagés, utilisés dans cet ordre, en créant leurs clés gratuites et en les ajoutant aux secrets des Edge Functions :

| Secret | Service | Remarque |
| --- | --- | --- |
| `MISTRAL_API_KEY` | [Mistral](https://console.mistral.ai) | Hébergé en Europe, quota gratuit généreux. L'offre gratuite peut utiliser les requêtes pour entraîner ses modèles. |
| `GROQ_API_KEY` | [Groq](https://console.groq.com/keys) | Très rapide, pour les tâches courtes (traductions, vocabulaire) : les articles entiers dépassent sa limite gratuite. |
| `OPENROUTER_API_KEY` | [OpenRouter](https://openrouter.ai/settings/keys) | Modèles gratuits variés, environ 50 requêtes par jour. |

Les modèles utilisés peuvent être imposés avec `MISTRAL_MODEL`, `GROQ_MODEL` ou `OPENROUTER_MODEL`, par exemple si un service retire un modèle. Après avoir ajouté un secret, redéploie la fonction `gemini` (même code) pour qu'elle le prenne en compte.

### 3. Publier sur GitHub Pages

1. Dans le dépôt GitHub, va dans **Settings › Pages** et choisis « GitHub Actions » comme source.
2. Dans **Settings › Secrets and variables › Actions › Variables**, crée deux variables : `SUPABASE_URL` et `SUPABASE_ANON_KEY`.
3. Pousse sur la branche `main`. Le workflow `.github/workflows/pages.yml` publie le dossier `web/` en quelques minutes.

Sans ces deux variables, le site fonctionne quand même, en mode local uniquement.

### Limites de l'offre gratuite de Supabase

500 Mo de base de données et 1 Go de fichiers pour l'ensemble des utilisateurs. Un projet gratuit inactif pendant une semaine est mis en pause ; il se relance depuis le tableau de bord Supabase.

## Lancer Hermione sur son ordinateur

Le dossier `web/` se sert avec n'importe quel serveur de fichiers statiques. Avec Python :

```bash
python -m http.server 8000 --directory web
```

Ouvre ensuite http://localhost:8000. Pour utiliser les comptes en local, renseigne `web/config.js` avec l'URL et la clé `anon` de Supabase, et ajoute `http://localhost:8000` aux Redirect URLs de Supabase.

## Récupérer la bibliothèque de l'ancienne version

L'ancienne version tournait avec Python et gardait tout dans le dossier `data/`. Pour transférer ces articles, avec leurs traductions, leur vocabulaire, leurs conversations, leurs tests et leurs catégories :

```bash
python tools/export_for_web.py --data data --output hermione-sauvegarde.json
```

Puis, dans la nouvelle version : **Réglages › Données › Importer une sauvegarde**.

## Clés et confidentialité

- La clé Gemini partagée est un secret du serveur Supabase : le site ne la voit jamais.
- Les clés personnelles (Gemini, OpenRouter, Cohere, Zotero, Anytype) restent dans le navigateur de l'appareil où elles ont été saisies. Elles ne sont jamais envoyées à Supabase.
- Les PDF, notes, annotations et réglages sont stockés dans Supabase. Chaque compte n'a accès qu'à ses propres données.
- Le texte et le PDF des articles sont envoyés au modèle d'IA choisi (Gemini, ou un modèle de secours) pour la traduction, l'assistant, le vocabulaire et le test.
- Anytype est contacté directement sur l'ordinateur de la personne (`http://127.0.0.1:31009`). Si le navigateur bloque cet accès, la fiche se télécharge en Markdown et s'importe à la main dans Anytype.

## Dépannage

| Problème | Solution |
| --- | --- |
| « Aucune IA disponible » | En mode local, ajoute une clé Gemini dans Réglages › Intelligence artificielle. |
| « La clé partagée n'est pas encore installée » | Ajoute le secret `GEMINI_API_KEY` et déploie la fonction `gemini` dans Supabase. |
| « Limite de requêtes par jour atteinte » | La limite par compte de la clé partagée est atteinte : réessaie le lendemain, ou ajoute ta propre clé Gemini. |
| « Aucun modèle n'a pu répondre » | Quota gratuit atteint ou service saturé : attends une minute, ou ajoute une clé OpenRouter de secours. |
| Le lien de confirmation renvoie vers une mauvaise adresse | Vérifie « Site URL » et « Redirect URLs » dans Supabase › Authentication. |
| Le PDF Zotero ne s'importe pas | Le navigateur a été bloqué en téléchargeant le fichier : la référence est importée sans PDF, ouvre-la et choisis « Joindre le PDF ». |
| Anytype ne répond pas | Ouvre l'application Anytype, puis reconnecte-la dans les Réglages, ou utilise « Télécharger la fiche de lecture ». |
| Plus rien ne se charge après une pause | Le projet Supabase gratuit a été mis en pause : relance-le depuis supabase.com. |

## Structure

```
web/
  index.html          page de l'application
  config.js           URL et clé publique Supabase
  css/app.css         thèmes et mise en page
  js/
    boot.js, auth.js  démarrage et connexion
    data/             stockage : Supabase ou navigateur (mode local)
    ai/               modèles d'IA, consignes et schémas de réponse
    pdf/              lecture des PDF, découpage en paragraphes
    services/         traduction, chat, sources, vocabulaire, test, fiches,
                      catégories, notes, matériel supplémentaire, BibTeX,
                      Zotero, Anytype, sauvegardes
    *.js              écrans et panneaux de l'interface
  vendor/             PDF.js, marked, DOMPurify, Supabase, polices
supabase/schema.sql   base de données, règles d'accès et compteur de requêtes
supabase/functions/   fonction serveur qui garde la clé Gemini partagée
tools/                outils de migration
.github/workflows/    publication sur GitHub Pages
```

Les dossiers `app/`, `static/` et `requirements.txt` contiennent l'ancienne version locale en Python. Ils ne servent plus qu'à exporter une ancienne bibliothèque.

## Crédits

- [PDF.js](https://mozilla.github.io/pdf.js/) (Mozilla) pour l'affichage des PDF.
- [Supabase](https://supabase.com) pour les comptes et la synchronisation.
- [marked](https://marked.js.org) et [DOMPurify](https://github.com/cure53/DOMPurify) pour le rendu du Markdown.
- Polices [Alegreya](https://fonts.google.com/specimen/Alegreya), [Alegreya Sans](https://fonts.google.com/specimen/Alegreya+Sans) et [Oooh Baby](https://fonts.google.com/specimen/Oooh+Baby), sous licence SIL Open Font License.
- Métadonnées : [Crossref](https://www.crossref.org), [OpenAlex](https://openalex.org) et [Unpaywall](https://unpaywall.org).
