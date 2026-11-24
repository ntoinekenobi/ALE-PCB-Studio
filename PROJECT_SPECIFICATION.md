# Spécification du projet

> Mise à jour ALP-0B, 24/11/2026 : l’architecture générale a été validée et un prototype de qualification existe désormais. Ce document conserve la spécification/l’étude initiale ; les constats exécutés, versions épinglées et restrictions actuelles sont dans [QUALIFICATION_REPORT.md](QUALIFICATION_REPORT.md). Le pilotage matériel et la phase suivante restent non démarrés.


Version de travail : 0.1 — 24 novembre 2026. Statut : proposition de phase 0, à valider.

## 1. Finalité et utilisateurs

ALE PCB Studio accompagne un opérateur de prototypage depuis les fichiers de fabrication de son PCB jusqu’aux parcours GRBL, puis à leur exécution supervisée. Il s’agit d’un outil de préparation CAM et de commande CNC, pas d’un éditeur de schémas électroniques ni d’un routeur PCB.

La gratuité et l’autonomie concernent l’usage de l’application : aucun abonnement ou service distant obligatoire. L’achat des outils, le poste informatique et un hébergement public éventuel restent extérieurs au logiciel.

## 2. Matériel et hypothèses non validées

| Élément | Cible | Information restant à relever avant utilisation réelle |
| --- | --- | --- |
| Machine | CNC 3018, trois axes | Courses utilisables, sens des axes, jeu, faux-rond, rigidité, fixation et zone des brides |
| Contrôleur | GRBL par USB série | Version, variante, débit, buffer RX, états et commandes disponibles |
| Référencement | À déterminer | Présence/câblage des contacts, homing configuré, fiabilité des coordonnées machine |
| Broche | Gravure et perçage | Commande réelle, plage PWM, arrêt effectif, éventuelle alimentation indépendante |
| Palpeur | Contact outil/cuivre | Câblage, polarité, continuité, état de l’entrée, répétabilité |
| Outils | V, cylindriques, forets PCB | Dimensions mesurées, longueurs, état, vitesses autorisées par fabricant et essais |
| Matière | Cuivre simple face | Épaisseur cuivre/substrat, matériau, planéité et maintien |
| Poste | macOS ou Windows | Navigateur, pilote USB série, permissions, comportement veille/reconnexion |

« 3018 » n’est pas une garantie de course, de brochage ou de paramètres. Aucun profil numérique de coupe ne sera considéré comme validé sur la seule base de ce nom.

## 3. Parcours opérateur

1. Créer un projet, importer les couches et les fichiers de perçage.
2. Vérifier unités, dimensions, alignement, face à usiner et contour fermé.
3. Définir brut, bridage, outils, opérations et paramètres ; examiner les zones inaccessibles.
4. Générer et simuler les trajectoires ; vérifier l’enveloppe, les plongées et retraits.
5. Exporter des programmes par outil, ou préparer une session CNC validée.
6. Lors d’une phase matérielle autorisée : identifier la machine, établir les origines, palper si nécessaire, régénérer le programme compensé.
7. Examiner le programme final exact, lancer explicitement, surveiller, interrompre si nécessaire.
8. Contrôler le PCB obtenu et conserver le rapport de fabrication.

Un changement de fichier, d’outil, de profondeur, de transformation, d’origine ou de carte de hauteur invalide les résultats dépendants. Un ancien programme ne doit jamais rester implicitement « prêt ».

## 4. Exigences fonctionnelles

### A — Import et géométrie

| ID | Exigence | Acceptation attendue |
| --- | --- | --- |
| IMP-01 | Importer Gerber RS-274X, unités inch/mm, formats de coordonnées, ouvertures standard, flashs, tracés, arcs, régions, polarités et macros du corpus retenu | Géométrie conforme aux références ; construction inconnue affectant le cuivre = diagnostic bloquant |
| IMP-02 | Importer Excellon : outils, trous, unités et suppression des zéros ; identifier rainures et commandes de routage | Aucune estimation silencieuse d’unités ; rainure affichée et bloquée à l’usinage tant que non prise en charge |
| IMP-03 | Importer Edge.Cuts exporté de KiCad en Gerber, y compris arcs et évidements | Utiliser la ligne médiane du tracé de contour ; refuser contour ouvert, ambigu ou auto-intersectant |
| IMP-04 | Gérer F.Cu/B.Cu, calques visibles et face d’usinage | Alignement commun conservé ; miroir défini par une transformation explicite et prévisualisé |
| IMP-05 | Visualiser pistes, pastilles, zones et trous avec inspection des dimensions | Mesure en mm cohérente après conversion ; origine commune préservée |
| IMP-06 | Conserver fichiers originaux, empreintes et diagnostics | Réimport reproductible ; aucune image SVG utilisée comme vérité géométrique CAM |

La priorité de compatibilité est le corpus d’exports KiCad. Les attributs X2 servent à l’identification et aux métadonnées lorsqu’ils sont compris. Le produit ne promet pas dès sa première version la totalité des variantes historiques Gerber/Excellon. Les écarts seront publiés par construction et par fichier, sans faux succès.

L’import direct `.kicad_pcb`, le DXF et les archives ZIP ne font pas partie du premier incrément. Edge.Cuts désigne ici son export de fabrication Gerber. Les PTH/NPTH sont distingués mais l’usinage ne réalise pas la métallisation des trous.

### B — CAM

| ID | Exigence | Acceptation attendue |
| --- | --- | --- |
| CAM-01 | Calcul du diamètre effectif d’une pointe en V | Formule ci-dessous, domaine contrôlé, tests analytiques |
| CAM-02 | Isolation par décalage du cuivre, plusieurs passes latérales | Aucun empiètement sur le cuivre protégé dans la tolérance définie ; trous et îlots conservés |
| CAM-03 | Détection des régions non accessibles et largeur de gravure insuffisante | Rapport géométrique localisé ; absence de trajectoire ne signifie jamais isolation réussie |
| CAM-04 | Perçage par diamètre et outil | Mouvement explicite de retrait/plongée ; absence de G81/G83 pour le profil GRBL initial |
| CAM-05 | Découpe du contour avec fraise cylindrique | Compensation extérieure, passes de profondeur, attaches de maintien et contrôle du brut |
| CAM-06 | Optimiser les déplacements | Réduire les trajets à vide sans réordonner les dépendances, outils, attaches ou opérations de maintien |
| CAM-07 | Exporter le G-Code GRBL | Programme déterministe, borné, par outil ; validation après arrondi et compensation |
| CAM-08 | Simulation | Même programme final et même empreinte que l’export ou le streaming ; mode clairement identifié |

Pour une pointe en V, `h` est la pénétration positive sous la surface locale, `d` le diamètre de l’extrémité et `α` l’angle total :

```text
D = d + 2 × h × tan(α / 2)
```

Calcul interne en radians : `tan(α × π / 360)` lorsque l’interface saisit des degrés. Domaine : `h ≥ 0`, `d ≥ 0`, `0 < α < 180°`, valeurs finies ; profondeur limitée par la longueur utile et les contraintes de l’outil. Une pointe idéale `d = 0` reste un modèle, pas une dimension mesurée garantie.

Exemple de test, pas une recette d’usinage : `d = 0,10 mm`, `h = 0,10 mm`, `α = 30°` donnent `D ≈ 0,1535898385 mm`. À `h = 0`, `D = d`. Le diamètre augmente avec la profondeur ; les incertitudes Z et le faux-rond entrent dans la marge de protection du cuivre.

Les passes d’isolation latérales et les passes successives en profondeur sont deux paramètres distincts. La compensation de surface change la coordonnée Z absolue, pas la profondeur nominale de pénétration à utiliser dans la formule.

Sans netlist électrique, la détection porte sur la géométrie et le cuivre résiduel ; elle ne certifie pas la connectivité électrique voulue par le concepteur.

### C — Pilotage GRBL

| ID | Exigence | Acceptation attendue |
| --- | --- | --- |
| CNC-01 | Connexion/déconnexion choisie par l’utilisateur et identification | Pas de reconnexion automatique ni de mouvement à la connexion ; firmware inconnu = mouvements verrouillés |
| CNC-02 | Lire paramètres et états | Afficher source, date et validité ; lecture distincte de toute écriture EEPROM |
| CNC-03 | Coordonnées machine et travail | `WPos = MPos − WCO` ; valeur inconnue affichée inconnue, jamais zéro de substitution |
| CNC-04 | Jog X/Y/Z et origines | Jog borné, exclusif ; origine volatile explicite par session, invalidée si référence perdue |
| CNC-05 | Broche | Commande séparée, vitesse bornée ; consigne distinguée de la rotation réelle |
| CNC-06 | Streaming | FIFO d’acquittements, budget d’octets, gestion des messages asynchrones et retours fragmentés |
| CNC-07 | Pause/reprise/interruption | Reprise explicite uniquement d’une pause cohérente ; aucune reprise à la ligne après défaut |
| CNC-08 | Perte de liaison | Arrêt des écritures côté hôte, état machine inconnu, instruction d’arrêt physique ; pas de promesse d’arrêt USB |
| CNC-09 | Fin de programme | Toutes les lignes acquittées et état Idle frais, broche commandée arrêtée ; distinguer envoyé, acquitté et terminé |

Le premier profil matériel ciblé est **GRBL 1.1 AVR identifié**. GRBL 0.9 et les variantes grblHAL/FluidNC nécessiteront des profils distincts si le relevé du contrôleur les révèle. Ni `$J`, ni les octets étendus, ni la capacité du buffer ne sont présumés compatibles avec un firmware non identifié.

### D — Palpage et planéité

| ID | Exigence | Acceptation attendue |
| --- | --- | --- |
| PRB-01 | Palpage Z électrique G38.2 | Broche physiquement arrêtée, entrée vérifiée, course et avance bornées ; réussite `[PRB:…:1]` associée à la commande courante |
| PRB-02 | Grille de mesure | Au moins 2 × 2 points avec pas strictement positif ; limites et obstacles contrôlés ; points sur cuivre conducteur |
| PRB-03 | Carte visualisée et persistée | Mesures brutes, référence, unité, face, origine, outil et session enregistrés ; points absents distincts d’un zéro |
| PRB-04 | Interpolation bilinéaire | Tests sur plan et surface bilinéaire ; aucune extrapolation ou saturation silencieuse hors grille |
| PRB-05 | Compensation Z | Segmentation aux frontières de cellules puis selon tolérance ; contrôle du trajet complet et des limites après transformation |
| PRB-06 | Validité de carte | Carte périmée après déplacement de pièce, changement de face ou perte de référence ; changement d’outil exige nouveau Z0 |

Le palpage d’une grille est une séquence pilotée point par point, pas un fichier aveuglément envoyé en avance. Un échec stoppe le cycle ; pas de déplacement automatique vers le point suivant. Une carte simulée ne peut jamais autoriser une exécution matérielle.

### E — Interface atelier

| Zone | Contenu |
| --- | --- |
| Barre supérieure | Projet, sauvegarde, mode SIMULATION/RÉEL, connexion, état machine et fraîcheur des données |
| Gauche | Fichiers, diagnostics, couches, visibilité, opérations ordonnées |
| Centre | PCB, brut, bridage, origines, trajectoires, grille et carte de hauteur ; zoom et mesure |
| Droite | Outil, dimensions V, paramètres, limites et explication des blocages |
| Bas | Console horodatée, progression envoyée/acquittée, fin confirmée, événements et erreurs |

Les commandes pause et interruption doivent rester visibles pendant le travail. Les erreurs doivent être compréhensibles sans lire les logs ; elles ne reposent pas uniquement sur une couleur. Les raccourcis de jog sont désactivés dans les champs de saisie et perdent leur autorisation dès la perte de focus.

## 5. Exigences non fonctionnelles

- **NFR-01 — Autonomie :** aucun envoi de fichiers, télémétrie, CDN ou authentification distante obligatoire. Les consultations de sources de cette étude ne préfigurent pas une dépendance d’exécution.
- **NFR-02 — Stockage :** IndexedDB avec schémas versionnés, sauvegardes exportables et migrations testées. Effacement du navigateur et changement d’origine Web peuvent faire perdre l’accès aux données.
- **NFR-03 — Déterminisme :** mêmes entrées, paramètres, versions et tolérances = mêmes artefacts ; historique des modifications et empreintes de calcul.
- **NFR-04 — Réactivité :** calculs lourds annulables hors du thread d’interface ; aucune animation ne conditionne la sécurité du protocole.
- **NFR-05 — Tolérances :** budget numérique explicite, testé et indépendant de la précision mécanique. Cibles initiales dans le plan de tests.
- **NFR-06 — Portabilité :** édition/simulation utilisables sans port série ; pilotage activé seulement après détection des capacités et qualification du couple OS/navigateur.
- **NFR-07 — Déploiement :** fichiers statiques HTTPS, workers et éventuels assets WASM servis localement ; aucune nécessité de backend Hostinger.
- **NFR-08 — Robustesse :** imports limités en taille/complexité, absence de code arbitraire dans les macros, gestion des quotas et des arrêts de workers.

## 6. Hors périmètre initial

Édition schématique/routage, réseau de machines, pilotage distant, changeur automatique, laser, axes supplémentaires, gravure 3D, compensation mécanique du jeu, réparation automatique de Gerber ambigu, commande depuis Safari/Firefox sans Web Serial, import/exécution de G-Code arbitraire non qualifié.

La simulation géométrique, la répétabilité d’un calcul et un programme accepté par le firmware ne prouvent ni l’arrêt physique, ni la qualité d’isolation, ni la précision de la CNC.

## 7. Décisions et références

La sélection des dépendances est conditionnelle aux portes P1/P2 de [DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md). Les exigences sont reliées aux tests dans [TEST_PLAN.md](TEST_PLAN.md).

Références : [format Gerber Ucamco](https://www.ucamco.com/en/gerber), [commandes GRBL](https://github.com/gnea/grbl/blob/master/doc/markdown/commands.md), [interface GRBL](https://github.com/gnea/grbl/blob/master/doc/markdown/interface.md). Les décisions de sûreté propres à ALE sont détaillées dans [CNC_SAFETY.md](CNC_SAFETY.md).
