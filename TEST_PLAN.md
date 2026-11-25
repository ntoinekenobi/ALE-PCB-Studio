# Plan de tests et de qualification

> Mise à jour P3, 25/11/2026 : P2 est validée et figée au tag `alp-p2-validated`. P3 couvre l’analyse G-Code et le protocole GRBL virtuel. Les preuves sont dans [P3_VALIDATION_REPORT.md](P3_VALIDATION_REPORT.md). Aucun pilotage matériel n’a commencé.


24 novembre 2026 — phase 0. **Ce document définit des tests futurs. Aucun test applicatif, firmware ou matériel ALE n’a été exécuté pendant cette phase.** Seule la cohérence du dossier documentaire fait l’objet d’une vérification locale.

## 1. Niveaux de preuve

| Niveau | Environnement | Ce qu’il peut démontrer | Ce qu’il ne démontre pas |
| --- | --- | --- | --- |
| T0 | Revue documentaire | Couverture des exigences, cohérence des choix et réserves | Faisabilité validée par exécution |
| T1 | Tests unitaires du cœur | Calculs, transitions, erreurs, invariants déterministes | Conformité matérielle |
| T2 | Intégration et navigateur avec transport simulé | Import → CAM → export, UI, stockage, concurrence, protocole simulé | Fidélité complète au firmware ou arrêt physique |
| T3 | Contrôleur réel sur banc maîtrisé | Réponses réelles, capacités, RX, pilotes USB, resets | Géométrie de la machine ou qualité de coupe |
| T4 | Machine à vide et palpage supervisé | Sens, références, courses, arrêts, acquisition de hauteur | Qualité d’isolation sur matière |
| T5 | Coupon cuivre sacrificiel | Largeur de gravure, trous, dimensions et résultats électriques mesurés | Performance sur tous outils, cartes et matières |

Une preuve d’un niveau ne remplace pas les niveaux suivants. T3–T5 exigent les portes et autorisations de [DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md).

## 2. Outils et reproductibilité prévus

Vitest pour les fonctions pures, propriétés/invariants pour la géométrie et le protocole, Playwright pour les scénarios UI. Tests différentiels facultatifs contre un Clipper2 natif de référence, pcb2gcode et FlatCAM Evo, chacun à version enregistrée. Ils complètent les oracles analytiques indépendants.

Chaque exécution enregistre commit ALE, versions et intégrités des dépendances, OS/navigateur, graines aléatoires, fixture et son empreinte, paramètres, tolérances, résultat et écarts. Les images de référence servent à détecter une régression de rendu ; elles ne remplacent pas les mesures de géométrie.

Les scripts de tests ne doivent jamais utiliser un port série réel par défaut. Le harnais standard injecte le transport simulé ; la suite matérielle est distincte, opt-in, sans détection opportuniste de périphériques. Les essais CI n’exécutent pas de commandes CNC.

## 3. Corpus et provenance

Construire des fixtures synthétiques analytiques dont les droits sont maîtrisés, compléter avec les jeux Gerber/XNC d’[Ucamco](https://www.ucamco.com/en/gerber) après vérification de leurs conditions, et avec des exports KiCad réalisés pour le projet. Ne pas utiliser de cartes utilisateur confidentielles comme fixtures publiques.

| Famille | Cas requis |
| --- | --- |
| Gerber élémentaire | Ouvertures cercle/rectangle/oblong/polygone, trous d’ouverture, flashes D03, tracés D01, déplacements D02 |
| Gerber composé | Régions G36/G37, îlots imbriqués, polarités dark/clear ordonnées, macros, step-and-repeat, arcs et quadrants pris en charge |
| Coordonnées | mm/inch, valeurs négatives, offsets communs, suppression des zéros, formats différents X/Y, grandes coordonnées, changement d’unités |
| Gerber négatif | Ouverture absente, région non close, commande inconnue, unité manquante, macro invalide, fichier tronqué et entrée excessivement complexe |
| Excellon | Multi-outils, PTH/NPTH, décimal explicite, formats implicites LZ/TZ, coordonnées modales, répétitions supportées, unités explicites ou absentes |
| Excellon avancé | Rainure G85 et routage : conserver la donnée, vérifier le diagnostic de non-usinabilité si opération non prise en charge |
| Contours | Rectangle, cercle, arcs joints, évidement, contour ouvert, double contour, auto-intersection, petits défauts de fermeture |
| Cuivre difficile | Îlots rapprochés, pistes fines, plans de masse, thermiques, fente dans un même îlot, îlot touchant un bord, micro-polygones |
| Faces | F.Cu/B.Cu alignés, miroir autour d’un axe non nul, perçages communs et repère asymétrique détectant un miroir erroné |

Pour une construction hors périmètre, la réussite du test est le refus explicite approprié, pas une interprétation partielle qui paraît plausible.

## 4. Budget numérique initial

Les chiffres suivants sont des **cibles logicielles de qualification**, pas des réglages CNC ni des performances mécaniques promises. Les seuils pourront être affinés en P1 avec justification et sans réduction silencieuse de protection.

| Grandeur | Cible initiale | Méthode |
| --- | --- | --- |
| Formule V | Erreur absolue ≤ 10⁻⁹ mm sur exemples analytiques ordinaires | Référence calculée indépendamment |
| Conversion inch/mm | `1 inch = 25,4 mm`, erreur ≤ 10⁻⁹ mm sur corpus borné | Paires équivalentes et aller-retour |
| Quantification géométrique | Échelle 10 000/mm ; erreur d’arrondi par axe ≤ 0,00005 mm par conversion | Vérifier absence de conversions répétées accumulant l’erreur |
| Approximation d’arcs | Écart corde ≤ 0,005 mm initialement | Distance maximale au cercle analytique |
| Géométrie CAM | Budget total de contour proposé ≤ 0,01 mm sur le corpus courant | Mesures de distance, aire symétrique et couverture ; préserver la topologie indépendamment de ce seuil |
| Compensation numérique Z | Écart segment/surface interpolée ≤ 0,002 mm | Évaluation analytique dans chaque cellule, pas seulement aux nœuds |
| Émission des coordonnées | 4 décimales en mm proposées, écart par axe ≤ 0,00005 mm | Relire le programme exact et vérifier de nouveau les limites |

Pour un espacement cuivre comparable au budget d’erreur, raffiner la précision ou déclarer l’opération non qualifiée. Un budget global ne justifie pas la disparition d’une piste ou la fusion de deux îlots. Les incertitudes physiques de faux-rond, planéité, Z0 et fixation sont un budget séparé déterminé par T4/T5.

## 5. Tests fonctionnels et géométriques

| ID | Cas et oracle | Résultat attendu |
| --- | --- | --- |
| GEO-01 | Flash circulaire et rectangle aux dimensions connues | Aire, boîte englobante et centre conformes, trous conservés |
| GEO-02 | Même fichier en mm et inch | Géométries équivalentes dans la tolérance, aucune mise à l’échelle double |
| GEO-03 | Séquence dark → clear → dark et anneaux imbriqués | Résultat ordonné exact ; pas de simple union globale perdant la polarité |
| GEO-04 | Unité absente et commande géométrique inconnue | Diagnostic bloquant et aucune génération usinable |
| GEO-05 | Contour Gerber à ouverture de largeur non nulle | Contour physique sur ligne médiane, pas sur bord du trait |
| GEO-06 | Miroir/rotation/déplacement puis inverse | Retour aux coordonnées initiales ; trous, sens et couches cohérents |
| GEO-07 | Booléens connus et comparaison amont | Aires/relations d’inclusion conformes ; union idempotente ; différence sans auto-intersection parasite |
| GEO-08 | Grandes valeurs, NaN/Infinity, macro récursive/excessive | Rejet contrôlé avant calcul dangereux ou dépassement de mémoire |
| CAM-01 | V à 30°, d=0,1 et h=0,1 mm | D≈0,1535898385 mm ; D=d à h=0 ; angles invalides refusés |
| CAM-02 | Îlot circulaire de rayon R, fraise de diamètre D | Première trajectoire à R+D/2+m ; passes espacées selon recouvrement |
| CAM-03 | Deux îlots avec gap <, = et > D plus marge | Alerte des zones non accessibles ; cas frontière traité conservativement |
| CAM-04 | Fente interne/thermique et cuivre résiduel | Pas de faux « isolation complète » parce qu’un seul îlot est présent |
| CAM-05 | Aire balayée par l’outil | Pas de coupe du cuivre protégé au-delà du budget ; couverture cible et résidus expliqués |
| CAM-06 | Perçages multi-outils et rainure | Programmes séparés, retrait avant XY, pas de cycles non GRBL, rainure non supportée bloquée |
| CAM-07 | Découpe avec passes et attaches | Décalage du bon côté, attaches conservées, passes et profondeur finale correctes |
| CAM-08 | Optimisation des trajets | Longueur à vide non augmentée par rapport au plan de base retenu, ou retour au plan de base ; aucune contrainte violée |
| CAM-09 | G-Code arrondi et relu indépendamment | Unités, modes, limites et endpoints cohérents ; pas de commandes hors liste autorisée |
| CAM-10 | Régénération et modification d’outil | Même entrée = même empreinte ; changement pertinent invalide l’ancien artefact |

Les comparaisons de parcours natifs utilisent les mêmes conventions de profondeur, diamètre effectif, offsets et pas ; toute différence est expliquée. Un simple accord entre deux moteurs partageant le même noyau n’est pas une preuve indépendante suffisante.

## 6. Tests de hauteur et palpage

| ID | Cas | Résultat attendu |
| --- | --- | --- |
| HGT-01 | Grille plate, plan incliné `z=ax+by+c` | Bilinéaire exacte dans la précision numérique |
| HGT-02 | Surface bilinéaire `z=a+bx+cy+dxy` | Nœuds, bords, centres et segments obliques conformes |
| HGT-03 | Ligne traversant plusieurs cellules et arc | Coupures aux frontières, erreur Z bornée après segmentation et arrondi |
| HGT-04 | Point hors grille, valeur absente, pas nul, carte dégénérée | Rejet explicite ; ni extrapolation, ni valeur zéro de substitution |
| HGT-05 | Carte machine convertie avec WCO non nul | Bonne conversion et soustraction de la référence Z0, pas de double offset |
| HGT-06 | Changement d’outil, origine, face, bridage ou époque de reset | Carte/programme invalidé selon dépendances ; nouveau Z0 requis |
| HGT-07 | Z corrigé hors course ou vitesse Z excessive | Export/lancement refusé ; aucune troncature du Z |
| HGT-08 | Rapide au-dessus d’une surface bombée et bride | Trajet complet dégagé selon données déclarées ; pas de correction du seul endpoint |
| PRB-01 | Broche active, inconnue ou arrêt non confirmé | Aucune émission G38.2 |
| PRB-02 | Contact initial fermé, fil ouvert, absence de contact | Arrêt au défaut, aucun palpage suivant préchargé |
| PRB-03 | Ancien `[PRB]`, rapport dupliqué, succès=0 ou timeout | Aucun point valide créé pour le cycle courant |
| PRB-04 | Rapport succès, acquittement et Idle fragmentés | Point unique enregistré dans la bonne session, puis retrait autorisé |
| PRB-05 | Carte simulée sélectionnée pour job réel | Refus sans possibilité de la renommer comme mesure réelle |

Ne pas confondre l’erreur d’interpolation numérique et l’écart réel de la plaque entre points. Une carte peut être parfaitement interpolée et décrire mal une plaque déformée entre mesures.

## 7. Protocole et injection de pannes

| ID | Scénario | Invariant attendu |
| --- | --- | --- |
| SER-01 | Lignes RX octet par octet, CR/LF séparés, plusieurs messages ensemble | Même séquence d’événements typés que la réception complète |
| SER-02 | 0, 1 ou plusieurs commandes en vol ; réponses asynchrones intercalées | Budget exact et FIFO sans désynchronisation |
| SER-03 | Ligne égale au budget, trop longue, ASCII invalide | Limites RX et ligne distinguées ; refus avant écriture |
| SER-04 | `ok` reçu pendant une écriture en attente de résolution | Réservation déjà visible, pas d’acquittement perdu |
| SER-05 | Erreur d’écriture après transmission partielle | Session fautive ; aucune répétition du bloc |
| SER-06 | `error:n` avec plusieurs lignes déjà en vol | Aucun bloc nouveau, état défaut ; ne pas prétendre annuler les blocs reçus |
| SER-07 | `ALARM`, bannière de reset, acquittement inattendu | Invalidation/gel appropriés ; jamais décrémentation arbitraire du compteur |
| SER-08 | `?`, `!`, `~`, octet 0x85 | Octets exacts, pas de LF temps réel, pas d’UTF-8 multioctet ; garde d’état sur reprise |
| SER-09 | Réponse WCO intermittente puis reset | Cache seulement dans l’époque valide, coordonnées inconnues tant que non rétablies |
| SER-10 | Pause puis modifications de projet ou de repère | Aucune reprise du job périmé |
| SER-11 | Fin des `ok` avant fin de mouvement ; ancien Idle en cache | Pas de faux terminé ; attendre Idle frais et fin de programme cohérente |
| SER-12 | USB perdu puis nouveau port disponible | Pas de réouverture/reprise automatique ni choix silencieux du port |
| SER-13 | Commande manuelle concurrente au job/palpage/jog | Rejet ou ordonnanceur exclusif ; aucun mélange des réponses |
| SER-14 | Tentatives G10, `$n=`, `$Nn=`, G28.1 via toutes les entrées | Écriture EEPROM bloquée ; diagnostics explicites |
| SER-15 | Coupure pendant file pleine, simulateur continuant le buffer | Interface annonce état inconnu et nécessité de contrôle physique |
| SER-16 | Commande longue, statuts toujours reçus, timeout d’acquittement | Timeout contextualisé ; jamais retransmission automatique |

Ajouter des séquences aléatoires reproductibles pour vérifier que le budget ne devient jamais négatif, qu’aucune écriture ne survient dans un état interdit, et que l’époque d’une réponse ne peut pas valider une autre session.

## 8. UI, stockage, autonomie et charge

| ID | Validation | Critère proposé |
| --- | --- | --- |
| UI-01 | Interface atelier et navigation clavier | Toutes les zones demandées présentes ; unités visibles et champs invalides signalés |
| UI-02 | Mode simulé/réel et état périmé | Distinction textuelle permanente, commandes indisponibles expliquées |
| UI-03 | Calcul CAM prolongé puis annulation | UI reste utilisable ; résultat obsolète ignoré ; worker recréé si nécessaire |
| UI-04 | Réactivité protocole sous charge graphique/CAM | Aucun calcul CAM ne bloque la pompe de contrôle ; latences mesurées, sans promesse de délai d’arrêt physique |
| UI-05 | Jog clavier, focus perdu, champ numérique actif | Pas de jog involontaire et annulation demandée au relâchement/perte de focus |
| DAT-01 | Sauvegarde, migration, fermeture pendant transaction | Projet intègre restauré ou erreur explicite ; pas de succès trompeur |
| DAT-02 | Quota plein, stockage effacé, export/import portable | Échec expliqué, sauvegarde téléchargeable, aucun job relancé à l’import |
| DAT-03 | Projet futur/invalide, sources volumineuses | Refus contrôlé, pas de corruption des projets existants |
| OFF-01 | Déconnecter Internet après installation/cache validé | Import, CAM, stockage, simulation et ressources locales restent disponibles |
| OFF-02 | Inspecter les requêtes réseau | Aucune requête externe nécessaire aux fonctions centrales ; pas de CDN ni télémétrie |
| OFF-03 | Nouvelle version pendant connexion/job | Aucune recharge, activation de service worker ou migration disruptive automatique |
| DEP-01 | Build à racine et sous-répertoire HTTPS | Workers/assets disponibles, routes et export fonctionnels ; `navigator.serial` testé |

Banc de charge proposé : une carte analytique 100 × 100 mm avec 10 000 primitives d’import et un programme de 100 000 segments, plus un cas dépassant la limite admise. Objectifs initiaux sur poste de référence consigné : interaction d’édition courante p95 < 100 ms, accusé visuel d’annulation < 250 ms, affichage de progrès pendant calcul. Temps CAM, mémoire maximale, taille du G-Code et débit d’écriture sont mesurés ; leurs limites produit sont fixées après P1. Ce sont des objectifs à tester, pas des résultats obtenus.

Un dépassement doit produire un refus explicite ou une annulation sûre, jamais un parcours tronqué. La performance ne justifie pas d’augmenter la tolérance géométrique sans information et nouvelle validation.

## 9. Qualification matérielle future

### T3 — Contrôleur sur banc

Fiche d’essai : modèle de carte, version/build GRBL, paramètres lus, USB/driver, OS et navigateur, débit, état des actionneurs inhibés, disposition de l’arrêt physique, opérateur et autorisation. Vérifier ouverture sans effet inattendu, identification, messages, fermeture et retour d’erreur. Tester capacité de streaming en configuration maîtrisée ; aucun réglage EEPROM automatique.

Le mode de vérification `$C`, s’il est choisi, est un essai explicite : comprendre ses effets de sortie/reset et requalifier les origines après usage. Il ne teste ni la cinématique ni la broche. Les tests de déconnexion ne sont pas introduits pour la première fois pendant une coupe.

### T4 — Mouvements à vide et palpage

Vérifier axe par axe avec mouvements courts, sens, déplacement mesuré, limites conservatrices, référence et cohérence MPos/WPos. Exécuter le parcours au-dessus de la matière, broche arrêtée selon la procédure. Tester hold, reprise autorisée et interruption ; mesurer le comportement physique sans déduire l’arrêt d’un affichage.

Pour le palpage : dix touches répétées au même point au minimum, puis grille et au moins cinq points de contrôle indépendants distribués sur la surface. Enregistrer dispersion, dérive, différence carte/contrôle, température et fixation. Le seuil admissible est calculé à partir du budget de profondeur et d’isolement retenu ; s’il n’est pas défini avant l’essai, l’essai reste exploratoire et ne valide pas l’usinage.

### T5 — Coupon de cuivre

Le coupon comprend pistes/espacements de plusieurs dimensions, îlots, plan de cuivre, perçages multi-diamètres, contour et attaches. Prévoir une géométrie volontairement inaccessible pour vérifier que le logiciel la refuse avant toute coupe.

Mesurer largeur et continuité des sillons, profondeur si les moyens le permettent, dimensions du contour, centrage/diamètre des trous et défauts de cuivre. Contrôler électriquement les circuits de test : continuité attendue et séparation attendue. Fixer avant l’essai les seuils d’acceptation selon les exigences du coupon, l’instrument et le matériau ; conserver photos et mesures brutes.

Chaque changement d’outil exige sa procédure de Z0. Répéter le coupon après un cycle de sauvegarde/restauration et nouvelle session, avec requalification des références, pour vérifier la reproductibilité de la procédure complète.

## 10. Matrice de traçabilité

| Exigences | Tests principaux | Porte |
| --- | --- | --- |
| IMP-01 à IMP-06 | GEO-01 à GEO-08, DAT-01/03 | P2 |
| CAM-01 à CAM-08 | CAM-01 à CAM-10, GEO-07, charge | P2/P3 puis T5 |
| CNC-01 à CNC-09 | SER-01 à SER-16, UI-02/04/05 | P3 virtuel puis P4 physique |
| PRB-01 à PRB-06 | HGT-01 à HGT-08, PRB-01 à PRB-05 | P5 |
| Interface E | UI-01 à UI-05 | Chaque incrément et P7 |
| NFR-01/02/06/07/08 | DAT, OFF, DEP, GEO-08 | P1/P2/P7 |
| NFR-03/04/05 | CAM-09/10, UI-03/04, budget numérique | P1/P3/P5 |
| SAFE-01 à SAFE-12 | SER/PRB/HGT, DAT-02, revue des gardes | P3 logiciel puis P4–P6 |

Les préfixes de tests CAM/PRB sont propres à ce document ; les IDs de la colonne « Exigences » se réfèrent à [PROJECT_SPECIFICATION.md](PROJECT_SPECIFICATION.md). Le registre futur d’exécution distinguera explicitement ces deux espaces de noms.

## 11. Conditions de sortie et rapport

Un jalon logiciel est accepté si tous ses tests critiques passent, les défauts connus sont consignés et aucune exception ne contourne un invariant SAFE. Les tests ignorés, non exécutés ou instables sont visibles ; ils ne comptent pas comme réussites. Une divergence géométrique inexpliquée bloque le moteur concerné.

Un jalon matériel est accepté uniquement sur la configuration réellement testée avec résultats et observations signés par l’opérateur. Une plateforme ou une fonction sans essai reste « non qualifiée ». Toute modification ultérieure relance les tests impactés selon ses dépendances et ses risques.

Format minimal du rapport futur : `testId`, exigence, niveau T0–T5, date, environnement, révisions, fixture/programme et empreinte, résultat attendu, résultat mesuré, pièces justificatives, défauts, décision. **Statut initial de T1 à T5 dans le présent dossier : non exécuté.**

## 12. Couverture exécutée en ALP-0B

Le plan ci-dessus reste la cible du produit complet. L’exécution ALP-0B couvre T1 et une partie de T2 (sans transport GRBL, même simulé) :

| Couverture effectivement exercée | Preuve |
| --- | --- |
| Imports Gerber/Excellon et conversions inch/mm sur corpus borné | `tests/qualification.test.ts`, 5 circuits complets plus cas ciblés |
| Diamètre V, booléens, offsets, topologie imbriquée, résolution numérique | Oracles analytiques et mutations dans la même suite |
| Isolation, arrondi G-Code, rayon outil contre cuivre | Analyseur et distances indépendants de TraceMill/Clipper |
| Interpolation et segmentation de hauteur synthétique | Surface analytique, refus hors-grille et carte incomplète |
| UI du prototype et worker Vite | `tests/browser/prototype.spec.ts`, import/export, invalidation, annulation et parcours local |
| Charge | 300 pastilles et 15 pistes, 5 répétitions après préchauffage |

Dernière qualification complète : **39 tests Vitest et 6 tests Playwright réussis**, types et build réussis. Commande : `ALP_BROWSER_CHANNEL=chrome npm run qualify`. Les valeurs et rapports bruts sont disponibles dans [le rapport ALP-0B](QUALIFICATION_REPORT.md) et `reports/`. Ce décompte ne signifie pas que toutes les lignes du plan initial sont réalisées.

Non exécutés : corpus externe complet, tests différentiels avec un autre CAM, suites amont complètes, stockage, protocole GRBL, Windows et niveaux T3–T5. Aucune validation matérielle n’a eu lieu.

## 13. Couverture exécutée en P1

ALP-0B validée et figée avant P1 au tag `alp-0b-validated`. Les 39 contrôles historiques sont conservés ; l’assertion Excellon distingue désormais le décimal littéral valide des entiers ambigus. Les 6 scénarios navigateur ciblent l’URL explicite du laboratoire historique. Les nouvelles suites ajoutent 25 tests logiciels et 12 scénarios navigateur : import simultané et repères communs, Excellon décimal KiCad et Gerber Job, empreintes G-Code historiques, outils, paramètres, invalidations, simulation/export, outils persistants, IndexedDB, format portable et vue française.

Un défaut IndexedDB est injecté à la deuxième écriture pour vérifier l’annulation atomique et le maintien de l’état non enregistré. La restauration recharge les sources et paramètres mais jamais un ancien parcours. Les modes développement et production sont testés avec les mêmes scénarios.

Résultat : **64 tests logiciels et 18 scénarios navigateur**, plus types/build et mesures de cinq circuits en coordonnées source. Preuves, captures et limites : [P1_VALIDATION_REPORT.md](P1_VALIDATION_REPORT.md). Aucun niveau matériel T3–T5 ni protocole GRBL n’a été exécuté.

## 14. Couverture exécutée en P2

P2 ajoute 9 tests logiciels et 3 scénarios navigateur, tous conservés avec les suites historiques. Le coupon KiCad asymétrique exerce F.Cu/B.Cu, miroir autour d’un axe non nul, plan de masse, trois diamètres PTH, NPTH Ø3,2 mm, évidement et contour extérieur.

| IDs visés | Contrôle P2 exécuté | Preuve |
| --- | --- | --- |
| GEO-05/06 | dimensions Edge.Cuts, miroir B.Cu, conservation du texte source | `tests/p2/manufacturing.test.ts` |
| CAM-03/05 | isolation, dégagement et cuivre protégé | suite P2 + analyseur indépendant |
| CAM-06 | groupes PTH Ø0,8/1,0/1,2 et NPTH Ø3,2, programmes séparés, absence G81/G83 | suite P2 + exemples `reports/p2/gcode` |
| CAM-07 | rayon Ø1, contour intérieur/extérieur, quatre profondeurs, attaches | suite P2 + résultats géométriques |
| CAM-09 | relecture des six programmes, bornes Z et commandes acceptées | lot P2 + analyseur ALE |
| SAFE-05/09/11 | plaque, volume outil, fixation, export bloqué, consignes de changement/Z0 | tests logiciels et navigateur |
| UI-01/03/04 | configuration, simulation, ZIP et diagnostics visibles | `tests/browser/p2.spec.ts` |

Résultat : **73 tests logiciels, 21 scénarios navigateur en production et 21 en développement**, types, frontières et build réussis. Les zones interdites sont testées après dilatation au rayon de l’outil. Aucun niveau T3–T5, aucune communication GRBL et aucune compensation Z réelle n’ont été exécutés.

## 15. Couverture exécutée en P3

P3 ajoute 17 tests logiciels et 3 scénarios navigateur, tous conservés avec les suites antérieures. La qualification porte sur le texte G-Code final et sur un transport exclusivement virtuel.

| IDs visés | Contrôle P3 exécuté | Preuve |
| --- | --- | --- |
| CAM-09/10 | états modaux, G20/G21, G90/G91, arcs I/J et R, diagnostics inconnus | `tests/p3/qualification.test.ts` |
| SAFE-04/05 | refus cycles, G10/écritures persistantes, limites, brut et fixations | suite P3 et interface bloquante |
| STR-01/02/03 | fragments, FIFO `ok`, buffer en octets, délai | contrôleur virtuel et rapport de pannes |
| STR-04/05/06 | pause/reprise, erreur, alarme, reset, déconnexion sans reprise | `tests/p3/qualification.test.ts` |
| UI-01/03/04 | import externe inchangé, simulation synchronisée, profils persistants | `tests/browser/p3.spec.ts` |
| PRB-02/03 | interpolation synthétique, refus d’extrapolation, invalidation | suite P3 pure, sans commande de palpage |
| PRB-01/04 | plaque 0,80 mm, cuivre direct 0 mm, statistiques de répétabilité | calculs purs dans `src/probe/planning.ts` |
| HGT-01/02 | grille, durée, points interdits et plafond de taille | planification synthétique, aucune acquisition |

Résultat : **90 tests logiciels, 24 scénarios navigateur en production et 24 en développement**, types, frontières et build réussis. Les six programmes P2 sont relus par le nouvel analyseur et les dépendances restent inchangées. Aucun niveau matériel T3–T5, Web Serial, accès USB, EEPROM, mouvement, broche ou palpage réel n’a été exécuté.

## 16. Couverture exécutée en P4

P4 ajoute 14 tests logiciels et 3 scénarios navigateur, tous sur transports Web Serial simulés. Les 90 tests et 24 scénarios antérieurs restent exécutés.

| IDs visés | Contrôle P4 exécuté | Preuve |
| --- | --- | --- |
| SER-01/02/03 | ouverture manuelle, 115200 configurable, fragments CR/LF, délais | `tests/p4/control.test.ts` |
| SER-04/05/06 | bannière/reset, erreur, alarme, perte de flux, fermeture | suite P4 et session GRBL |
| SAFE-01/04/07 | aucune commande automatique, aucun `$H`/EEPROM/programme réel, armement | suite P4 et tests navigateur |
| JOG-01/04 | `$J=` unitaire, pas/vitesse, sérialisation, annulation 0x85 | suite P4 |
| ORG-01/03 | G92 X/Y/Z/XY, aucune reprise ou retour origine réel | suite P4 |
| PRB-01/04 | sonde active, absence contact, M5, `[PRB]`, 0,80 mm, double contact | suite P4 |
| UI-04/05 | mode réel distinct, diagnostic/export, commandes directes, absence Web Serial | `tests/browser/p4.spec.ts` |

Résultat attendu après passe finale : **104 tests logiciels, 27 scénarios navigateur en production et 27 en développement**, types/frontières/build réussis. Cela reste un niveau logiciel avec faux ports ; les critères matériels T3–T5 doivent être exécutés par l’utilisateur selon [FIRST_CONNECTION_GUIDE.md](FIRST_CONNECTION_GUIDE.md).

## 17. Couverture exécutée en P5

P4 a été validée matériellement par l’utilisateur. P5 ajoute 9 tests logiciels et 2 scénarios navigateur ; toutes les suites précédentes restent exécutées.

| IDs visés | Contrôle P5 exécuté | Preuve |
| --- | --- | --- |
| HGT-01/02 | grille plane/inclinée, statistiques et interpolation bilinéaire | `tests/p5/auto-level.test.ts` |
| HGT-03/08 | segmentation des lignes, corrections de coupe et dégagement | suite P5 et analyseur P3 |
| HGT-04 | refus extrapolation, cellule incomplète et carte invalidée | suite P5 |
| HGT-05/06 | référence Z, empreinte projet, outil et persistance du couple original/compensé | suite P5 et format projet |
| HGT-07 | déformation > 2 mm et erreurs de l’analyseur bloquantes | suite P5 |
| PRB-01/02/04 | M5, continuité ouverte/contact/ouverte, progression et arrêt au défaut | session GRBL + faux port navigateur |
| UI-01/04 | panneau direct sans assistant, 25 points, vues 2D/3D et export double | `tests/browser/p5.spec.ts` |

Résultat : **113 tests logiciels, 29 scénarios navigateur en production et 29 en développement**, types/frontières/build et rapport reproductible réussis. Le scénario complet utilise un faux port et ne remplace pas l’essai physique de la grille 20 × 20 mm. P6 et le G-Code d’usinage réel restent interdits.
