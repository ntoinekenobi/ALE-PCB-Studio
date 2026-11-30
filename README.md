# ALE PCB Studio

**P6 — première gravure réelle, livrée logiciellement le 25 novembre 2026 pour essai physique par l’utilisateur.** P5 est validée et figée ; le moteur TraceMill, ses 26 fichiers amont et les versions de dépendances restent figés.

ALE PCB Studio prépare et simule l’isolation, le perçage et le dégagement de cuivre sur une carte déjà découpée. Aucun compte, abonnement ou backend métier n’est requis. **L’isolation et les perçages PTH/NPTH partagent le même référentiel. Edge.Cuts reste une référence physique, sans parcours de découpe dans l’atelier normal. L’EEPROM et le homing restent interdits.**

## Lancer l’application

Node.js ≥ 22.12 et npm sont nécessaires ; environnement testé : macOS ARM64, Node 24.14, Google Chrome.

```sh
cd "/Volumes/BigDocs/Developper/codex/ALE PCB Studio"
npm ci
npm run dev
```

Ouvrir [ALE PCB Studio](http://127.0.0.1:5173/). Si un serveur du projet est déjà actif sur ce port, le réutiliser. L’installation initiale nécessite Internet ; l’application fonctionne ensuite avec ses fichiers locaux, sans requête vers un service distant. Ne pas ouvrir `index.html` en `file://`.

### Application macOS autonome

L’icône fournie pour ALE PCB Studio est conservée dans `scripts/macos/AppIcon.png` ; le packaging génère les tailles macOS et l’intègre dans le lanceur pour le Finder et le Dock.

Le dossier `release/` contient **ALE PCB Studio.app** et son ZIP après construction. Déplacer l’application dans Applications si souhaité, puis double-cliquer dessus : son serveur local démarre et Google Chrome ouvre `http://127.0.0.1:5173/`. Chrome doit être installé ; Node.js est inclus dans le package. Les projets restent accessibles dans le même profil Chrome et à la même origine que le serveur de développement.

Arrêter d’abord un éventuel `npm run dev` avec Ctrl+C : le lanceur refuse de démarrer si le port 5173 est occupé. Fermer l’onglet Chrome laisse le serveur actif. Après enregistrement et fin des opérations CNC, quitter **ALE PCB Studio** depuis le Dock ou son menu (Cmd+Q) pour arrêter le serveur.

Pour reconstruire le package après une modification du code, quitter le lanceur puis exécuter sur macOS avec les outils de ligne de commande Xcode et un binaire officiel autonome de Node.js :

```sh
npm run test:package
npm run package:mac
```

Le script inclut le site compilé, Node.js et les licences, compile le lanceur natif pour l’architecture du Mac de construction, puis produit `release/ALE-PCB-Studio-macOS-arm64.zip` sur Apple Silicon (`x86_64` sur Intel). Le premier packaging télécharge la licence correspondant à Node ; les suivants réutilisent `.packaging-cache/`. Le package est signé localement, sans certificat Developer ID ni notarisation Apple ; sa distribution sur un autre Mac peut nécessiter une autorisation macOS. Le ZIP est autonome et ne dépend pas du dossier source.

## Parcours normal de fabrication

ALE présente désormais un seul atelier. Les commandes de projet sont en haut, les fichiers et opérations à gauche, la carte au centre, les paramètres de l’opération à droite et le pilotage CNC dans un panneau compact intégré. Les exemples, coupons et écrans de qualification sont absents de l’interface normale ; l’URL `?developer=1` les réserve aux tests historiques.

1. Glisser les Gerber/Excellon dans l’atelier ou utiliser **Importer Gerber**. L’import accepte plusieurs fichiers simultanément, y compris le manifeste KiCad `.gbrjob`.
2. Vérifier les rôles reconnus : cuivre supérieur/inférieur, perçages, contour Edge.Cuts **exporté en Gerber**. Attribuer explicitement les couches ambiguës. Un nom déjà présent remplace ce fichier dans le projet et invalide les parcours.
3. Afficher/masquer les couches, zoomer à la molette, glisser la vue ou utiliser **Ajuster à la fenêtre**. **Mesurer une distance** utilise deux points ; Maj + glisser permet de déplacer la vue pendant la mesure. Les panneaux latéraux se redimensionnent à la souris ou au clavier sur leurs séparateurs.
4. Ajouter les opérations : isolation/dégagement sur une face cuivre, perçage par diamètre. Edge.Cuts décrit la carte déjà découpée et reste une référence ; aucune opération de découpe n’est créée dans l’atelier normal. Sélectionner l’outil et les paramètres ; les profils sont des **exemples non validés sur notre machine**.
5. Dans **Paramètres**, déclarer le brut, son épaisseur, le placement, l’origine, le miroir B.Cu éventuel et les rectangles de fixation interdits. Un nouveau projet ne présume aucune dimension de plaque : le contour Gerber indique le PCB, pas la plaque physique montée sur la CNC.
6. Calculer et simuler chaque trajectoire. Les erreurs de cuivre protégé, contour, brut ou fixation bloquent le lancement et le motif exact reste affiché.
7. Ouvrir **Connexion CNC**, confirmer directement les dimensions visibles de la plaque, définir XY, palper Z. L’Auto-Level est facultatif et désactivé par défaut ; sa compensation n’est sélectionnée que lorsqu’il est activé et dispose d’une carte valide.
8. Utiliser au besoin **Vérifier le périmètre** — déplacement rapide, broche arrêtée — ou le **parcours à vide complet** avec Z sécurisé.
9. Lancer avec le grand bouton de l’opération. Une seule confirmation récapitule plaque fixée, outil serré, pinces retirées, zone libre et coupure accessible. ALE commande ensuite la broche, attend sa stabilisation, diffuse le programme et termine par M5.
10. Pour une fabrication complète, conserver la plaque et l’origine XY entre les opérations, changer l’outil, refaire uniquement la référence Z puis poursuivre dans l’ordre affiché.

Les coordonnées source XY sont conservées. Le placement et le miroir X de B.Cu sont explicites et appliqués ensemble au cuivre, aux trous et au contour sans réécrire les sources. Cela garantit une transformation numérique contrôlée, pas l’alignement physique d’une fabrication double face.

Pour un export KiCad, importer ensemble les fichiers cuivre, le contour Edge.Cuts exporté en Gerber, le ou les fichiers `.drl` et le `.gbrjob`. ALE accepte les coordonnées Excellon décimales de KiCad sans commentaire `FILE_FORMAT` ; les coordonnées entières à zéros supprimés exigent toujours un format explicite. Le manifeste n’est pas dessiné : ses champs `FilesAttributes/Path/FileFunction` servent à reconnaître les fichiers aux noms personnalisés. Si les fichiers ont été renommés après la génération du manifeste, attribuer leur rôle manuellement ou régénérer le lot dans KiCad.

Une couche identifiée **F.Cu** ou **B.Cu** crée directement son opération d’isolation. Avec une seule face cuivre, cette face est également appliquée aux opérations de perçage : elle n’est plus réglable indépendamment. Pour B.Cu, choisir explicitement aucune transformation, un miroir horizontal gauche/droite — recommandé pour un Gerber B.Cu KiCad standard non préalablement inversé — ou un miroir vertical haut/bas. Les vues **Originale du Gerber**, **Physique côté cuivre** et **Utilisée pour l’usinage** séparent les coordonnées source de la transformation réellement transmise au G-Code.

Le coupon KiCad asymétrique historique reste disponible dans les outils techniques. Il sert aux tests de non-régression, pas de prérequis à la fabrication d’un fichier utilisateur.

Après calcul, le panneau **CNC** intégré analyse et simule les programmes depuis leur texte G-Code final. L’ancien écran CNC indépendant n’est plus utilisé dans le parcours normal. Le simulateur détaillé et l’import technique de fichiers `.nc`, `.gcode`, `.tap` et `.ngc` restent accessibles uniquement avec `?developer=1` pour les non-régressions.

Le profil **ALE CNC 3018** conserve uniquement les caractéristiques confirmées : pas de fins de course ni homing, origines XY manuelles, sonde Z présente et plaque de contact de 0,80 mm. Courses, limites, vitesses, accélérations, broche, firmware, baud et buffer restent vides jusqu’au diagnostic réel. Le profil générique demeure séparé et entièrement indicatif.

Les jogs virtuels proposent les pas 0,01/0,1/1/10 mm ou un pas personnalisé, une vitesse réglable, les zéros X/Y/Z/XY, annulation et retour XY0 après dégagement Z. Le panneau Palpage valide seulement des paramètres et modèles synthétiques ; il ne contient aucun G38.2 ni accès matériel.

Dans le panneau CNC, **Connecter** ouvre le sélecteur Web Serial, attend la fin réelle du redémarrage GRBL puis effectue le diagnostic en lecture seule. Les requêtes sont réessayées si le premier statut est perdu pendant le démarrage USB. Une confirmation concise arme ensuite les mouvements. Les jogs réels sont unitaires et sérialisés. Les zéros utilisent `G92`, sans EEPROM. L’ancien assistant de mise en service reste retiré du parcours normal.

Les confirmations de sonde s’affichent au centre de l’écran : fixer la sonde avant **Palper Z**, l’**Auto-Level** ou une remesure ; retirer la sonde et les pinces après la mesure et avant l’usinage. Le changement d’outil rappelle de conserver XY et de refaire Z. **Annuler**, la croix et Échap ferment la confirmation sans lancer l’action. Ces fenêtres ne modifient pas les calculs CAM ni les commandes GRBL existantes.


Le palpage simple vérifie firmware GRBL 1.1, état modal `M5`, entrée PROBE, résultat `[PRB:…:1]` et retour inactif après remontée. La plaque applique 0,80 mm ; le cuivre direct applique 0 mm et a été validé matériellement par l’utilisateur.

Le panneau **Auto-Level** mesure le rectangle couvrant les trajectoires de gravure, dans la zone utile de la plaque physique déclarée. La marge choisie est appliquée aux bords de cette plaque : sur 100 × 70 mm, 3 mm donnent X3–97/Y3–67 et 5 mm donnent X5–95/Y5–65, en tenant aussi compte du rayon de l’outil. Edge.Cuts reste un contour du dessin et une référence du miroir ; il ne crée pas de zone de fixation. Les fixations explicitement dessinées sont exclues. Avec un Z0 déjà établi pour l’outil, le départ depuis XY0 rejoint la grille à la hauteur de sécurité avant toute descente de palpage ; le retour XY0 s’effectue à cette hauteur. Aucune coordonnée des pistes ou des perçages n’est modifiée. Lire [AUTO_LEVEL.md](AUTO_LEVEL.md) pour les détails.

Pour l’isolation, ALE ignore par défaut les boucles fermées entourant presque toute la couche cuivre lorsqu’il existe des parcours internes. Le bord d’un plan de masse reste visible comme géométrie Gerber, mais n’est ni gravé ni assimilé à une découpe. Edge.Cuts reste uniquement une référence visible dans l’atelier normal. Les anciens outils de découpe sont réservés à l’URL technique `?developer=1`.

Dans P6, sélectionner ensuite **Compensé Auto-Level**. Le panneau **Fabrication réelle** exige une carte valide si la compensation est activée, sinon un Z0 avec l’outil sélectionné, les références, le brut et ses fixations, le retrait des pinces et l’accès à la coupure physique. Effectuer d’abord le parcours à vide : M3/M4 sont neutralisés et tous les Z absolus sont relevés. Lire [FIRST_REAL_ENGRAVING.md](FIRST_REAL_ENGRAVING.md) avant toute rotation de broche.

Pour fabriquer la carte complète sans la déplacer, importer ensemble le cuivre, les fichiers Excellon PTH/NPTH et Edge.Cuts, puis cliquer **Préparer la gravure et les perçages**. L’ordre est isolation, PTH par diamètre, puis NPTH par diamètre. Les anciennes opérations de découpe sont retirées de cette préparation. Le miroir utilise un axe commun au projet : Edge.Cuts, sinon l’enveloppe des couches cuivre, sinon celle des fichiers de perçage. L’axe ne dépend ni de l’opération sélectionnée ni de la visibilité. La marge protège les fixations sans translater les coordonnées, et renseigner les dimensions conserve le repère XY. Chaque carte d’opération indique l’outil, le nombre de trous/trajectoires, les paramètres, le temps estimé et l’état.

Chaque programme termine par M5, dégagement Z puis retour XY0 avant M30 ; aucune origine n’est redéfinie. Après son exécution complète et le retour `Idle`, sélectionner l’opération suivante puis utiliser **Préparer le changement d’outil** : ALE envoie M5 et un dégagement Z seulement. Ne pas retirer la plaque et ne pas redéfinir XY. Monter l’outil, confirmer le serrage, placer celui-ci sur la zone fixe conductrice non usinée, refaire le palpage Z puis exécuter un parcours à vide.

Les forets PCB de Ø0,1 à Ø3,2 mm par pas de 0,1 sont disponibles dans **Mes outils**. La bibliothèque permet de saisir un autre diamètre entre 0,01 et 10 mm ; l’import Excellon ajoute également les profils manquants au diamètre exact. Les anciens groupes associés à un foret de diamètre différent sont réaffectés sans modifier leur profondeur programmée. Un défaut de calcul reste affiché comme une erreur de perçage, sans demande trompeuse de dimensions de plaque.

La catégorie **Mes outils** contient les références physiques CncFraises T01 `PJ1D30EVOMAX` et T02 `FC2D1004FTEVO`. T01 est le choix initial d’une nouvelle isolation avec 0,11 mm, 100/30 mm/min, une passe et grille Auto-Level 5 mm ; son diamètre effectif théorique est calculé par la formule V-Cut (0,1589 mm à 0,11 mm). T02 est enregistrée comme fraise FishTail Ø1 mm à deux dents, coupe au centre : elle reste distincte d’un foret PCB. Son emploi pour un trou exactement Ø1,000 mm exige une confirmation expérimentale explicite ; ALE ne substitue jamais silencieusement un diamètre. Tous les paramètres d’usinage associés restent modifiables et expérimentaux.

## Projets et outils

**Enregistrer** écrit dans IndexedDB les sources, outils, opérations, paramètres et préférences. Projet et bibliothèque sont écrits dans une transaction atomique ; une erreur reste affichée et le projet reste marqué non enregistré. Les modifications de bibliothèque effectuées dans son dialogue sont persistées immédiatement ; les modifications de géométrie depuis le panneau droit sont conservées avec **Enregistrer**. Un outil utilisé ne peut pas être supprimé avant réaffectation de ses opérations.

**Ouvrir un projet** liste les sauvegardes du navigateur courant. **Exporter → Exporter le projet ALE** crée un fichier `.ale-pcb.json` versionné et transférable entre postes. Le réimport reconstruit les géométries et exige un nouveau calcul CAM : aucun ancien G-Code ne peut être réutilisé silencieusement. Les versions futures, références cassées et valeurs invalides sont refusées.

Le stockage est propre à l’origine du navigateur : `127.0.0.1:5173`, `localhost:5173` et le port de prévisualisation sont des espaces différents. Un fichier ALE portable permet de passer de l’un à l’autre. L’effacement des données du navigateur efface les sauvegardes locales ; exporter les projets utiles. Pas de synchronisation serveur, de sauvegarde automatique périodique ou de fusion entre onglets.

## Tests et build

```sh
npm run check
npm test
npm run build
npm run report
npx playwright install chromium
npm run test:e2e
npm run report:p1
npm run report:p2
npm run report:p3
npm run report:p4
npm run report:p5
```

Ou, avec Google Chrome déjà installé, exécuter toute la chaîne :

```sh
ALP_BROWSER_CHANNEL=chrome npm run qualify
```

Tester aussi le serveur de développement :

```sh
ALP_BROWSER_CHANNEL=chrome ALP_DEV_SERVER=1 npm run test:e2e
```

Sous PowerShell, définir les variables séparément, par exemple `$env:ALP_BROWSER_CHANNEL = "chrome"`, puis `npm run qualify`. Windows reste une plateforme cible non exécutée dans ce rapport.

**Résultats : 136 tests logiciels, 35 scénarios navigateur en production et 35 en développement.** Un scénario part d’un projet vide, importe un Gerber utilisateur, renseigne explicitement le brut dans le panneau CNC, laisse ALE recalculer automatiquement, connecte un transport simulé, définit XY, palpe Z puis atteint et déclenche le grand bouton de gravure. Les contrôles supplémentaires vérifient l’absence de dimensions présumées, la migration de l’ancien brut non confirmé, un contrôleur muet pendant son redémarrage USB, la stabilité du repère CNC lors des changements de marge, les rapides sûrs hors grille et la suppression du seul pourtour extérieur d’un plan de masse tout en conservant ses isolations internes. Les autres scénarios contrôlent T01/T02, miroirs, invalidations, Auto-Level, parcours à vide, périmètre sans broche et changements d’outil. Aucune CNC réelle n’a été contactée par Codex.

Le [laboratoire historique ALP-0B](http://127.0.0.1:5173/?mode=qualification) reste accessible, avec ses six scénarios conservés. Son placement de qualification à +5 mm est explicitement indiqué dans cette ancienne interface ; l’atelier P1 utilise le repère source.

## Livrables

| Document | Contenu |
| --- | --- |
| [P6_VALIDATION_REPORT.md](P6_VALIDATION_REPORT.md) | Streaming réel, protections, tests et limites P6 |
| [FIRST_REAL_ENGRAVING.md](FIRST_REAL_ENGRAVING.md) | Procédure exacte du parcours à vide et du premier coupon |
| [P5_VALIDATION_REPORT.md](P5_VALIDATION_REPORT.md) | Qualification logicielle P5, résultats et porte d’essai physique |
| [AUTO_LEVEL.md](AUTO_LEVEL.md) | Procédure 25 points, sécurité, carte et compensation |
| [P4_VALIDATION_REPORT.md](P4_VALIDATION_REPORT.md) | Qualification logicielle P4 et séparation de la qualification physique |
| [FIRST_CONNECTION_GUIDE.md](FIRST_CONNECTION_GUIDE.md) | Première connexion et essais manuels progressifs |
| [GRBL_REAL_TRANSPORT.md](GRBL_REAL_TRANSPORT.md) | Web Serial, diagnostic, commandes et invariants |
| [PROBE_CALIBRATION.md](PROBE_CALIBRATION.md) | Plaque 0,80 mm, cuivre direct et répétabilité |
| [P3_VALIDATION_REPORT.md](P3_VALIDATION_REPORT.md) | Couverture P3, preuves, décisions et porte P4 |
| [GCODE_VALIDATION.md](GCODE_VALIDATION.md) | Sous-ensemble analysé, états modaux et diagnostics |
| [GRBL_PROTOCOL.md](GRBL_PROTOCOL.md) | Transport virtuel, buffer, erreurs et limites |
| [MACHINE_PROFILES.md](MACHINE_PROFILES.md) | Schéma et statut indicatif du profil CNC 3018 |
| [reports/P3_GCODE_RESULTS.md](reports/P3_GCODE_RESULTS.md) | Résultats des six programmes P2 |
| [reports/P3_FAILURE_SCENARIOS.md](reports/P3_FAILURE_SCENARIOS.md) | Injections de pannes GRBL virtuelles |
| [P2_VALIDATION_REPORT.md](P2_VALIDATION_REPORT.md) | Couverture P2, preuves, décisions et limites |
| [reports/P2_GEOMETRY_RESULTS.md](reports/P2_GEOMETRY_RESULTS.md) | Mesures de miroir, perçage, découpe et collisions |
| [reports/p2/results.json](reports/p2/results.json) | Résultats bruts et vérification du jalon P1 |
| [reports/p2/gcode](reports/p2/gcode) | Six exemples G-Code indépendants et non validés matériellement |
| [LIMITATIONS.md](LIMITATIONS.md) | Limites actuelles du produit et de sa qualification |
| [DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md) | Phases et portes de validation actualisées |
| [CAM_ADAPTER.md](CAM_ADAPTER.md) | Adaptation du moteur, dont extension P2 |
| [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) | Licences, attributions et redistribution |

Captures de l’application : [parcours à vide réel P6 sur port mocké](reports/P6-real-dry-run.png), [Auto-Level P5](reports/P5-auto-level.png), [pilotage réel P4 avec port mocké](reports/P4-real-control.png), [Machine virtuelle](reports/P3-machine-virtual.png), [G-Code bloqué](reports/P3-gcode-blocked.png), [lot de fabrication P2](reports/P2-manufacturing.png) et [fixation bloquante](reports/P2-stock-zones.png).

Les documents d’architecture et d’audit initiaux restent disponibles : [spécification](PROJECT_SPECIFICATION.md), [audit](OPEN_SOURCE_AUDIT.md), [architecture](ARCHITECTURE.md), [sécurité](CNC_SAFETY.md), [plan de tests](TEST_PLAN.md), [rapport ALP-0B](QUALIFICATION_REPORT.md) et [rapport P1](P1_VALIDATION_REPORT.md). Le code original ALE reste sans licence de redistribution choisie ; les licences tierces sont conservées. **Le parcours à vide puis la première gravure P6 doivent maintenant être exécutés et validés par l’utilisateur avant toute phase suivante.**

Le contrôle CNC des opérations de perçage et de découpe utilise la profondeur explicitement définie dans l’opération, y compris la pénétration dans le martyr. Un réglage de 3 mm sur une plaque de 1,7 mm est donc accepté sans modifier le G-Code ni les coordonnées XY. Les limites XY, les fixations et les limites machine restent vérifiées. Un refus affiche son motif et sa ligne dans le panneau de lancement.
