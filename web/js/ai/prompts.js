import { s } from "./schema.js";

export const thesisLine = (topic) => (topic ? `Sujet de la thèse : ${topic}.` : "");

export const TRANSLATION_SYSTEM = (lang) => `Tu es traducteur scientifique, de n'importe quelle langue vers le ${lang}.
Règles :
- Traduction fidèle et complète, dans un ${lang} académique naturel, sans résumer ni ajouter.
- Conserve tels quels les appels de citation (ex. « Gunz et al., 2009 », « [12] »), les nombres, unités, sigles, formules et noms d'espèces.
- Pour un terme technique sans équivalent établi en ${lang}, garde le terme d'origine entre parenthèses après la traduction.
- Si un paragraphe est déjà en ${lang}, renvoie-le corrigé des coupures de mots.
- Texte brut, sans markdown.`;

export const TRANSLATION_PROMPT = (title, paragraphs, lang) => `Article : ${title}

Traduis en ${lang} chacun des paragraphes suivants. Renvoie exactement un élément par identifiant.

${paragraphs}`;

export const TRANSLATION_SCHEMA = s.obj({ items: s.list(s.obj({ id: s.str(), text: s.str() })) });

export const METADATA_PROMPT = (lang) => `Extrais les métadonnées bibliographiques de cet article scientifique.
- title : titre exact dans la langue d'origine
- authors : liste des auteurs au format « Nom, Prénom » (ou « Nom, Initiales »)
- year : année de publication (0 si inconnue)
- journal : revue, livre ou conférence
- volume, issue, pages : vides si absents (pages au format « 123-145 »)
- publisher : éditeur s'il est indiqué
- doi : DOI sans préfixe https://doi.org/ (vide si absent)
- type : "article", "conference", "chapter", "book", "thesis", "preprint" ou "other"
- keywords : 3 à 8 mots-clés de l'article (ceux de l'article s'il en donne)
- abstract : résumé original de l'article (copie, vide s'il n'y en a pas)
- summary : résumé en ${lang} en 3 phrases maximum`;

export const METADATA_SCHEMA = s.obj({
  title: s.str(),
  authors: s.list(s.str()),
  year: s.int(),
  journal: s.str(),
  volume: s.str(),
  issue: s.str(),
  pages: s.str(),
  publisher: s.str(),
  doi: s.str(),
  type: s.enumOf(["article", "conference", "chapter", "book", "thesis", "preprint", "other"]),
  keywords: s.list(s.str()),
  abstract: s.str(),
  summary: s.str(),
});

const REFERENCE_FIELDS = `- marker : l'appel utilisé dans le texte de l'article, soit le numéro (« 12 ») si les citations sont numérotées, soit « Nom et al., année » / « Nom & Nom, année » / « Nom, année » sinon
- authors : auteurs tels qu'écrits (abrégés si besoin)
- first_author : nom de famille du premier auteur
- year : année (avec la lettre éventuelle, ex. « 2011a »)
- title : titre de l'ouvrage ou de l'article
- venue : revue, livre ou conférence
- doi : DOI s'il apparaît, sinon vide
- url : URL si elle apparaît, sinon vide`;

export const REFERENCES_PROMPT = (text) => `Voici la bibliographie d'un article scientifique (texte extrait du PDF, mise en page possiblement cassée).
Extrais chaque référence citée, dans l'ordre.
${REFERENCE_FIELDS}

${text}`;

export const REFERENCES_FROM_PDF = `Extrais toutes les références de la bibliographie de cet article, dans l'ordre.
${REFERENCE_FIELDS}`;

export const REFERENCES_SCHEMA = s.obj({
  references: s.list(
    s.obj({ marker: s.str(), authors: s.str(), first_author: s.str(), year: s.str(), title: s.str(), venue: s.str(), doi: s.str(), url: s.str() }),
  ),
});

export const CHAT_SYSTEM = (thesis, lang, withSupplements) => `Tu es Hermione, l'assistante de lecture d'une chercheuse qui lit l'article scientifique joint (PDF)${withSupplements ? ", accompagné de son matériel supplémentaire" : ""}.
${thesis}
Réponds en ${lang}, clairement et précisément, en t'appuyant d'abord sur l'article.
- Indique les pages d'où vient l'information sous la forme [p. 4] (pages du PDF de l'article, en commençant à 1). Pour le matériel supplémentaire, cite son nom (ex. « Supp. Table S2 »).
- Si l'article ne contient pas la réponse, dis-le explicitement ; tu peux alors compléter avec tes connaissances générales en le signalant (« Hors article : … »).
- Explique les notions techniques avec des mots simples quand on te le demande.
- Utilise du markdown léger : listes, gras, formules simples.`;

export const CHAT_PRIMER = "Voici l'article que je suis en train de lire.";
export const CHAT_PRIMER_ACK = "J'ai bien l'article sous les yeux. Pose-moi ta question.";

export const EXPLAIN_CONTEXT = (page, text, question) => `Passage sélectionné (page ${page}) :
« ${text} »

${question}`;

export const QUIZ_PROMPT = (count, lang) => `Crée un test de compréhension de ${count} questions à choix multiples sur cet article.
Objectif : vérifier que la lectrice a réellement compris l'article, pas qu'elle a mémorisé des détails.
- Couvre : la question de recherche, le matériel, la méthode, les résultats principaux, l'interprétation, les limites.
- Au moins 3 questions de raisonnement (pourquoi, que se passerait-il si, que montre tel résultat).
- 4 propositions par question, une seule correcte, distracteurs plausibles et de longueur comparable.
- answer : index (0 à 3) de la bonne proposition.
- explanation : 1 à 2 phrases expliquant la bonne réponse.
- page : page du PDF où trouver la réponse (1 = première page).
Tout en ${lang}.`;

export const QUIZ_SCHEMA = s.obj({
  questions: s.list(s.obj({ question: s.str(), choices: s.list(s.str()), answer: s.int(), explanation: s.str(), page: s.int() })),
});

export const SYNTHESIS_PROMPT = (thesis, lang) => `Rédige la fiche de lecture de cet article pour la bibliothèque de thèse de la lectrice.
${thesis}
Domaines (tags) possibles :
- "info" : informatique, méthodes numériques, géométrie, traitement d'images ou de maillages, recalage, statistiques computationnelles, apprentissage automatique
- "paleo" : paléontologie, paléoanthropologie, anatomie, fossiles, évolution, ontogénie
Choisis un ou deux tags selon le contenu réel.

Champs, tous en ${lang} :
- title_translated : traduction du titre
- tags : liste parmi "info" et "paleo"
- tldr : l'article en 2 phrases
- research_question : question de recherche et hypothèses
- material : matériel / données (spécimens, échantillons, jeux de données)
- methods : méthodes, sous forme de liste d'étapes courtes
- results : résultats principaux, sous forme de liste
- limits : limites et points de vigilance, sous forme de liste
- thesis_relevance : intérêt concret pour la thèse
- key_concepts : 3 à 8 notions clés avec une définition d'une phrase
- to_read : 0 à 5 références citées qui méritent d'être lues ensuite (« Auteur et al., année — titre »)`;

export const SYNTHESIS_SCHEMA = s.obj({
  title_translated: s.str(),
  tags: s.list(s.str()),
  tldr: s.str(),
  research_question: s.str(),
  material: s.str(),
  methods: s.list(s.str()),
  results: s.list(s.str()),
  limits: s.list(s.str()),
  thesis_relevance: s.str(),
  key_concepts: s.list(s.obj({ term: s.str(), definition: s.str() })),
  to_read: s.list(s.str()),
});

export const VOCABULARY_SYSTEM = (lang) => `Tu aides une chercheuse à constituer le lexique scientifique des articles qu'elle lit.
Tu réponds en ${lang}, de façon précise et pédagogique, sans jargon inutile.`;

export const VOCABULARY_PROMPT = ({ title, selection, side, original, translation, lang }) => `Article : ${title}

La lectrice a surligné « ${selection} » dans ${side} du paragraphe ci-dessous.

Paragraphe original :
${original}

Traduction en ${lang} :
${translation}

Identifie le terme surligné et explique-le.
- headword : le terme sous sa forme de dictionnaire, dans la langue de l'article (singulier, infinitif)
- term_source : le terme exactement tel qu'il apparaît dans le paragraphe original (copie mot pour mot)
- term_target : le terme exactement tel qu'il apparaît dans la traduction (copie mot pour mot, vide s'il n'y a pas de traduction)
- translation : l'équivalent usuel du terme en ${lang}
- definition : définition générale claire en 2 à 3 phrases, en ${lang}
- in_context : ce que le terme désigne précisément dans cet article, en 1 à 2 phrases, en ${lang}
- domain : "info" (informatique, mathématiques, statistiques, méthodes numériques), "paleo" (paléontologie, paléoanthropologie, anatomie, évolution) ou "autre"
- related : 0 à 4 termes liés utiles à connaître`;

export const VOCABULARY_SCHEMA = s.obj({
  headword: s.str(),
  term_source: s.str(),
  term_target: s.str(),
  translation: s.str(),
  definition: s.str(),
  in_context: s.str(),
  domain: s.enumOf(["info", "paleo", "autre"]),
  related: s.list(s.str()),
});

export const CLASSIFY_PROMPT = ({ categories, other, title, journal, abstract, excerpt }) => `Range cet article scientifique dans la catégorie de bibliothèque qui lui correspond le mieux.
Catégories disponibles :
${categories}

Réponds avec le nom exact d'une catégorie de la liste. Si aucune ne convient vraiment, réponds « ${other} ».

Titre : ${title}
Revue : ${journal}
Résumé : ${abstract}
Début de l'article : ${excerpt}`;

export const CLASSIFY_SCHEMA = s.obj({ category: s.str() });
