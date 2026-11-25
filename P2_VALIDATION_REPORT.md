# Rapport de validation logicielle P2

25 novembre 2026 — **P2 fabrication complète de PCB simple face livrée en simulation et arrêtée à sa porte de validation.** P1 a été validée par le responsable du projet, conservée au commit `d29b09608d38f1f3dee12864d07e0f343c1ff63c` et au tag annoté `alp-p1-validated` avant le développement P2.

Ce rapport ne valide ni une CNC, ni un outil, ni des paramètres de coupe. Aucun port série, contrôleur GRBL, palpage, mouvement, accès EEPROM ou déploiement public n’a été utilisé.

## 1. Périmètre livré

- Import et alignement dans le repère source de F.Cu, B.Cu, Excellon PTH/NPTH, Edge.Cuts Gerber et manifeste `.gbrjob`.
- Transformation B.Cu explicite `aucune` ou `miroir X`, autour d’un axe affiché et paramétrable. Les textes sources ne sont jamais réécrits.
- Isolation à pointe V avec largeur demandée et passes multiples, contrôle du cuivre protégé et signalement des espaces inaccessibles.
- Dégagement optionnel du cuivre excédentaire par fraise cylindrique, avec marge protégée et pas latéral.
- Perçage PTH/NPTH groupé par diamètre, un programme par foret, plongées/retraits explicites G0/G1 et aucun cycle fixe G81/G83.
- Découpe intérieure/extérieure, compensation au rayon de fraise, passes en profondeur et attaches sur le contour extérieur.
- Plaque brute, épaisseur cuivre, placement, origines XY/Z et zones de fixation interdites. Les zones sont dilatées du rayon de l’outil lors du contrôle.
- Export ZIP local contenant un G-Code indépendant par opération, rapport de contrôle, liste des outils, projet ALE et avertissement matériel.
- Simulation locale et analyse indépendante du texte G-Code généré.

Le coupon de qualification asymétrique se trouve dans [`public/fixtures/p2`](public/fixtures/p2) : source KiCad, deux faces cuivre, plan de masse, trois diamètres PTH, deux NPTH, contour extérieur et évidement intérieur.

## 2. Architecture et préservation des jalons

Le moteur CAM validé n’a pas été modifié : les 26 fichiers TraceMill intégrés sont byte-identiques au manifeste amont. `clipper2-ts` reste verrouillé à `2.0.1-19`. Aucune dépendance ni ligne du lockfile n’a changé depuis P1.

Les fonctions P2 sont dans l’adaptateur ALE : transformation, préparation des opérations, post-traitement, contrôle du brut et packaging. Le worker accepte un calcul d’opération ou de lot ; React ne dépend pas des types TraceMill. Le vérificateur G-Code reste indépendant du postprocesseur et de Clipper2.

| Jalon | Référence |
| --- | --- |
| ALP-0B | `4fffe2c`, tag `alp-0b-validated` |
| P1 validée | `d29b096`, tag `alp-p1-validated` |
| Branche P2 | `codex/p2-pcb-manufacturing` |

## 3. Qualification exécutée

| Contrôle | Résultat |
| --- | ---: |
| TypeScript + frontières d’architecture | réussi |
| Fichiers TraceMill amont | 26/26 byte-identiques |
| Tests logiciels Vitest | **73/73** |
| Scénarios Playwright sur build production | **21/21** |
| Scénarios Playwright sur serveur Vite développement | **21/21** |
| Build statique Vite | réussi |
| Dépendances et lockfile comparés à P1 | inchangés |
| Connexion ou commande matérielle | **aucune** |

Les 73 tests comprennent 39 contrôles ALP-0B, 25 contrôles P1 et 9 contrôles P2. Les 21 scénarios navigateur comprennent 6 scénarios historiques, 12 scénarios P1 et 3 scénarios P2. Aucune régression n’a été masquée ou ignorée.

Les contrôles P2 couvrent : import du coupon, dimensions 60 × 40 mm, PTH/NPTH, miroir B.Cu, conservation des sources, perçage par diamètre, absence de cycles fixes, compensation de découpe, quatre niveaux de profondeur, attaches, dégagement, collision de fixation, lot multi-outil et structure ZIP UTF-8.

## 4. Résultats géométriques

Le détail reproductible est dans [reports/P2_GEOMETRY_RESULTS.md](reports/P2_GEOMETRY_RESULTS.md) et [reports/p2/results.json](reports/p2/results.json).

- Contour source : X 10–70 mm, Y 10–50 mm, soit 60 × 40 mm.
- Fraise de découpe Ø1 mm : contour extérieur compensé attendu X 9,5–70,5 mm.
- Profondeur de découpe : 1,7 mm en quatre passes maximales de 0,5 mm.
- Perçages séparés : PTH Ø0,8, Ø1,0 et Ø1,2 mm, puis NPTH Ø3,2 mm ; profondeur d’exemple 1,7 mm.
- Miroir B.Cu qualifié numériquement autour de X=40 mm sur une géométrie asymétrique.
- Aucune opération du lot de référence ne retire du cuivre protégé au-delà de la tolérance logicielle.
- Une fixation croisant le premier perçage bloque l’export ; le rayon du foret est inclus dans l’enveloppe.

Les exemples de G-Code se trouvent dans [`reports/p2/gcode`](reports/p2/gcode). Ils portent tous le marquage `SIMULATION-NON-VALIDE` et ont été relus par l’analyseur ALE. Ce dernier est un analyseur indépendant, pas un émulateur certifié de firmware GRBL.

## 5. Export et procédure d’atelier documentée

Le ZIP contient un G-Code par opération, `RAPPORT_CONTROLE.md`, `LISTE_OUTILS.csv`, le projet `.ale-pcb.json` et `AVERTISSEMENT.txt`. Le rapport impose un changement manuel d’outil avec broche arrêtée et un nouveau référencement Z0 sur le dessus du cuivre. L’origine XY ne doit pas changer entre les programmes d’une même face. Ces consignes documentent une future procédure ; l’application P2 ne pilote pas la machine et ne certifie pas que l’opérateur les a exécutées.

## 6. Limites et blocages résiduels

- P2 qualifie une face à la fois. L’affichage F.Cu/B.Cu et le miroir numérique ne constituent pas une procédure physique double face : aucun pion d’alignement, retournement, nouveau Z0 ou nouvelle carte de hauteur n’est qualifié.
- Le corpus P2 est synthétique et généré pour le projet. Les variantes Gerber/Excellon restent limitées au domaine documenté dans [LIMITATIONS.md](LIMITATIONS.md).
- Les attaches sont distribuées régulièrement sur le plus grand contour extérieur ; leur placement manuel n’est pas éditable point par point.
- Le dégagement emploie des offsets concentriques avec une limite de 250 itérations. Ce n’est ni une poche adaptative ni une garantie de nettoyage physique complet.
- Les collisions utilisent le volume nominal 2D de l’outil et les obstacles déclarés. Faux-rond, porte-outil, pince, flexion, poussière, matière, tolérances mécaniques et courses réelles ne sont pas modélisés.
- Les profils d’outils et avances sont des exemples numériques, pas des recommandations d’achat ou de coupe.
- Windows, Edge, Safari, Firefox et une CNC 3018 réelle ne sont pas qualifiés. La campagne courante est logicielle sur macOS/Chrome.
- La licence du code original ALE doit encore être choisie avant redistribution publique. TraceMill est MIT ; `clipper2-ts` est BSL-1.0 ; `delaunator` est ISC. Les textes et inventaires sont conservés dans `public/licenses`, `THIRD_PARTY_LICENSES.md` et `reports/runtime-licenses.json`. P2 n’ajoute aucune dépendance ni obligation de redistribution.

## 7. Reproduction

```sh
cd "/Volumes/BigDocs/Developper/codex/ALE PCB Studio"
npm ci
npm run check
npm test
npm run build
npm run test:e2e
ALP_DEV_SERVER=1 npm run test:e2e
npm run report:p2
npm run dev
```

Ouvrir ensuite [http://127.0.0.1:5173/](http://127.0.0.1:5173/) et choisir **Charger le coupon de fabrication P2**. Aucun déploiement public n’a été réalisé.

## 8. Décision

Le périmètre logiciel P2 demandé est implémenté et qualifié sur le coupon de référence. Les avertissements matériels restent bloquants et explicites. **P3 n’est pas démarrée : attendre la validation du responsable du projet.**
