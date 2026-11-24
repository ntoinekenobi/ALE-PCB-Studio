# Audit open source

> Mise à jour ALP-0B, 24/11/2026 : l’architecture générale a été validée et un prototype de qualification existe désormais. Ce document conserve la spécification/l’étude initiale ; les constats exécutés, versions épinglées et restrictions actuelles sont dans [QUALIFICATION_REPORT.md](QUALIFICATION_REPORT.md). Le pilotage matériel et la phase suivante restent non démarrés.


Consultation : **24 novembre 2026**, phase 0. Les dates GitHub ci-dessous sont en UTC. L’audit repose sur les dépôts, manifestes, licences, sources ciblées et publications des auteurs. Aucun de ces logiciels n’a été exécuté, compilé ou testé sur une CNC pendant cette phase.

## 1. Méthode et portée des conclusions

Une publication récente prouve une activité observée, pas la fiabilité des parcours ni la pérennité du mainteneur. Les branches par défaut, derniers commits et dernières releases non préliminaires ont été consultés directement par l’API GitHub ; les résultats de recherche indexés, parfois plus anciens, n’ont pas servi à dater les versions finales du tableau.

Les valeurs `pushed_at` et `updated_at` ne sont pas assimilées à la date du dernier changement de code : elles peuvent refléter d’autres branches ou métadonnées. Les références examinées sont enregistrées ci-dessous. Les liens de fichiers utilisant une branche restent évolutifs ; le commit du tableau fournit le point de comparaison à figer en phase 1.

Niveaux de preuve : **observé** = contenu consulté ; **annoncé** = fonctionnalité décrite par l’auteur ; **proposé** = décision ALE ; **à qualifier** = intégration ou résultat non testé. L’existence de tests dans un dépôt n’implique pas qu’ils aient été exécutés ici.

## 2. Les sept projets demandés

| Projet et dépôt identifié | Dernier commit observé sur branche par défaut | Dernière release non préliminaire observée | Licence principale | Conclusion de maintenance |
| --- | --- | --- | --- | --- |
| [pcb2gcode](https://github.com/pcb2gcode/pcb2gcode) | 2026-11-22, [`83912e4`](https://github.com/pcb2gcode/pcb2gcode/commit/83912e4b503e7132c3b0ffcef2fab3c50888b800), `master` | [v3.1.0](https://github.com/pcb2gcode/pcb2gcode/releases/tag/v3.1.0), 2026-10-28 | GPL-3.0 | Dépôt non archivé, développement et release récents |
| [PCB TraceMill](https://github.com/aazriel/pcbtracemill) | 2026-11-24, [`6133dae`](https://github.com/aazriel/pcbtracemill/commit/6133daef5c340c083258251ee2e01aba4aebbe43), `main` | [v0.1.2](https://github.com/aazriel/pcbtracemill/releases/tag/v0.1.2), 2026-11-19 | MIT | Actif et jeune ; faible recul de validation indépendant |
| [G-PCB](https://github.com/ToxaToxaToxa/G-PCB) | 2026-11-22, [`ccc5b4b`](https://github.com/ToxaToxaToxa/G-PCB/commit/ccc5b4bb74de1f95d1e4441986e8c5642fb072e6), `master` | [v1.0.15](https://github.com/ToxaToxaToxa/G-PCB/releases/tag/v1.0.15), 2026-11-22 | GPL-3.0-only dans le manifeste | Actif ; dernier commit observé documentaire, ne prouve pas à lui seul une évolution du moteur |
| [FlatCAM historique](https://flatcam.org/) / [jpcgt/flatcam](https://bitbucket.org/jpcgt/flatcam) | Non vérifiable directement dans cette session | Non vérifiée | MIT historique, réserve détaillée ci-dessous | Existence officielle confirmée ; état actuel du dépôt Bitbucket non conclu |
| [Candle](https://github.com/Denvi/Candle) | 2026-11-21, [`0c28124`](https://github.com/Denvi/Candle/commit/0c28124394290d00d5b5c2eac94ca0de651f8de2), `master` | [v11.11](https://github.com/Denvi/Candle/releases/tag/v11.11), 2026-11-21 | GPL-3.0 | Activité actuelle observée ; ne pas le présenter comme figé à 1.1.7 |
| [bCNC](https://github.com/vlachoudis/bCNC) | 2026-11-10, [`24540c5`](https://github.com/vlachoudis/bCNC/commit/24540c5cc4c666962327a4966f7f3c8825def7e6), `master` | [tag `pypi`](https://github.com/vlachoudis/bCNC/releases/tag/pypi), 2025-03-27 | GPL-2.0 au dépôt ; fichier MIT également présent | Activité du code récente ; release GitHub plus ancienne, pas nécessairement dernière version PyPI |
| [UGS](https://github.com/winder/Universal-G-Code-Sender) | 2026-11-14, [`76cc42b`](https://github.com/winder/Universal-G-Code-Sender/commit/76cc42b55d407b49a9aece7f11eaf3922fce0503), `master` | [v2.1.30](https://github.com/winder/Universal-G-Code-Sender/releases/tag/v2.1.30), 2026-11-09 | GPL-3.0 | Développement et publications récents |

### pcb2gcode

Outil natif de référence pour isolation, routage et perçage. Le [CMakeLists.txt](https://github.com/pcb2gcode/pcb2gcode/blob/master/CMakeLists.txt) examiné utilise C++17, CMake, Boost `program_options`, `libgerbv` et nlohmann/json ; GEOS est optionnel. La [licence](https://github.com/pcb2gcode/pcb2gcode/blob/master/COPYING) est GPL v3.

**Réutilisation proposée :** exécutable externe de comparaison en développement, avec mêmes fichiers, outils et tolérances. Ses sorties constituent une seconde référence, pas une vérité absolue. Importer son moteur dans le navigateur exigerait un portage WASM et le traitement des dépendances natives, ainsi que des obligations de redistribution GPL. Ce n’est pas la voie initiale pour un produit statique léger. `libgerbv` est une solution existante de parsing à considérer pour un outil natif de validation, pas à réécrire.

### PCB TraceMill

Le [manifeste](https://github.com/aazriel/pcbtracemill/blob/main/package.json) expose Electron, React, TypeScript, Vite, `clipper2-ts`, Comlink, Three.js, Earcut, Delaunator et JSZip. La [licence MIT](https://github.com/aazriel/pcbtracemill/blob/main/LICENSE) a été lue. L’arborescence sépare `src/core`, renderer et workers, avec tests unitaires et fichiers de référence. Le cœur est le candidat le plus proche du besoin Web ; l’application complète utilise Electron et n’est pas directement un site statique.

Fichiers ciblés effectivement examinés :

| Module | Preuve et intérêt | Adaptation ALE nécessaire |
| --- | --- | --- |
| Gerber | [`src/core/gerber/parser.ts`](https://github.com/aazriel/pcbtracemill/blob/main/src/core/gerber/parser.ts), tokenizer/macros présents dans l’arbre | Le parseur intercepte certaines erreurs et renvoie des avertissements ; unités/format peuvent avoir des valeurs de repli. Transformer toute ambiguïté géométrique en blocage CAM |
| Excellon | [`src/core/excellon/index.ts`](https://github.com/aazriel/pcbtracemill/blob/main/src/core/excellon/index.ts) | Inférence d’unités et formats par défaut observée ; exiger métadonnées explicites ou choix utilisateur tracé, puis reparser |
| Géométrie | [`src/core/geometry/index.ts`](https://github.com/aazriel/pcbtracemill/blob/main/src/core/geometry/index.ts) | Adaptateur Clipper2, échelle 10 000/mm et approximation d’arcs 0,005 mm observées ; qualification des tolérances, imbrications et bornes numériques |
| Isolation | [`src/core/toolpath/isolate.ts`](https://github.com/aazriel/pcbtracemill/blob/main/src/core/toolpath/isolate.ts) | Réutiliser offsets et organisation ; différer le mode avancé de lignes médianes, valider le cuivre balayé et les bords du brut |
| Inaccessibilité | [`src/core/toolpath/gaps.ts`](https://github.com/aazriel/pcbtracemill/blob/main/src/core/toolpath/gaps.ts) | Comparaison d’éléments cuivre distincts ; compléter la qualification par rainures d’un même îlot et cuivre résiduel |
| Hauteur | [`grid.ts`](https://github.com/aazriel/pcbtracemill/blob/main/src/core/heightmap/grid.ts), [`apply.ts`](https://github.com/aazriel/pcbtracemill/blob/main/src/core/heightmap/apply.ts) | Réutilisation mathématique envisageable ; ne pas reprendre les valeurs de coupe/palpage ni le post-traitement permissif des rapides. ALE compense son modèle de mouvements avant émission |
| Postprocesseur | [`src/core/post/dialects.ts`](https://github.com/aazriel/pcbtracemill/blob/main/src/core/post/dialects.ts) | Le profil GRBL désactive les cycles de perçage mais conserve certaines options machine ; imposer une liste de commandes GRBL autorisées, sans macros libres ni changeur d’outil |

**Décision : candidat prioritaire conditionnel**, pas dépendance de production déjà approuvée. Extraire seulement le sous-ensemble nécessaire, ses types et ses tests, figer le commit, conserver copyright/licence et tracer les modifications. Prouver l’absence d’imports Node/Electron dans la fermeture de dépendances du cœur retenu. Ne pas reprendre l’interface, les mises à jour réseau, les presets machine ou les heuristiques sans examen. Les tests amont sont des ressources à compléter, pas une homologation de CNC 3018.

### G-PCB

Le [README](https://github.com/ToxaToxaToxa/G-PCB) présente un assistant PCB fondé sur gSender. Le [manifeste](https://github.com/ToxaToxaToxa/G-PCB/blob/master/package.json) inclut React, Electron, serveur Node/Express, `serialport`, Socket.IO, `clipper-lib`, `gcode-parser` et `gcode-interpreter`. Les fonctions PCB sont organisées dans `PcbWizard`, `PcbMilling` et `HeightMap`, avec tests.

La détection automatique GitHub renvoie `NOASSERTION`, mais le [fichier LICENSE](https://github.com/ToxaToxaToxa/G-PCB/blob/master/LICENSE) et le manifeste indiquent GPL v3, ce dernier précisant `GPL-3.0-only`. Les fixtures ont des provenances/licences propres à examiner.

**Réutilisation :** excellent comparatif du parcours opérateur, des changements d’outils et de la validité des cartes. Certains modules TypeScript seraient techniquement extractibles, mais leur intégration imposerait une stratégie GPL compatible. Le serveur et `serialport` natif ne remplacent pas Web Serial dans une page statique. Pas de copie directe dans la voie permissive proposée.

### FlatCAM : historique et continuation à distinguer

Le [site officiel](https://flatcam.org/download) désigne toujours Bitbucket `jpcgt/flatcam`. Sa [documentation d’installation historique](https://flatcam.org/manual/installation.html) mentionne Python 2.7, PyQt4, NumPy, Matplotlib, Shapely/GEOS et RTree/SpatialIndex ; elle n’établit pas les dépendances de toutes les branches bêta.

Les accès directs au dépôt, à sa licence et à l’API de commits Bitbucket n’ont pas abouti ici. **Il serait incorrect de conclure que FlatCAM est abandonné ou de donner une date récente non vérifiée.** La licence MIT historique est corroborée par le [fichier du fork Denvi](https://github.com/Denvi/FlatCAM/blob/master/LICENSE) et la filiation ci-dessous ; le snapshot historique exact doit être revérifié avant toute copie.

Une continuation distincte a été vérifiée : [FlatCAM Evo, MariusAdrian88/FlatCAM_Evo](https://github.com/MariusAdrian88/FlatCAM_Evo), non archivé, commit [`c948622`](https://github.com/MariusAdrian88/FlatCAM_Evo/commit/c948622f6b906f9910990d7bafbfb3012be21350) du 2026-11-23 et [release v1.10](https://github.com/MariusAdrian88/FlatCAM_Evo/releases/tag/v1.10) du 2026-11-22. Sa [licence MIT](https://github.com/MariusAdrian88/FlatCAM_Evo/blob/main/LICENSE) crédite les auteurs FlatCAM/Evo. Les [dépendances](https://github.com/MariusAdrian88/FlatCAM_Evo/blob/main/requirements.txt) comprennent Python ≥ 3.10, PyQt6, Shapely ≥ 2, NumPy, RTree, VisPy et plusieurs bibliothèques graphiques/géospatiales.

**Réutilisation :** comparer import, isolation, perçage et découpe avec Evo ; conserver FlatCAM comme référence de workflow. Les moteurs Python et dépendances natives ne sont pas directement des modules navigateur. Leur traduction/embarquement serait coûteux. La licence MIT du code applicatif ne donne pas automatiquement une licence permissive aux dépendances Qt/Python distribuées avec lui.

### Candle

Le [README courant](https://github.com/Denvi/Candle/blob/master/readme.md) et les publications montrent une évolution récente du sender. Le [manifeste vcpkg](https://github.com/Denvi/Candle/blob/master/vcpkg.json) utilise Qt5 avec SerialPort/Script/Multimedia et SQLite ; le projet est C++/Qt avec rendu OpenGL. [Licence GPL v3](https://github.com/Denvi/Candle/blob/master/LICENSE).

**Réutilisation :** comparaison du pilotage, visualisation G-Code, jog et carte de hauteur. Les interfaces série Qt et widgets ne sont pas réutilisables directement en React/Web Serial. Pas de portage du sender complet. Ses commandes ou mécanismes d’automatisation ne seront pas utilisés pendant cette étude.

### bCNC

Sender/éditeur avec autoleveling. Le [README](https://github.com/vlachoudis/bCNC/blob/master/README.md) avertit explicitement d’incertitudes actuelles sur macOS. Les [dépendances consultées](https://github.com/vlachoudis/bCNC/blob/master/requirements.txt) comprennent pyserial, NumPy, Pillow, OpenCV, svgelements, tkinter-gl, PyOpenGL et pyglm ; Tkinter est également requis par l’application.

Le [texte principal est GPL v2](https://github.com/vlachoudis/bCNC/blob/master/LICENSE.md), et un fichier `LICENSE.MIT` existe aussi : il faut déterminer le périmètre fichier par fichier, sans supposer le projet entier permissif ou la compatibilité automatique GPL v2/v3.

**Réutilisation :** référence d’autoleveling et de gestion série ; vérifier les comportements via tests comparatifs futurs. Pas de dépendance Python runtime dans ALE et pas de traduction copiée de code GPL dans un module annoncé MIT.

### UGS — Universal G-Code Sender

Le [README](https://github.com/winder/Universal-G-Code-Sender) décrit un sender Java, notamment JSSC/jSerialComm, JogAmp/OpenGL, plateforme NetBeans, JTS et Batik. Le [POM](https://github.com/winder/Universal-G-Code-Sender/blob/master/pom.xml) expose cette chaîne de dépendances et la [licence GPL v3](https://github.com/winder/Universal-G-Code-Sender/blob/master/COPYING). Le paquet « all platforms » de la release actuelle indique Java 25 : ne pas reprendre automatiquement d’anciens prérequis Java.

**Réutilisation :** outil indépendant de comparaison du G-Code, des états et du streaming sur banc ultérieur. Son cœur Java et ses bibliothèques série n’ont pas d’intégration directe dans le navigateur. Pas de serveur UGS obligatoire ni de dépendance d’exécution pour ALE.

## 3. Bibliothèques et primitives réutilisables

| Besoin | Candidat, licence et état observé | Décision proposée |
| --- | --- | --- |
| Parsing Gerber / Excellon | Cœur TraceMill, MIT ; tests spécifiques dans `tests/unit/gerber` et `tests/unit/excellon` | Premier candidat, mode strict ALE et corpus de conformité obligatoires |
| Parsing alternatif | [tracespace](https://github.com/tracespace/tracespace), MIT, branche v5 | Secours/comparateur seulement ; voir réserve de maintenance |
| Booléens et offsets | [clipper2-ts](https://github.com/countertype/clipper2-ts), BSL-1.0 | Premier candidat Web, derrière `GeometryKernel`, version exacte après qualification |
| Moteur géométrique alternatif | [Clipper2-WASM](https://github.com/ErikSom/Clipper2-WASM), BSL-1.0 | Secours si performances/précision du port TS insuffisantes ; mesurer coûts mémoire et liaison WASM |
| Clipper2 natif de référence | [PolyClipping/Clipper2](https://github.com/PolyClipping/Clipper2), BSL-1.0 | Comparaison différentielle et suivi du nouvel amont |
| Isolation et ordre des parcours | Sous-ensemble `toolpath` de TraceMill | Réutiliser, tester ; pas de nouvel algorithme booléen ni de nouveau moteur d’offset |
| Génération G-Code | `post` de TraceMill + adaptateur GRBL restrictif | Émettre à partir d’un modèle de mouvements ; refuser les commandes hors profil |
| Communication GRBL | Web Serial natif + [protocole officiel](https://github.com/gnea/grbl/blob/master/doc/markdown/interface.md) | Petite couche ALE testée ; aucun sender JS existant audité ne constitue un pilote Web autonome qualifié |
| Planéité | Mathématiques `heightmap` de TraceMill ; comparateurs bCNC/Candle/G-PCB | Réutilisation ciblée ; bilinéaire sur grille régulière, limites strictes et orchestration ALE |
| CAM natif de comparaison | pcb2gcode, FlatCAM Evo | Outils de développement séparés, pas prérequis utilisateurs |

### tracespace

Le [README v5](https://github.com/tracespace/tracespace/blob/v5/README.md), commit [`64bd2ab`](https://github.com/tracespace/tracespace/commit/64bd2ab74e6dde92aec54052893317d1b80b3ecc) du 2025-01-20, annonce une pause indéfinie et l’arrêt de l’acceptation des PR v5. La branche `main` contient v4 ; le parseur `@tracespace/parser` appartient à la génération v5, alors que v4 utilise notamment `gerber-parser`/`gerber-plotter`.

Ne pas mélanger leurs API ni présenter v5 comme version stabilisée maintenue. Il s’agit d’une chaîne de parsing/rendu, pas d’un moteur CAM d’isolation. Un fork ou snapshot peut servir de comparateur si sa licence et son corpus sont conservés. Aucun résultat géométrique ne sera obtenu en reparsant une image SVG de rendu.

### Clipper2 et ses ports

L’ancien dépôt [AngusJohnson/Clipper2](https://github.com/AngusJohnson/Clipper2/blob/main/README.md) est archivé et annonce le transfert vers **PolyClipping/Clipper2**. Ce transfert est une information de maintenance, pas un abandon de la famille Clipper2.

| Composant | Snapshot observé | Version déclarée / particularités |
| --- | --- | --- |
| PolyClipping/Clipper2 | [`884ba82`](https://github.com/PolyClipping/Clipper2/commit/884ba821abc002d895ce72dcc21fe139c207229f), 2026-11-12 | Amont C++ ; BSL-1.0 |
| countertype/clipper2-ts | [`f930d5a`](https://github.com/countertype/clipper2-ts/commit/f930d5a5e1d2c45711dc15bd0c5a8ef3125a0b8a), 2026-11-07 | [Manifeste](https://github.com/countertype/clipper2-ts/blob/main/package.json) `2.0.1-19`, ESM, pas de dépendances runtime déclarées ; BSL-1.0 |
| ErikSom/Clipper2-WASM | [`3c244f3`](https://github.com/ErikSom/Clipper2-WASM/commit/3c244f3edd0adae6c851460fc409c15f3d235395), 2026-05-18 | [Manifeste](https://github.com/ErikSom/Clipper2-WASM/blob/main/clipper2-wasm/package.json) `0.4.0`, Emscripten ; BSL-1.0 |

Le port TypeScript est déjà employé par TraceMill et annonce suivre le nouvel amont. Le paquet a été renommé de `@countertype/clipper2-ts` vers `clipper2-ts` ; éviter le vieux nom par inadvertance. **Une version dans un manifeste Git n’est pas une preuve de disponibilité ni de contenu identique sur npm.** En phase 1, vérifier le paquet réellement résolu, son intégrité, son commit, sa licence et la correspondance des tests ; créer ensuite le lockfile.

Le wrapper WASM ajoute un chargement binaire, une gestion de mémoire et une chaîne de construction ; sa synchronisation avec l’amont doit être vérifiée. La voie TS est retenue pour réduire le coût d’extraction, sous condition de résultats géométriques et de performances suffisants. Clipper1/`clipper-lib`, utilisé par G-PCB, reste un comparateur possible, sans être privilégié pour une nouvelle intégration.

## 4. Politique de réutilisation et licences

Proposition : code ALE original sous MIT, dépendances runtime permissives lorsque cela répond au besoin. **Décision de licence à valider avant incorporation**, pas de fichier LICENSE créé en phase 0.

- Pour chaque module extrait : dépôt, commit exact, chemin, licence, copyright, modifications et tests associés dans un futur registre `THIRD_PARTY_NOTICES`.
- Vérifier toutes les dépendances réellement embarquées, y compris transitives, assets, polices et fixtures. La licence du dépôt parent n’est pas suffisante.
- Conserver les notices MIT/Boost applicables. Un paquet forké localement exige un suivi des corrections amont et un responsable identifié.
- Une copie/traduction de code GPL ou l’intégration d’une bibliothèque GPL demande une analyse de compatibilité de l’ensemble distribué. Le découpage en workers ne résout pas à lui seul cette question.
- L’usage séparé d’un outil GPL comme comparateur de développement ne conduit pas à incorporer son code. Ne pas copier ses fixtures ou sorties contenant des œuvres tierces sans vérifier leur provenance.
- Si la voie TraceMill échoue, réexaminer une voie GPL cohérente avant de réimplémenter un algorithme complexe. La qualification d’une bibliothèque existante reste prioritaire.

Il s’agit d’une stratégie de sélection technique, pas d’une certification juridique de toutes les dépendances. Les textes de licences cités font foi ; les ambiguïtés identifiées empêchent une copie tant qu’elles ne sont pas levées.

## 5. Blocages et travaux de qualification

| Point | Conséquence | Levée attendue |
| --- | --- | --- |
| Source FlatCAM historique inaccessible ici | Date de maintenance et snapshot exact non certifiés ; pas de copie autorisée par cette seule étude | Vérifier Bitbucket lors d’un accès disponible, ou sélectionner explicitement Evo |
| Maturité du cœur TraceMill | MIT et TypeScript ne prouvent pas la conformité CAM | Extraction minimale, corpus KiCad/Ucamco, tests indépendants en P1/P2 |
| Parseurs permissifs | Géométrie potentiellement partielle malgré affichage | Diagnostics typés, choix explicite des unités et blocage de génération |
| Versions exactes et transitives | Pas de lockfile ni de scan exécuté | Inventaire, vérification des licences et audit des dépendances en P1 |
| Firmware réel inconnu | Impossible de promettre les fonctions GRBL 1.1 | Identification supervisée au jalon matériel, pas en phase 0 |
| Sécurité physique | Aucun navigateur ne garantit l’arrêt en cas de coupure USB | Arrêt indépendant, procédure opérateur et essais matériels |

## 6. Conclusion de sélection

**Choix recommandé :** architecture React/TypeScript/Vite autonome, cœur CAM adapté de TraceMill sous réserve de qualification, géométrie Clipper2 via port TS interchangeable, contrôleur Web Serial propre et restreint. Utiliser pcb2gcode et FlatCAM Evo comme références CAM, Candle/bCNC/UGS comme références de comportement du sender, et G-PCB pour la cohérence du workflow PCB.

Aucune réutilisation de source, installation de dépendance, validation matérielle ou mesure comparative de performance n’a été réalisée pendant cette phase. Les décisions finales sont les sorties attendues de P1, après validation de ce dossier.
