# ALE PCB Studio

**P4 — transport Web Serial, pilotage manuel et palpage Z simple, livrée le 25 novembre 2026 pour qualification physique par l’utilisateur.** P3 est validée au commit `e48c8a6`, tag `alp-p3-validated`. Le moteur TraceMill, ses 26 fichiers amont et les versions de dépendances restent figés.

ALE PCB Studio prépare et simule isolation, perçage, dégagement et découpe de PCB. Aucun compte, abonnement ou backend métier n’est requis. **P4 permet une connexion USB choisie par l’utilisateur, le diagnostic, des jogs unitaires, des origines temporaires et un palpage ponctuel. L’exécution réelle de programmes, la broche, l’EEPROM, le homing et l’Auto-Level restent interdits. Les G-Code sont non validés pour une utilisation matérielle.**

## Lancer l’application

Node.js ≥ 22.12 et npm sont nécessaires ; environnement testé : macOS ARM64, Node 24.14, Google Chrome.

```sh
cd "/Volumes/BigDocs/Developper/codex/ALE PCB Studio"
npm ci
npm run dev
```

Ouvrir [ALE PCB Studio](http://127.0.0.1:5173/). Si un serveur du projet est déjà actif sur ce port, le réutiliser. L’installation initiale nécessite Internet ; l’application fonctionne ensuite avec ses fichiers locaux, sans requête vers un service distant. Ne pas ouvrir `index.html` en `file://`.

## Utilisation P2, simulateur P3 et pilotage P4

1. Charger la carte de démonstration ou glisser les Gerber/Excellon dans l’atelier. Le bouton **Importer** accepte plusieurs fichiers simultanément, y compris le manifeste KiCad `.gbrjob`.
2. Vérifier les rôles reconnus : cuivre supérieur/inférieur, perçages, contour Edge.Cuts **exporté en Gerber**. Attribuer explicitement les couches ambiguës. Un nom déjà présent remplace ce fichier dans le projet et invalide les parcours.
3. Afficher/masquer les couches, zoomer à la molette, glisser la vue ou utiliser **Ajuster à la fenêtre**. **Mesurer une distance** utilise deux points ; Maj + glisser permet de déplacer la vue pendant la mesure. Les panneaux latéraux se redimensionnent à la souris ou au clavier sur leurs séparateurs.
4. Ajouter les opérations : isolation/dégagement sur une face cuivre, perçage par diamètre ou découpe Edge.Cuts. Sélectionner l’outil et les paramètres ; les profils sont des **exemples non validés sur notre machine**.
5. Dans **Paramètres**, déclarer le brut, son épaisseur, le placement, l’origine, le miroir B.Cu éventuel et les rectangles de fixation interdits.
6. Calculer et simuler chaque trajectoire. Les erreurs de cuivre protégé, contour, brut ou fixation bloquent l’export.
7. Exporter une opération seule ou le ZIP P2. Le lot contient un fichier par opération/outil, l’ordre, la liste d’outils et les consignes de changement manuel et de référencement Z0.

Les coordonnées source XY sont conservées. Le placement et le miroir X de B.Cu sont explicites et appliqués ensemble au cuivre, aux trous et au contour sans réécrire les sources. Cela garantit une transformation numérique contrôlée, pas l’alignement physique d’une fabrication double face.

Pour un export KiCad, importer ensemble les fichiers cuivre, le contour Edge.Cuts exporté en Gerber, le ou les fichiers `.drl` et le `.gbrjob`. ALE accepte les coordonnées Excellon décimales de KiCad sans commentaire `FILE_FORMAT` ; les coordonnées entières à zéros supprimés exigent toujours un format explicite. Le manifeste n’est pas dessiné : ses champs `FilesAttributes/Path/FileFunction` servent à reconnaître les fichiers aux noms personnalisés. Si les fichiers ont été renommés après la génération du manifeste, attribuer leur rôle manuellement ou régénérer le lot dans KiCad.

Le bouton **Charger le coupon de fabrication P2** charge un exemple KiCad asymétrique complet avec F.Cu/B.Cu, plan de masse, trois diamètres PTH, NPTH, contour intérieur et extérieur. La compensation Z reste limitée aux tests synthétiques historiques.

Après calcul des opérations, **Machine virtuelle** analyse et simule les six programmes depuis leur texte G-Code final. L’espace accepte aussi des fichiers externes `.nc`, `.gcode`, `.tap` et `.ngc`, affiche les commandes non prises en charge, suit les états modaux et ne modifie jamais le fichier importé. Le contrôleur, les jogs, l’origine, le streaming et la console sont exclusivement virtuels ; aucun port série n’existe en P3.

Le profil **ALE CNC 3018** conserve uniquement les caractéristiques confirmées : pas de fins de course ni homing, origines XY manuelles, sonde Z présente et plaque de contact de 0,80 mm. Courses, limites, vitesses, accélérations, broche, firmware, baud et buffer restent vides jusqu’au diagnostic réel. Le profil générique demeure séparé et entièrement indicatif.

Les jogs virtuels proposent les pas 0,01/0,1/1/10 mm ou un pas personnalisé, une vitesse réglable, les zéros X/Y/Z/XY, annulation et retour XY0 après dégagement Z. Le panneau Palpage valide seulement des paramètres et modèles synthétiques ; il ne contient aucun G38.2 ni accès matériel.

Dans l’espace Machine, choisir **Machine réelle · Web Serial** pour P4. Le bouton USB ouvre le sélecteur du navigateur ; aucune commande n’est envoyée automatiquement. Autoriser ensuite le diagnostic en lecture seule, examiner/exporter ses résultats, confirmer la zone libre et armer les mouvements. Les jogs réels sont unitaires et sérialisés. Les zéros utilisent `G92`, sans EEPROM. Consulter [FIRST_CONNECTION_GUIDE.md](FIRST_CONNECTION_GUIDE.md) avant le premier essai.

Le palpage P4C vérifie firmware GRBL 1.1, état modal `M5`, entrée PROBE, résultat `[PRB:…:1]` et retour inactif après remontée. La plaque applique 0,80 mm ; le cuivre direct applique 0 mm avec confirmation expérimentale. Aucun palpage ne démarre sans armement. Voir [PROBE_CALIBRATION.md](PROBE_CALIBRATION.md).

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

**Résultats : 104 tests logiciels (90 historiques + 14 P4), 27 scénarios navigateur en production et 27 en développement.** Les tests P4 emploient des ports série simulés ; aucune CNC réelle n’a été contactée. Les cinq G-Code historiques sont comparés à leurs SHA-256. Le build embarque les notices. `dist/` est autonome et statique ; aucun déploiement public n’a été réalisé.

Le [laboratoire historique ALP-0B](http://127.0.0.1:5173/?mode=qualification) reste accessible, avec ses six scénarios conservés. Son placement de qualification à +5 mm est explicitement indiqué dans cette ancienne interface ; l’atelier P1 utilise le repère source.

## Livrables

| Document | Contenu |
| --- | --- |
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

Captures de l’application : [pilotage réel P4 avec port mocké](reports/P4-real-control.png), [Machine virtuelle](reports/P3-machine-virtual.png), [G-Code bloqué](reports/P3-gcode-blocked.png), [lot de fabrication P2](reports/P2-manufacturing.png) et [fixation bloquante](reports/P2-stock-zones.png).

Les documents d’architecture et d’audit initiaux restent disponibles : [spécification](PROJECT_SPECIFICATION.md), [audit](OPEN_SOURCE_AUDIT.md), [architecture](ARCHITECTURE.md), [sécurité](CNC_SAFETY.md), [plan de tests](TEST_PLAN.md), [rapport ALP-0B](QUALIFICATION_REPORT.md) et [rapport P1](P1_VALIDATION_REPORT.md). Le code original ALE reste sans licence de redistribution choisie ; les licences tierces sont conservées. **P5 n’est pas commencé. La qualification physique P4 doit être effectuée par l’utilisateur avant toute extension.**
