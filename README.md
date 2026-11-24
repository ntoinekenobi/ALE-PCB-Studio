# ALE PCB Studio

Application Web locale de préparation CAM pour PCB. **ALP-0B : prototype de qualification logicielle exécutable, au 24 novembre 2026.** L’architecture de phase 0 est approuvée ; l’interface complète de phase 1 et le pilotage matériel attendent une nouvelle validation.

Le prototype importe un Gerber cuivre et ses fichiers Excellon facultatifs, affiche cuivre et perçages, calcule l’isolation d’une pointe en V, relit le G-Code avec un analyseur indépendant et anime ce programme. Les cinq circuits synthétiques demandés sont inclus. Les fichiers restent sur le poste ; aucun compte ni backend métier n’est requis.

**Simulation uniquement. Aucun port série, aucune commande CNC, aucune écriture EEPROM, aucun palpage réel. Tous les exports portent la mention `NOT VALIDATED FOR HARDWARE` et le suffixe `SIMULATION-NON-VALIDE.nc`.**

## Lancer le prototype

Prérequis : Node.js ≥ 22.12 et npm ; environnement effectivement testé : Node 24.14, macOS ARM64, Google Chrome. L’installation initiale télécharge les dépendances. Ensuite, l’exécution et les calculs n’ont besoin que du serveur local.

```sh
cd "/Volumes/BigDocs/Developper/codex/ALE PCB Studio"
npm ci
npm run dev
```

Ouvrir [le prototype local](http://127.0.0.1:5173). Arrêter le serveur avec `Ctrl+C`. Sur un autre poste, utiliser le chemin de son checkout. Sous Windows, les mêmes commandes npm fonctionnent depuis PowerShell ; cette plateforme reste à tester.

1. Choisir un circuit de qualification ou charger **un** Gerber cuivre avec ses Excellon.
2. Régler angle total, diamètre d’extrémité, profondeur positive et passes latérales.
3. Cliquer sur **Calculer l’isolation**. Toute modification invalide l’ancien export.
4. Afficher les rapides si nécessaire, lancer **Simuler** ou déplacer le curseur.
5. Exporter le G-Code de test seulement si les contrôles logiciels passent.

Le cuivre est translaté à 5 mm du bord du brut numérique. La lecture est une animation géométrique de durée normalisée, pas une estimation d’usinage. Les trous Excellon sont visualisés, sans génération de parcours de perçage dans ce prototype. La compensation Z n’est exposée que dans les tests synthétiques.

## Vérifier et reproduire les résultats

```sh
npm run check
npm test
npm run build
npm run report
npx playwright install chromium
npm run test:e2e
```

Après installation du navigateur, `npm run qualify` exécute toute la chaîne. Pour utiliser Chrome déjà installé, sans téléchargement Chromium :

```sh
# macOS / shell POSIX
ALP_BROWSER_CHANNEL=chrome npm run qualify
```

```powershell
# Windows / PowerShell
$env:ALP_BROWSER_CHANNEL = "chrome"
npm run qualify
```

Pour vérifier aussi le mode développement : `ALP_BROWSER_CHANNEL=chrome ALP_DEV_SERVER=1 npm run test:e2e` (shell POSIX). Les six scénarios ont été exécutés avec succès dans les deux modes.

Les rapports JSON, mesures Markdown et G-Code de test sont réécrits dans `reports/`. Les valeurs temporelles varient selon la machine. `npm run fixtures` régénère les circuits analytiques avec Python 3. Le script de collecte des licences s’exécute à chaque build.

Pour vérifier le build statique local : `npm run build`, puis `npm run preview` et ouvrir [l’aperçu](http://127.0.0.1:4173). `dist/` contient les assets, fixtures, worker et notices ; aucun Node.js n’est nécessaire sur un futur hébergement HTTPS. Aucun déploiement n’a été réalisé. L’ouverture en `file://` n’est pas prise en charge ; pas encore de PWA ni de sauvegarde IndexedDB.

## Livrables ALP-0B

| Document / répertoire | Contenu |
| --- | --- |
| [QUALIFICATION_REPORT.md](QUALIFICATION_REPORT.md) | Décision sur TraceMill et Clipper2, preuves, portée de qualification |
| [reports/GEOMETRY_RESULTS.md](reports/GEOMETRY_RESULTS.md) | Mesures des cinq circuits, charge et compensation synthétique |
| [reports/qualification-results.json](reports/qualification-results.json) | Mesures brutes, environnement, versions |
| [CAM_ADAPTER.md](CAM_ADAPTER.md) | Interface indépendante, extraction ciblée, limites et mise à jour |
| [LIMITATIONS.md](LIMITATIONS.md) | Limitations observées et couverture restant à établir |
| [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) | Licences exactes et obligations de redistribution |
| [tests/](tests/) | Tests géométriques et tests navigateur du build Vite |
| [public/fixtures/](public/fixtures/) | Corpus analytique généré localement |
| [DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md) | État actualisé et prochaine porte de validation |

## Architecture et phase 0

React/TypeScript/Vite, Canvas et repères SVG ; CAM dans un Web Worker, derrière les contrats ALE. Seulement 26 fichiers nécessaires de `src/core` TraceMill sont incorporés, sans modification, avec commit et empreintes. Le moteur géométrique reste `clipper2-ts`. Aucun renderer Electron ni pilote matériel n’a été repris.

Les spécifications initiales restent les objectifs du produit : [spécification](PROJECT_SPECIFICATION.md), [audit initial](OPEN_SOURCE_AUDIT.md), [architecture](ARCHITECTURE.md), [sécurité CNC](CNC_SAFETY.md), [plan de tests](TEST_PLAN.md). Elles ne constituent pas une liste de fonctions déjà réalisées.

Le code original ALE n’a pas encore de licence de redistribution choisie (`private`, `UNLICENSED`). Les modules tiers conservent leurs licences permissives et leurs notices intégrales. La recommandation technique est de conserver l’adaptateur TraceMill/Clipper2 pour la suite, avec les restrictions du rapport. **Aucune phase suivante ni connexion matérielle ne démarre sans validation.**
