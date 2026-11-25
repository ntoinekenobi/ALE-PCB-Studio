# Rapport de validation P1 — ALE PCB Studio

24 novembre 2026. P1 a été explicitement autorisée après validation ALP-0B. Livraison locale sur branche `codex/p1-workshop`, sans déploiement public ni pilotage matériel.

## 1. Référence préservée avant modification

- Commit de référence : **`4fffe2c23fa1e1591fdacd30803ae2ea330c6496`**.
- Tag annoté : **`alp-0b-validated`**, créé avant les modifications P1.
- Les 26 fichiers TraceMill incorporés sont inchangés, vérifiés par SHA-256. Aucun moteur CAM n’a été réécrit.
- Les versions directes de production/développement et le **lockfile complet sont identiques au jalon**. Les seuls changements de `package.json` ajoutent le rapport P1 à l’outillage. Aucun nouveau paquet d’exécution.
- Les 39 tests ALP-0B sont conservés sans modification. Les six scénarios navigateur conservent leurs actions et assertions ; leur URL devient `/?mode=qualification`, qui charge l’interface historique isolée.
- Cinq tests supplémentaires comparent exactement les G-Code historiques aux empreintes extraites du tag. Ils empêchent une régénération de références qui masquerait une régression.

La référence Git permet de retrouver les documents, rapports et captures ALP-0B initiaux même lorsque les rapports d’exécution courants sont renouvelés.

## 2. Fonctionnalités livrées

| Exigence P1 | Réalisation et portée |
| --- | --- |
| Interface atelier | Thème sombre, français, barre de commandes, arborescence des couches et opérations, panneau de paramètres, journal et métriques |
| Traduction ultérieure | Catalogue français typé `src/i18n/fr.ts` pour les libellés principaux ; pas de version anglaise livrée. Certains diagnostics techniques et textes détaillés restent à extraire/traduire |
| Panneaux redimensionnables | Poignées souris avec capture du pointeur, séparateurs accessibles au clavier, largeurs sauvegardées dans le projet |
| Vue centrale | Canvas cuivre/perçages/parcours, repères et règles SVG, zoom ancré à la souris, déplacement, ajustement, grille métrique, curseur XY, dimensions et origine source, mesure à deux points |
| Import multicouche | Sélection multiple ou glisser-déposer, Gerber/Excellon, Edge.Cuts Gerber et manifeste `.gbrjob` ; Excellon décimal KiCad ; reconnaissance noms/extensions, métadonnées X2 et `FileFunction` du manifeste ; attribution manuelle si inconnue ou contradictoire |
| Visibilité | Indépendante par couche, conservée dans les projets ; ne modifie pas les coordonnées ni ne rend un résultat CAM périmé |
| Bibliothèque | V 15°/20°/30°/60°/90°, fraise Ø1, foret Ø0,8 ; création/modification/duplication/suppression, validations et persistance ; outils utilisés protégés contre la suppression |
| Paramètres CAM | Opération/couche/outil, géométrie V, profondeur, passes, largeur demandée, avance XY/Z, broche et Z sûr réellement transmis au postprocesseur |
| Isolation | Moteur qualifié réutilisé, 1–4 passes ; couverture nominale `D × (1 + 0,5 × (passes − 1))`, refus au-delà de quatre passes |
| Contrôles | Rayon outil complet contre cuivre, espaces inaccessibles, marqueurs rouges, diagnostics détaillés et blocage des erreurs critiques |
| Comparaison cuivre | Différence polygonale cuivre protégé / balayage théorique, affichage initial ou conservé, aire théoriquement retirée ; refus au-delà de 0,0001 mm² |
| Simulation | Programme émis relu par l’analyseur indépendant ; lecture/pause, retour, curseur, vitesse ×0,25 à ×8, position XYZ, rapides différenciés |
| Résultats | Longueur 3D, mouvements, contrôle cuivre, passes/largeur et temps théorique selon les avances |
| Export | Rapport préalable, avertissements, programme GRBL de l’opération sélectionnée, mention matérielle non validée et nom de fichier explicite |
| Projets | IndexedDB, sources/outils/opérations/préférences, bibliothèque locale, liste ouverture/suppression, format portable ALE version 1 |

La visualisation de cuivre inférieur n’autorise pas son usinage. Forets/fraises sont catalogués mais leur génération CAM, la découpe et le double face ne font pas partie de la qualification conservée. Les limites restent visibles dans l’interface et dans [LIMITATIONS.md](LIMITATIONS.md).

## 3. Repères et adaptation sans réécriture CAM

Le modèle `Layer` conserve le texte d’origine. Le worker d’import produit des géométries en millimètres dans les coordonnées communes des fichiers. Il n’applique ni recentrage, rotation ou symétrie à une couche. Les unités inch sont converties conformément aux déclarations ; un fichier ambigu ne devient pas exploitable sans attribution ou correction.

Le moteur d’isolation historique continue de calculer dans son brut numérique de qualification. L’option P1 **inverse exactement ce placement commun avant le post-traitement**, puis contrôle le texte G-Code obtenu dans le repère source. Il s’agit d’une adaptation de coordonnées à la frontière du moteur, sans modification de la géométrie des couches. Les tests comparent chaque point du parcours P1 au parcours historique avec la translation inverse analytique, ainsi que les coordonnées négatives.

Le profil historique demeure le comportement par défaut, afin de conserver ses sorties bit à bit. Les paramètres P1 sont optionnels dans l’adaptateur ; ils sont validés avant tout calcul et ne sont pas silencieusement limités aux maxima du profil. Le diamètre effectif doit rester compatible avec le corps déclaré de la pointe et le domaine du moteur.

La dimension du contour est mesurée sur les lignes centrales Edge.Cuts plutôt que sur l’épaisseur graphique de son trait. Les contours ouverts sont signalés et restent des éléments d’affichage. Aucun parcours de découpe ni contrôle d’enveloppe physique n’en découle.

La conservation du repère est garantie par ce traitement ; l’alignement physique de fichiers issus de repères de CAO différents ne peut pas être inféré. Aucun recalage automatique ne tente de le corriger silencieusement.

## 4. Persistance et invalidation

La base IndexedDB `ale-pcb-studio`, version 1, contient `projects` et `preferences`. Une sauvegarde écrit le projet et sa bibliothèque dans une **transaction unique**. Le test d’échec injecte un `QuotaExceededError` à la deuxième écriture : aucune sauvegarde partielle n’apparaît et l’indicateur reste non enregistré. Une nouvelle sauvegarde normale fonctionne ensuite.

Le format portable contient `format: ALE-PCB`, `version: 1`, identité, sources, outils, opérations, sélection et préférences. Les données sont validées à l’entrée/sortie : limites de taille, types, valeurs finies, bornes, identifiants/noms uniques et intégrité des références. Une version future est refusée sans remplacer le projet actuel. Aucun G-Code ou résultat dérivé n’est sauvegardé.

L’import de projet reconstruit les géométries dans le worker et exige un recalcul. Le contenu des sources, les opérations et outils forment l’empreinte du résultat courant. Leur modification, remplacement ou suppression invalide immédiatement le résultat, arrête la lecture et ferme le worker précédent. Les paramètres de visibilité et de présentation n’invalident pas un calcul géométriquement identique. Les messages de calcul périmés sont ignorés.

Les sauvegardes restent locales à l’origine du navigateur. Pas de synchronisation, verrouillage inter-onglets ou fusion de modifications : dernière sauvegarde explicite gagnante. Les projets portables servent au transfert et à la sauvegarde externe. Les valeurs d’outil modifiées dans le panneau droit sont persistées lors de l’enregistrement du projet ; le dialogue bibliothèque les enregistre directement.

## 5. Tests exécutés et preuves

Environnement : macOS ARM64, Node 24.14.0, Chromium Playwright 159.0.8154.6, Playwright 1.65.1, dépendances épinglées au jalon ALP-0B. Windows et les autres navigateurs ne sont pas qualifiés par cette exécution.

| Vérification | Résultat |
| --- | --- |
| TypeScript strict et frontières | Réussis ; aucun accès série/Electron ajouté ; 26 empreintes amont inchangées |
| Vitest ALP-0B | **39/39** conservés |
| Vitest P1 | **21/21**, dont 5 références G-Code immuables, alignement, import, unités/repères, paramètres, largeur, outils, format de projet et simulation |
| Playwright ALP-0B | **6/6**, laboratoire historique |
| Playwright P1 | **11/11**, atelier, drop, paramètres, simulation/export, IndexedDB, outils, fichier ALE, erreurs géométriques, vue/mesure/redimensionnement, remplacement et blocage d’outils, absence de réseau distant/vue étroite, erreur transactionnelle |
| Build statique | Réussi ; worker CAM séparé et notices embarquées |
| Mesures P1 | Cinq circuits, zéro collision détectée, aucune aire de cuivre protégé retirée au seuil du rapport |
| Dépendances et lockfile | Égalité vérifiée avec le tag ALP-0B |

Le lancement à froid du serveur de développement a également été vérifié. Les dépendances du worker sont préoptimisées dès le démarrage ; le cache du serveur de test est séparé de celui de l’aperçu utilisateur, afin d’éviter un rechargement pendant le premier calcul.

Les 12 scénarios P1 regroupent plusieurs assertions et parcours, d’où plusieurs contrôles dans une même ligne du tableau. Les rapports machine font foi : [unit-results.json](reports/unit-results.json), [browser-results.json](reports/browser-results.json), [browser-dev-results.json](reports/browser-dev-results.json) et [résultats P1](reports/p1/results.json). La suite complète compte 18 scénarios distincts. Le rapport du serveur de développement est une exécution séparée du même corpus, pas un doublement du nombre de fonctionnalités.

Commandes reproductibles :

```sh
ALP_BROWSER_CHANNEL=chrome npm run qualify
ALP_BROWSER_CHANNEL=chrome ALP_DEV_SERVER=1 npm run test:e2e
```

`npm run qualify` vérifie types/frontières, exécute les 64 tests, construit, reproduit le rapport ALP-0B, exécute les 18 scénarios et génère le rapport P1. Pour Chromium géré par Playwright : `npx playwright install chromium`, puis omettre `ALP_BROWSER_CHANNEL`.

## 6. Résultats géométriques et captures

Les [mesures P1](reports/P1_GEOMETRY_RESULTS.md) comparent directement les bornes source aux dimensions analytiques. L’erreur maximale des cinq circuits reste **0,0049 mm**, liée à la polygonisation des cercles ; aucune nouvelle perte de dimension n’a été constatée. Les coordonnées de perçage restent identiques. Cette précision est celle du modèle, pas celle d’une CNC.

Le test multi-couche conserve les deux cuivres à [4,4]–[16,16] mm, le contour à [2,2]–[18,18] mm et les perçages en (5,5), (15,5), (5,15), (15,15). Le circuit affiche donc un contour réel théorique de **16 × 16 mm**. Les fichiers de démonstration sont synthétiques, nommés et structurés comme des exports KiCad ; ce ne sont pas une qualification exhaustive de toutes les variantes KiCad.

Une régression dédiée reproduit le lot KiCad `Cuivre_CNC.gbr`, `Contour_CNC.gbr`, `Percages_CNC.drl` en coordonnées décimales sans `FILE_FORMAT`, et `CAM_MIROIR-job.gbrjob`. Les quatre imports réussissent, le manifeste attribue les rôles aux noms personnalisés, le calcul d’isolation aboutit et le contrôle indépendant relève zéro collision cuivre sur ce cas synthétique.

Captures réalisées par Playwright, puis inspectées visuellement :

- [Atelier P1 avec quatre couches et parcours](reports/P1-desktop.png).
- [Bibliothèque locale et modification d’une pointe](reports/P1-tools.png).
- [Espacement inaccessible et export bloqué](reports/P1-geometry-warning.png).

## 7. Limites et décision

La durée affichée est la somme longueur/avance sur les segments relus. Les rapides utilisent une hypothèse de 600 mm/min. Ni accélération, planner, position physique initiale ni mouvement de machine ne sont simulés. Le contrôle du cuivre porte sur le dessin polygonisé ; il ne remplace pas un contrôle électrique ou une mesure de largeur de gravure.

La comparaison théorique retire le balayage nominal de l’outil du cuivre protégé. Elle ne simule pas tous les résidus de cuivre d’une plaque initialement pleine et ne garantit pas l’isolement électrique complet. Le corpus externe de conformité, les performances extrêmes et Windows restent à compléter.

Le résultat permet de **retenir P1 comme interface de préparation et simulation locale** dans ce périmètre. Aucun port série, EEPROM, palpage réel, correction Z réelle, mise à jour firmware ou déploiement public n’a été réalisé. Le laboratoire de hauteur reste synthétique, avec refus hors grille.

**Soumettre P1 à validation. Aucune phase de pilotage matériel ne commence sans accord explicite.**
