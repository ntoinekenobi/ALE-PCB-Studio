# ALE PCB Studio

**P1 — interface d’atelier locale livrée le 24 novembre 2026, en attente de validation.** ALP-0B a été approuvée et conservée dans le commit `4fffe2c23fa1e1591fdacd30803ae2ea330c6496`, tag `alp-0b-validated`. Le moteur TraceMill, ses 26 fichiers amont et les versions de dépendances restent figés.

ALE PCB Studio prépare et simule les parcours d’isolation de PCB. Aucun compte, abonnement ou backend métier n’est requis. **Aucune connexion série, commande CNC, écriture EEPROM, broche ou palpage réel n’est disponible. Les G-Code sont non validés pour une utilisation matérielle.**

## Lancer l’application

Node.js ≥ 22.12 et npm sont nécessaires ; environnement testé : macOS ARM64, Node 24.14, Google Chrome.

```sh
cd "/Volumes/BigDocs/Developper/codex/ALE PCB Studio"
npm ci
npm run dev
```

Ouvrir [ALE PCB Studio](http://127.0.0.1:5173/). Si un serveur du projet est déjà actif sur ce port, le réutiliser. L’installation initiale nécessite Internet ; l’application fonctionne ensuite avec ses fichiers locaux, sans requête vers un service distant. Ne pas ouvrir `index.html` en `file://`.

## Utilisation P1

1. Charger la carte de démonstration ou glisser les Gerber/Excellon dans l’atelier. Le bouton **Importer** accepte plusieurs fichiers simultanément, y compris le manifeste KiCad `.gbrjob`.
2. Vérifier les rôles reconnus : cuivre supérieur/inférieur, perçages, contour Edge.Cuts **exporté en Gerber**. Attribuer explicitement les couches ambiguës. Un nom déjà présent remplace ce fichier dans le projet et invalide les parcours.
3. Afficher/masquer les couches, zoomer à la molette, glisser la vue ou utiliser **Ajuster à la fenêtre**. **Mesurer une distance** utilise deux points ; Maj + glisser permet de déplacer la vue pendant la mesure. Les panneaux latéraux se redimensionnent à la souris ou au clavier sur leurs séparateurs.
4. Sélectionner une opération, une pointe V et ses paramètres. Les avances, plongées, broche et hauteur de sécurité sont appliquées au programme de simulation. Les profils sont des **exemples non validés sur notre machine**.
5. Calculer les trajectoires, inspecter les zones inaccessibles et comparer le cuivre protégé initial au cuivre théoriquement conservé. La largeur demandée peut augmenter le nombre de passes avec recouvrement 50 %, jusqu’à quatre. Les erreurs ne sont pas masquées et bloquent l’export.
6. Lire/mettre en pause la simulation et régler sa vitesse. L’export ouvre un rapport d’avertissements ; le fichier téléchargé porte le suffixe `SIMULATION-NON-VALIDE.nc`.

Les coordonnées source XY sont conservées pour toutes les couches et pour l’export P1. Les unités inch sont converties en mm, sans translation, rotation ou miroir individuel. Cela garantit la conservation du repère des fichiers, pas le recalage automatique de fichiers provenant d’origines différentes. La face inférieure est affichée depuis le dessus sans miroir ; son usinage reste non qualifié.

Pour un export KiCad, importer ensemble les fichiers cuivre, le contour Edge.Cuts exporté en Gerber, le ou les fichiers `.drl` et le `.gbrjob`. ALE accepte les coordonnées Excellon décimales de KiCad sans commentaire `FILE_FORMAT` ; les coordonnées entières à zéros supprimés exigent toujours un format explicite. Le manifeste n’est pas dessiné : ses champs `FilesAttributes/Path/FileFunction` servent à reconnaître les fichiers aux noms personnalisés. Si les fichiers ont été renommés après la génération du manifeste, attribuer leur rôle manuellement ou régénérer le lot dans KiCad.

L’isolation V du cuivre supérieur est l’opération CAM disponible. Fraises cylindriques et forets peuvent être créés, modifiés, dupliqués et supprimés dans la bibliothèque ; leurs parcours de perçage/fraisage et la découpe de contour restent hors du périmètre qualifié. Les opérations sont calculées/exportées individuellement. La compensation Z reste limitée aux tests synthétiques.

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

**Résultats : 64 tests logiciels (39 ALP-0B + 25 P1), 18 scénarios navigateur (6 ALP-0B + 12 P1).** Les cinq G-Code historiques sont comparés à leurs SHA-256 au tag de référence. Le build embarque les notices. `dist/` est autonome et statique ; aucun déploiement public n’a été réalisé. `npm run preview` permet de vérifier ce build sur [le port 4173](http://127.0.0.1:4173/).

Le [laboratoire historique ALP-0B](http://127.0.0.1:5173/?mode=qualification) reste accessible, avec ses six scénarios conservés. Son placement de qualification à +5 mm est explicitement indiqué dans cette ancienne interface ; l’atelier P1 utilise le repère source.

## Livrables

| Document | Contenu |
| --- | --- |
| [P1_VALIDATION_REPORT.md](P1_VALIDATION_REPORT.md) | Couverture P1, preuves, décisions et limites |
| [reports/P1_GEOMETRY_RESULTS.md](reports/P1_GEOMETRY_RESULTS.md) | Mesures en coordonnées source et comparaison du cuivre |
| [reports/p1/results.json](reports/p1/results.json) | Résultats bruts, référence Git et vérification des dépendances |
| [LIMITATIONS.md](LIMITATIONS.md) | Limites actuelles du produit et de sa qualification |
| [DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md) | Phases et portes de validation actualisées |
| [CAM_ADAPTER.md](CAM_ADAPTER.md) | Adaptation du moteur, dont extension P1 |
| [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) | Licences, attributions et redistribution |

Captures de l’application réelle : [atelier](reports/P1-desktop.png), [bibliothèque](reports/P1-tools.png), [erreurs géométriques](reports/P1-geometry-warning.png).

Les documents d’architecture et d’audit initiaux restent disponibles : [spécification](PROJECT_SPECIFICATION.md), [audit](OPEN_SOURCE_AUDIT.md), [architecture](ARCHITECTURE.md), [sécurité](CNC_SAFETY.md), [plan de tests](TEST_PLAN.md), [rapport ALP-0B](QUALIFICATION_REPORT.md). Le code original ALE reste sans licence de redistribution choisie ; les licences tierces sont conservées. **Attendre la validation utilisateur avant toute phase de pilotage matériel.**
