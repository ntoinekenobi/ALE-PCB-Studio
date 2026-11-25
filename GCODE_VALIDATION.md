# Qualification du G-Code — P3

25 novembre 2026. L’analyseur P3 est indépendant du générateur CAM : `src/gcode/analyzer.ts` n’importe ni TraceMill, ni Clipper2, ni le postprocesseur. Il analyse le texte exact généré ou importé. Une commande inconnue n’est jamais ignorée silencieusement.

## Sous-ensemble GRBL 1.1 ALE

| Groupe | Pris en charge | Politique |
| --- | --- | --- |
| Mouvement | G0, G1, G2, G3 | Modal ; arcs uniquement dans G17, centre I/J ou rayon R |
| Plan | G17 | G18/G19 refusés |
| Unités | G20, G21 | Conversion interne en millimètres ; le profil généré ALE reste strictement G21 |
| Distance | G90, G91 | Absolue ou incrémentale ; le profil généré ALE reste strictement G90 |
| Avance | G94, F | Unités/minute uniquement |
| Repères | G54 à G59 | État suivi ; faute de valeurs d’offset importées, décalage nul explicitement signalé |
| Temporisation | G4 P… | P interprété en secondes, borné à 600 s |
| Broche | M3, M4, M5, S | Sens et consigne suivis ; mouvement d’avance broche arrêtée bloquant |
| Fin | M2, M30 | Fin avec broche active ou outil non retiré : erreur |
| Commentaires | `(…)` et `;` | Conservés dans le fichier source, retirés uniquement de l’interprétation |
| Numéros de ligne | N… | Acceptés avec avertissement ; sans effet sur la simulation |

Les cycles fixes, G10, G28/G30, G38.x, G53, changements d’outil, macros, variables, sous-programmes et commandes `$` ne font pas partie du sous-ensemble analysable P3. Ils produisent une erreur explicite. Cette restriction est distincte des commandes que GRBL pourrait accepter : ALE ne déclare compatible que ce qu’il interprète et contrôle.

## États modaux et géométrie

L’état de chaque ligne enregistre unités, mode absolu/relatif, mouvement courant, G17, G54–G59, avance, broche, consigne S, position XYZ et indices des segments produits. Les arcs G2/G3 sont contrôlés par égalité des rayons début/fin puis segmentés avec une flèche cible de 0,02 mm. La limite de 10 000 segments par arc évite une expansion incontrôlée.

Le profil d’analyse externe suppose G21, G90, G17 et G94 tant qu’ils ne sont pas déclarés, mais émet un avertissement pour chaque hypothèse. Le vérificateur des programmes générés ALE reste plus strict : ces quatre modes doivent être explicites, G20 et G91 sont refusés. Ainsi, l’élargissement de l’import externe ne réduit pas les garde-fous du CAM validé.

## Diagnostics

Erreurs bloquantes : syntaxe ou mot inconnu, commande hors sous-ensemble, arc impossible, avance absente, déplacement d’avance broche arrêtée, rapide sous Z0, rapide XY sous la hauteur sûre, dépassement machine/brut, collision avec une fixation, plongée trop rapide, consigne de broche excessive, fin dangereuse ou programme vide.

Avertissements : modes externes supposés, G54–G59 simulé avec offset nul, numéro de ligne ignoré, avance XY supérieure au profil indicatif, absence de M2/M30 sur un fichier externe. Les erreurs rendent `exportAllowed=false`; les avertissements restent visibles et doivent être examinés.

Les limites machine et les rectangles interdits sont contrôlés sur les segments finaux, arcs segmentés compris. En coupe, les limites XY et les fixations sont dilatées du rayon nominal de l’outil. Les contrôles ne modélisent pas la pince, le porte-outil, le faux-rond ou la déformation mécanique.

## Import externe et simulation

L’espace Machine accepte `.nc`, `.gcode`, `.tap` et `.ngc`, 5 Mo maximum par fichier. Le texte est lu et affiché sans réécriture. Le curseur de lignes utilise les états produits par le parseur ; la position XYZ et l’état de broche viennent donc des instructions du fichier, pas du modèle CAM.

La vue 2D affiche rapides, usinage, profondeur par couleur et matière théoriquement retirée par un trait du diamètre nominal. La simulation enchaîne plusieurs programmes, mais ne fusionne pas leurs repères ou références Z. Une vue 3D n’est pas livrée en P3 : sans modèle volumique qualifié du brut, des outils et des attaches, elle donnerait une précision trompeuse.

Le temps théorique additionne longueur/avance, rapides bornés par le profil et G4. L’accélération enregistrée dans le profil, la latence USB, le planner GRBL, les arrêts aux angles et le premier positionnement physique ne sont pas simulés. Voir [reports/P3_GCODE_RESULTS.md](reports/P3_GCODE_RESULTS.md).

## Reproduction

```sh
npm run check
npm test -- --run
npm run build
npm run test:e2e
ALP_DEV_SERVER=1 npm run test:e2e
npm run report:p3
```

La réussite de ces commandes est une qualification logicielle. Elle n’autorise pas l’envoi d’un programme à une machine.
