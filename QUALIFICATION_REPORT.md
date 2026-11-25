# Qualification logicielle ALP-0B

> État P1 : ALP-0B validée et préservée au tag `alp-0b-validated`. Les dépendances et licences tierces sont inchangées. La livraison suivante est documentée dans [P1_VALIDATION_REPORT.md](P1_VALIDATION_REPORT.md).


24 novembre 2026. Mission autorisée après validation de l’architecture générale ALP-0. Ce rapport clôt la qualification du prototype ; il ne valide ni une CNC ni l’ensemble des formats Gerber/Excellon.

## 1. Décision sur le moteur CAM

**Retenir le sous-ensemble pur de PCB TraceMill, derrière l’adaptateur ALE, avec `clipper2-ts` 2.0.1-19 pour les booléens et décalages.** L’intégration hors Electron, le build Vite, le calcul dans un Web Worker et la chaîne import → isolation → G-Code → vérification indépendante fonctionnent expérimentalement. Aucun motif observé ne justifie une réécriture du moteur polygonal ou un passage immédiat à WASM.

La décision concerne le profil restreint décrit ci-dessous. L’import universel, le dégagement intelligent, le perçage, la découpe et la compensation sur machine demandent des qualifications distinctes. **Ne pas reprendre telle quelle la politique de gestion des cartes de hauteur amont** : remplissage de points manquants et limitation silencieuse des coordonnées hors grille sont incompatibles avec nos futures règles d’exécution. L’interpolation bilinéaire peut être conservée derrière des contrôles explicites ; la segmentation adaptative reste à qualifier.

L’interface complète de phase 1, IndexedDB et tout pilotage GRBL restent hors de cette livraison. Aucun déploiement ou envoi GitHub n’a été réalisé.

## 2. Sources effectivement éprouvées

| Composant | Révision examinée | Incorporation |
| --- | --- | --- |
| [PCB TraceMill](https://github.com/aazriel/pcbtracemill) | Commit `a0cfd4cc2cec5a5316cdf85a7cbe6c05797f6a34`, package 0.1.3, 24/11/2026 | 26 fichiers de la fermeture des imports de `src/core`, byte-identiques |
| [clipper2-ts](https://github.com/countertype/clipper2-ts) | npm `2.0.1-19`, intégrité verrouillée dans `package-lock.json` | Dépendance ESM du moteur géométrique |
| delaunator / robust-predicates | 5.0.1 / 3.0.3 | Fermeture transitive du moteur, mode smart non activé |
| React / React DOM | 19.3.1 / 19.3.1 | Prototype uniquement |
| Vite / TypeScript | 8.3.8 / 5.9.3 | Build statique et vérification des types |

La qualification porte sur ces versions, pas automatiquement sur les révisions futures. Le commit TraceMill est plus récent que celui de l’audit initial ALP-0 ; ce rapport et [UPSTREAM.json](src/vendor/tracemill/UPSTREAM.json) définissent la référence de l’expérience. Les sources ont été examinées depuis un clone local du dépôt officiel, notamment les parseurs, géométrie, isolation, postprocesseur et cartes de hauteur. Les 26 empreintes SHA-256 sont contrôlées par `npm run check`.

L’application Electron, ses interfaces, ses intégrations natives et ses profils de machines n’ont pas été copiés. Les imports externes du sous-ensemble sont limités à `clipper2-ts` et `delaunator`. Les tests Node ne définissent pas `window` ; les tests Chrome lancent les mêmes calculs dans le worker compilé par Vite. Voir [le contrat d’adaptation](CAM_ADAPTER.md).

## 3. Résultats PCB TraceMill

| Vérification demandée | Expérience et constat | Décision |
| --- | --- | --- |
| Hors Electron | Tests Node de la chaîne complète ; aucun import Node/Electron dans `src/` | Retenu |
| Vite | Build de production et tests HTTP locaux dans Chrome ; worker chargé comme asset autonome | Retenu |
| Gerber | Cinq circuits analytiques, régions dark/clear imbriquées, flashs, pistes, arc, oblong, macro tournée ; unité inch testée séparément | Retenu pour ce corpus, conformité complète non établie |
| Excellon | Coordonnées, diamètres, commentaires PTH/NPTH, unités mm et inch ; fichiers ambigus rejetés par l’adaptateur | Lecture/affichage retenus ; pas de parcours de perçage |
| Isolation | Une et trois passes, pistes fines, plan de masse, angle aigu ; rayon outil complet contrôlé contre le cuivre | Retenu pour isolation simple face |
| Pointe en V | Formule comparée à un oracle trigonométrique, angles 15/30/60/90/120°, croissance avec profondeur | Retenu ; pas de qualification de pointe réelle |
| G-Code GRBL | Postprocesseur GRBL, profil explicite, analyseur ALE indépendant, tests de mutation de commandes | Retenu comme export de test ; firmware réel inconnu |
| Planéité | Grille synthétique 3×3, surface bilinéaire analytique, G-Code segmenté et relu | Calcul numérique démontré ; usage matériel non autorisé |

Le diamètre nominal par défaut est **0,1535898385 mm** pour angle total 30°, extrémité 0,1 mm, profondeur 0,1 mm. Les valeurs d’avance, vitesse de broche et retrait du profil sont des constantes d’essai. Elles ne constituent pas des paramètres recommandés pour une CNC 3018.

L’amont peut avertir puis continuer après certaines ambiguïtés ; l’adaptateur transforme tous les avertissements d’import en erreurs bloquantes. Cela n’assure pas que toute construction erronée sera détectée : les modes silencieusement interprétés par le parseur restent à couvrir avec un corpus externe.

## 4. Résultats Clipper2 et dimensions

Les tests appellent directement `Clipper64` pour union, intersection, différence et XOR de deux carrés ; les aires attendues sont respectivement 175, 25, 75 et 150 mm². L’adaptateur est également testé pour agrandissement/retrait de carré de 0,25 mm, trous et îlots imbriqués, angle aigu, piste de 0,1 mm et translation jusqu’à ±999 mm.

L’échelle conservée de TraceMill est **10 000 unités/mm**, soit une maille de **0,0001 mm**. Un rectangle de largeur 0,00004 mm disparaît effectivement après quantification ; celui de 0,0001 mm reste présent dans le cas testé. Le domaine applicatif est volontairement limité à ±1000 mm et à une étendue cuivre de 200 mm, bien en deçà de la limite des entiers sûrs JavaScript. La précision machine entière 64 bits de Clipper C++ ne doit pas être attribuée au port TypeScript.

| Corpus | Dimensions idéales cuivre (mm) | Vérification particulière |
| --- | --- | --- |
| Traversants | 12 × 12 | 4 pastilles, 4 PTH, 2 pistes |
| Pistes fines | 20 × 0,6 | Pistes de 0,20 mm et espace de 0,20 mm ; aire 8 mm² |
| Plan de masse | 26 × 20 | Évidement, îlot, aire 412 mm² |
| PTH / NPTH | 13 × 3 | 2 PTH Ø0,8 et 2 NPTH Ø2 ; coordonnées exactes testées |
| Formes complexes | 28 × 22 | Arc, macro tournée, oblong, polygone et concavité aiguë |

Les cinq circuits produisent zéro collision détectée. L’erreur maximale des bornes reste ≤ 0,005 mm ; le cas circulaire PTH/NPTH atteint environ 0,0049 mm à cause de la polygonisation. C’est une mesure du modèle logiciel, pas de la précision de fabrication. Les distances libres minimales calculées sont de l’ordre de 0,010 à 0,014 mm après prise en compte du rayon. Elles découlent d’une marge numérique ajoutée de 0,015 mm et ne sont pas des marges physiques qualifiées.

Le cas négatif supplémentaire avec intervalle de 0,04 mm est signalé inaccessible et bloque l’export. Cela établit un exemple de détection, pas une preuve d’exhaustivité de la détection de tous les courts-circuits potentiels.

Les [résultats géométriques détaillés](reports/GEOMETRY_RESULTS.md) et [données JSON](reports/qualification-results.json) font foi pour les valeurs de la dernière exécution. Les dimensions sont comparées aux bornes du fichier source avant la translation de présentation à +5 mm.

## 5. Charge et fonctionnement local

Charge reproductible : 300 pastilles, 15 pistes de liaison, 7 785 sommets normalisés et 13 349 segments G-Code. Cinq répétitions après préchauffage mesurent séparément la chaîne complète et union + offset. Sur la machine de qualification, la chaîne complète est de l’ordre de 1 à 2 secondes ; les opérations union + offset seules sont de l’ordre de quelques millisecondes. Les mesures précises, CPU/OS et échantillons individuels sont dans le rapport généré ; la mémoire relevée est un instantané du tas JS, **pas un pic**.

Le benchmark est synthétique, assez dense pour éprouver le calcul sans représenter toutes les cartes réelles. Aucun SLA sur un PCB arbitraire n’est établi. Le worker peut être annulé ; son budget est limité à 30 secondes. Les tests navigateur vérifient l’annulation puis le chargement d’un autre circuit.

Aucun asset distant n’est demandé pendant le parcours navigateur testé. Une seconde vérification bloque les origines distantes en laissant le serveur local actif et relance le CAM. Cela démontre l’absence de backend nécessaire pour ce parcours ; cela ne teste pas une PWA, une fermeture du serveur local ou une première installation sans réseau.

## 6. Contrôle indépendant du G-Code

`src/verification/gcode.ts` n’importe ni TraceMill ni Clipper2. Il relit le texte final exporté, après arrondi à quatre décimales, et vérifie modes explicites, nombres finis, enveloppe numérique, avances, retraits rapides et fin avec broche arrêtée. Les commandes hors profil, notamment `G10`, `G38.2`, `G81`, `M6`, `G91`, `G20`, `G28` et `$100=250`, sont rejetées par tests de mutation.

`src/verification/clearance.ts`, également indépendant du moteur CAM, calcule analytiquement les intersections et distances entre segments et arêtes. Il contrôle le balayage du **rayon complet de l’outil**, pas seulement des points échantillonnés sur l’axe. Les plongées sont incluses. Des mutations provoquant traversée du cuivre ou contact du rayon vérifient la capacité de détection. Tolérance de comparaison : 0,00015 mm. Le rejet rapide par boîtes englobantes limite la recherche aux polygones proches ; la distance minimale rapportée concerne ce voisinage contrôlé.

La simulation graphique relit ces segments du programme final. L’analyseur est une implémentation ALE indépendante, pas un simulateur GRBL tiers certifié. Il vérifie un sous-ensemble volontairement étroit et ne modélise pas planner, accélération, réception série, état initial physique ou limites réelles. Le premier positionnement XY part d’une position inconnue et n’est pas dessiné comme un segment mesuré. Les contrôles portent sur le cuivre déjà polygonisé, pas sur une deuxième interprétation indépendante de tout le Gerber.

## 7. Compensation synthétique

Surface : `z = 0,001x + 0,002y + 0,00001xy`, domaine [0,40]² mm, grille régulière 3×3. La bilinéaire reproduit les hauteurs analytiques aux points testés. La segmentation à 0,25 mm transforme 131 segments en 255 ; 248 segments de coupe sont contrôlés. L’erreur maximale mesurée aux extrémités et aux milieux est inférieure à 0,00005 mm sur cet exemple, avec seuil d’acceptation de 0,002 mm.

Deux comportements amont sont caractérisés par tests : `buildHeightMap` remplit des nœuds absents ; `sampleHeight` limite les coordonnées hors grille au bord. ALE exige une grille complète, des valeurs finies, une provenance synthétique explicite et refuse l’extrapolation. Aucune interface de palpage, import de carte réelle ou commande de compensation réelle n’est disponible.

La segmentation amont est à longueur maximale ; elle n’est pas une garantie d’erreur globale sur toute surface et ne découpe pas explicitement chaque frontière de cellule. Les essais ne démontrent aucune sécurité de déplacement réel. Voir [LIMITATIONS.md](LIMITATIONS.md).

## 8. Preuves et reproductibilité

Environnement navigateur relevé : Google Chrome **158.0.8127.38**, macOS ARM64 ; Playwright 1.65.1. Aucun commit ALE n’a été créé pendant cette livraison ; le lockfile, le manifeste amont et les sources locales constituent les références fournies.

- `npm run check` : types stricts, frontières d’import, absence d’API série détectée, intégrité des 26 fichiers amont.
- `npm test` : **39 tests automatisés**, imports/CAM, géométrie, pointe V, hauteur synthétique, analyseur et mutations ; résultat [unit-results.json](reports/unit-results.json).
- `npm run build` : bundle Vite sans Electron et notices intégrées à `dist/`.
- `npm run report` : cinq exports, charge, mesures et export compensé exclusivement synthétique.
- `ALP_BROWSER_CHANNEL=chrome npm run test:e2e` : **6 tests navigateur**, cinq circuits, vrai worker, export, paramètres invalides, import local, réseau distant bloqué, largeur 390 px et annulation ; résultat [browser-results.json](reports/browser-results.json).
- Les mêmes **6 scénarios passent aussi sur le serveur de développement** : `ALP_BROWSER_CHANNEL=chrome ALP_DEV_SERVER=1 npm run test:e2e` ; [browser-dev-results.json](reports/browser-dev-results.json). Le manifeste du corpus est importé depuis `src/data/`, les fichiers Gerber/Excellon sont servis depuis `public/fixtures/`.
- Captures réellement produites et inspectées : [bureau](reports/prototype-desktop.png), [vue étroite](reports/prototype-mobile.png).

Les tests amont complets de TraceMill et Clipper2, un différentiel pcb2gcode/FlatCAM, Windows et les autres navigateurs n’ont pas été exécutés. La qualification ne prétend pas les remplacer. Les fichiers du corpus sont générés par ALE à partir de formes analytiques, sans copie de cartes tierces. L’erreur d’environnement rencontrée sur le serveur local dans le sandbox a été résolue par une exécution locale autorisée ; les rapports conservés reflètent la dernière exécution effective.

## 9. Licence et porte suivante

La fermeture de dépendances utilisée est permissive : MIT, Boost Software License 1.0, ISC et Unlicense. Les notices intégrales, copyrights et inventaires sont fournis ; voir [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md). Aucune incorporation GPL issue des applications auditées n’a été faite. Le choix de licence du code original ALE reste distinct et n’est pas imposé par l’approbation technique de l’architecture.

**ALP-0B satisfait les objectifs de démonstration logicielle dans ce périmètre.** Les limites à traiter avant une utilisation de production sont explicitement consignées. Demander validation de ce rapport et de la poursuite P1 ; aucune étape matérielle n’est incluse dans cet accord futur.
