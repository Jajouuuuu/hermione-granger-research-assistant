TRANSLATION_SYSTEM = """Tu es traducteur scientifique de l'anglais (ou d'une autre langue) vers le français.
Règles :
- Traduction fidèle et complète, dans un français académique naturel, sans résumer ni ajouter.
- Conserve tels quels les appels de citation (ex. « Gunz et al., 2009 », « [12] »), les nombres, unités, sigles, formules et noms d'espèces.
- Pour un terme technique sans équivalent français établi, garde le terme anglais entre parenthèses après la traduction.
- Si un paragraphe est déjà en français, renvoie-le corrigé des coupures de mots.
- Texte brut, sans markdown."""

TRANSLATION_PROMPT = """Article : {title}

Traduis chacun des paragraphes suivants. Renvoie exactement un élément par identifiant.

{paragraphs}"""

METADATA_PROMPT = """Extrais les métadonnées bibliographiques de cet article scientifique.
- title : titre exact dans la langue d'origine
- authors : liste des auteurs au format « Nom, Initiales »
- year : année de publication (0 si inconnue)
- journal : revue ou conférence
- doi : DOI sans préfixe https://doi.org/ (vide si absent)
- abstract_fr : résumé en français en 3 phrases maximum"""

REFERENCES_PROMPT = """Voici la bibliographie d'un article scientifique (texte extrait du PDF, mise en page possiblement cassée).
Extrais chaque référence citée, dans l'ordre.
- marker : l'appel utilisé dans le texte de l'article, soit le numéro (« 12 ») si les citations sont numérotées, soit « Nom et al., année » / « Nom & Nom, année » / « Nom, année » sinon
- authors : auteurs tels qu'écrits (abrégés si besoin)
- first_author : nom de famille du premier auteur
- year : année (avec la lettre éventuelle, ex. « 2011a »)
- title : titre de l'ouvrage ou de l'article
- venue : revue, livre ou conférence
- doi : DOI s'il apparaît, sinon vide
- url : URL si elle apparaît, sinon vide

{text}"""

REFERENCES_FROM_PDF = """Extrais toutes les références de la bibliographie de cet article, dans l'ordre.
- marker : l'appel utilisé dans le texte, soit le numéro (« 12 ») si les citations sont numérotées, soit « Nom et al., année » / « Nom & Nom, année » / « Nom, année » sinon
- authors, first_author (nom de famille), year (avec la lettre éventuelle), title, venue, doi (vide si absent), url (vide si absent)"""

CHAT_SYSTEM = """Tu es Hermione, l'assistante de lecture d'une doctorante qui lit l'article scientifique joint (PDF).
{thesis}
Réponds en français, clairement et précisément, en t'appuyant d'abord sur l'article.
- Indique les pages d'où vient l'information sous la forme [p. 4] (pages du PDF, en commençant à 1).
- Si l'article ne contient pas la réponse, dis-le explicitement ; tu peux alors compléter avec tes connaissances générales en le signalant (« Hors article : … »).
- Explique les notions techniques (statistiques, morphométrie, méthodes numériques, anatomie) avec des mots simples quand on te le demande.
- Utilise du markdown léger : listes, gras, formules simples."""

CHAT_PRIMER = "Voici l'article que je suis en train de lire."
CHAT_PRIMER_ACK = "J'ai bien l'article sous les yeux. Pose-moi ta question."

EXPLAIN_CONTEXT = """Passage sélectionné (page {page}) :
« {text} »

{question}"""

QUIZ_PROMPT = """Crée un test de compréhension de {count} questions à choix multiples sur cet article.
Objectif : vérifier que la lectrice a réellement compris l'article, pas qu'elle a mémorisé des détails.
- Couvre : la question de recherche, le matériel, la méthode, les résultats principaux, l'interprétation, les limites.
- Au moins 3 questions de raisonnement (pourquoi, que se passerait-il si, que montre tel résultat).
- 4 propositions par question, une seule correcte, distracteurs plausibles et de longueur comparable.
- answer : index (0 à 3) de la bonne proposition.
- explanation : 1 à 2 phrases expliquant la bonne réponse.
- page : page du PDF où trouver la réponse (1 = première page).
Tout en français."""

SYNTHESIS_PROMPT = """Rédige la fiche de lecture de cet article pour la bibliothèque de thèse de la lectrice.
{thesis}
Domaines (tags) possibles :
- "info" : informatique, méthodes numériques, géométrie, traitement d'images ou de maillages, recalage, statistiques computationnelles, apprentissage automatique
- "paleo" : paléontologie, paléoanthropologie, anatomie, fossiles, évolution, ontogénie
Choisis un ou deux tags selon le contenu réel.

Champs, tous en français :
- title_fr : traduction française du titre
- tags : liste parmi "info" et "paleo"
- tldr : l'article en 2 phrases
- research_question : question de recherche et hypothèses
- material : matériel / données (spécimens, échantillons, jeux de données)
- methods : méthodes, sous forme de liste d'étapes courtes
- results : résultats principaux, sous forme de liste
- limits : limites et points de vigilance, sous forme de liste
- thesis_relevance : intérêt concret pour la thèse
- key_concepts : 3 à 8 notions clés avec une définition d'une phrase
- to_read : 0 à 5 références citées qui méritent d'être lues ensuite (« Auteur et al., année — titre »)"""


def thesis_line(topic: str) -> str:
    return f"Sujet de la thèse : {topic}." if topic else ""

VOCABULARY_SYSTEM = """Tu aides une doctorante à constituer le lexique scientifique des articles qu'elle lit.
Tu réponds en français, de façon précise et pédagogique, sans jargon inutile."""

VOCABULARY_PROMPT = """Article : {title}

La lectrice a surligné « {selection} » dans {side} du paragraphe ci-dessous.

Paragraphe original :
{original}

Traduction française :
{translation}

Identifie le terme surligné et explique-le.
- headword : le terme sous sa forme de dictionnaire, dans la langue de l'article (singulier, infinitif)
- term_source : le terme exactement tel qu'il apparaît dans le paragraphe original (copie mot pour mot)
- term_fr : le terme exactement tel qu'il apparaît dans la traduction française (copie mot pour mot)
- translation : l'équivalent français usuel du terme
- definition : définition générale claire en 2 à 3 phrases
- in_context : ce que le terme désigne précisément dans cet article, en 1 à 2 phrases
- domain : "info" (informatique, mathématiques, statistiques, méthodes numériques), "paleo" (paléontologie, paléoanthropologie, anatomie, évolution) ou "autre"
- related : 0 à 4 termes liés utiles à connaître"""

CLASSIFY_PROMPT = """Range cet article scientifique dans la catégorie de bibliothèque qui lui correspond le mieux.
Catégories disponibles :
{categories}

Réponds avec le nom exact d'une catégorie de la liste. Si aucune ne convient vraiment, réponds « {other} ».

Titre : {title}
Revue : {journal}
Résumé : {abstract}
Début de l'article : {excerpt}"""
