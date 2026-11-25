# Résultats géométriques ALP-0B

Exécution : 2026-11-25T08:07:29.706Z. Node v24.14.0, darwin arm64, Apple M6.

**Simulation uniquement ; aucune validation matérielle.** Généré par `npm run report`.

| Circuit | Erreur max des bornes (mm) | Aire (mm²) | Trous | Segments | Collisions | Distance libre min (mm) | Temps (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Composants traversants | 0.0000 | 20.5133 | 4 | 131 | 0 | 0.0132 | 9.3621 |
| Pistes fines | 0.0000 | 8.0000 | 0 | 39 | 0 | 0.0100 | 0.8341 |
| Plan de masse | 0.0000 | 412.0000 | 0 | 47 | 0 | 0.0100 | 1.0515 |
| Trous PTH / NPTH | 0.0049 | 13.0874 | 4 | 133 | 0 | 0.0138 | 4.4466 |
| Géométries complexes | 0.0000 | 79.1180 | 0 | 282 | 0 | 0.0100 | 7.1518 |

## Charge reproductible

300 pastilles et 15 pistes de liaison, 7785 sommets normalisés, 13349 segments. Cinq répétitions après préchauffage. Médiane chaîne complète : **1319.8295 ms** ; union + offset seuls : **5.9283 ms**. Les contrôles indépendants sont inclus dans la chaîne complète. Mémoire JS instantanée : 100460096 octets, pas une mesure de pic. Ce corpus est synthétique ; ce n’est pas une promesse pour tous les PCB.

## Hauteur synthétique

Surface analytique z=0,001x+0,002y+0,00001xy, grille 3×3. 248 segments contrôlés. Erreur maximale endpoint : 4.9852e-5 mm ; milieu : 4.6774e-5 mm. Le nombre de segments passe de 131 à 255. Aucun palpage ou import de carte réelle.

## Précision et limites

Échelle de l’adaptateur : 10 000 unités/mm. Une bande de 0,00004 mm disparaît lors de la quantification ; une bande de 0,0001 mm est conservée dans le test analytique. Les tests de translation couvrent ±1000 mm, pas toute la plage de Clipper. Les arcs sont polygonisés à 0,005 mm. Le contrôle des collisions porte sur le cuivre polygonisé et le rayon entier de l’outil après arrondi du G-Code, avec tolérance 0,00015 mm et marge numérique de 0,015 mm. Il ne prouve ni conformité Gerber universelle ni connectivité électrique.

Données brutes, échantillons temporels et versions : [qualification-results.json](qualification-results.json). G-Code émis : répertoire [gcode](gcode/), marqué non validé pour le matériel.
