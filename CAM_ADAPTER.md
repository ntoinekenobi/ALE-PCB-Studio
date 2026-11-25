# Adaptateur CAM ALP-0B

24 novembre 2026. Interface d’adaptation documentée pour garder la bibliothèque remplaçable sans importer ses types dans l’interface React.

## Frontières

```mermaid
flowchart LR
  UI[React / Canvas / SVG] --> DTO[Contrats ALE]
  DTO --> W[Worker CAM annulable]
  W --> A[Adaptateur TraceMill]
  A --> T[26 modules purs TraceMill]
  T --> C[clipper2-ts / delaunator]
  A --> V[Analyseur G-Code ALE]
  V --> D[Distance outil / cuivre indépendante]
  D --> UI
```

`src/cam/contracts.ts` définit les DTO sérialisables : `SourceFile`, `VBit`, `Board`, `CamRequest`, `CamResult`, `Analysis` et `Segment`. Coordonnées et longueurs en mm, angle total en degrés, profondeur positive dans la demande et Z négatif dans le programme.

| Entrée / sortie | Contrat |
| --- | --- |
| `SourceFile` | `{ name, text }`, contenu local uniquement |
| `VBit` | `{ angle, tipDiameter, depth, passes }` |
| `calculate({ gerber, drills, tool })` | Fonction synchrone pure côté CAM ; aucune entrée/sortie système |
| `CamRequest` | Demande précédente plus identifiant `id` de génération |
| `CamResult` | Cuivre normalisé, perçages, outil, diamètre, G-Code, segments relus, collisions, problèmes, warnings, temps et `exportAllowed` |
| Réponse worker | `{id, result}` ou `{id, error}` ; aucune instance de classe traversant le worker |

L’adaptateur expose aussi `parseCopper`, `parseDrill`, `makeVBit` pour les tests. Seul `src/cam/` peut importer les sources vendor dans le code applicatif. Le contrôle indépendant peut importer les types ALE, jamais le calcul vendor ou Clipper. Les tests de qualification peuvent appeler les API amont pour les caractériser.

## Pipeline et profil accepté

1. Vérifier taille, unités, format, expansion step-and-repeat, puis appeler les parseurs amont.
2. Refuser tous les avertissements d’import, les coordonnées non finies/hors domaine, les rainures Excellon et le cuivre vide.
3. Normaliser les polygones et déplacer le minimum XY du cuivre en (5,5) mm. Appliquer exactement la même translation aux perçages et problèmes CAM. Les bornes avant déplacement servent aux mesures de qualification.
4. Construire un contexte d’isolation simple face : `smart:false`, aucune zone inaccessible ignorée, une à quatre passes latérales et recouvrement 50 %. Ajouter 0,015 mm de marge numérique pour absorber polygonisation/arrondi dans le domaine testé.
5. Générer les parcours et le programme GRBL par outil, sans arcs, cycles, changement d’outil ni palpage.
6. Relire le texte final avec l’analyseur ALE, vérifier l’enveloppe du brut numérique puis le rayon complet contre le cuivre.
7. N’autoriser l’export que sans collision, avertissement ou problème CAM. Le G-Code reste consultable pour diagnostic ; son export est marqué non validé pour le matériel.

Limites du prototype : fichier ≤ 1 000 000 octets, 30 000 séparations de commandes, 100 000 sommets, cuivre ≤ 200 mm d’étendue, coordonnées dans ±1000 mm, programme ≤ 100 000 mouvements. L’interface accepte au plus huit fichiers, dont un seul Gerber cuivre. Angle 5–120°, extrémité 0,01–1 mm, profondeur 0,01–0,30 mm, passes entières 1–4 ; un diamètre effectif dépassant le corps de 3,175 mm est refusé. Ces bornes d’acceptation ne signifient pas que toutes leurs combinaisons ont été testées.

Le parseur Gerber est restreint aux déclarations explicites `%MOMM*%` / `%MOIN*%` et au format absolu `%FS...AX..Y..*%`. Excellon exige `METRIC` ou `INCH` et un format explicite. Certains fichiers valides mais implicites sont donc volontairement refusés. Le statut PTH/NPTH provient des métadonnées ou conventions reconnues par l’amont, pas d’une observation physique.

## Cycle de vie du worker

Un worker neuf est créé pour chaque calcul. Modifier l’outil, changer de source ou annuler invalide le résultat et termine le worker précédent. Chaque message porte un identifiant ; les messages d’une génération périmée sont ignorés. Un budget de 30 secondes interrompt le worker en cas de calcul excessif. Aucun ancien G-Code ne reste exportable après modification des paramètres.

Les limites post-parsing ne préviennent pas à elles seules toute consommation mémoire par un fichier malveillant ; la limite de taille, le refus préalable de step-and-repeat et le worker réduisent ce risque sans garantir une protection complète. Le worker est un mécanisme de calcul et d’annulation, pas une frontière de sécurité système.

## Extraction et maintenance amont

Le [manifeste UPSTREAM](src/vendor/tracemill/UPSTREAM.json) fixe dépôt, commit, points d’entrée, fermeture des imports, dépendances externes et SHA-256. Le script `scripts/vendor-tracemill.py` refuse toute révision différente du commit approuvé. Il ne lance aucun script amont et conserve la licence MIT.

Pour reproduire l’extraction, cloner le dépôt officiel dans un répertoire séparé, faire un checkout du commit fixé, puis :

```sh
python3 scripts/vendor-tracemill.py /chemin/vers/pcbtracemill
npm run check
```

Pour une mise à jour future : examiner le diff des fichiers concernés et de leurs dépendances, revoir licence et périmètre, modifier explicitement le commit épinglé, réextraire, contrôler les fichiers devenus inutiles et relancer toute la qualification. Ne jamais modifier silencieusement les fichiers vendor : préférer un correctif dans l’adaptateur ou une modification amont versionnée et documentée.

La compensation synthétique est isolée dans `src/cam/synthetic-height.ts`, importée uniquement par les tests et le script de mesures. Elle ne fait pas partie du chemin UI/worker d’export normal. La chaîne de provenance synthétique est un verrou fonctionnel de test, pas un mécanisme d’authentification d’une future carte réelle.

## Extension P1 — novembre 2026

L’adaptateur historique conserve son comportement par défaut et ses sorties exactes, vérifiées contre le tag `alp-0b-validated`. Les 26 fichiers amont n’ont pas changé. Deux options ALE sont ajoutées à la demande : `sourceCoordinates` et `machining` (avance XY/Z, consigne broche, hauteur sûre). Les paramètres sont validés avant construction du contexte ; les versions de dépendances restent identiques.

En mode P1, les géométries de couches sont conservées dans leur repère source. L’isolation est calculée dans le brut numérique historique puis la translation de placement est inversée sur les mouvements, avant post-traitement et contrôles indépendants. La boîte de contrôle se déplace du même vecteur. Le G-Code relu est ainsi contrôlé dans le même repère que le cuivre affiché ; aucune transformation individuelle des couches n’est appliquée.

`src/cam/workshop-adapter.ts` ajoute l’import de couches et le calcul d’une opération de projet. Les contours utilisent les traits centraux Gerber. Les couches inconnues sont bloquantes ; seuls le cuivre supérieur et les pointes V sont autorisés pour CAM. Le nombre de passes est déterminé à partir du minimum demandé et de la largeur nominale, avec refus au-delà de quatre.

La comparaison du cuivre utilise les fonctions existantes `strokePaths`, `union` et `difference` de la bibliothèque retenue, sans nouveau moteur de booléens. Une aire de cuivre protégé théoriquement retirée supérieure à 0,0001 mm² bloque aussi l’export. Cette comparaison n’est pas indépendante de Clipper ; le contrôle analytique des distances, lui, reste indépendant et obligatoire.

Le worker P1 est distinct du laboratoire historique. L’import et le calcul sont annulables et limités à 30 secondes ; les résultats périmés ne sont pas retenus. Les projets persistés ne contiennent jamais de résultats CAM. Voir [P1_VALIDATION_REPORT.md](P1_VALIDATION_REPORT.md) pour les preuves et restrictions.

## Extension P2 — fabrication simple face simulée

P2 conserve les 26 fichiers vendor et les versions P1 sans modification. `src/cam/workshop-adapter.ts` construit quatre familles d’opérations derrière les contrats ALE : isolation, dégagement, perçage et découpe. Les transformations sont appliquées sur des copies de la géométrie ; le contenu Gerber/Excellon source reste inchangé.

La transformation de face est explicite : miroir X, axe, déplacement X et déplacement Y. B.Cu n’est jamais automatiquement inversée d’après son nom. L’opération porte sa face et le projet porte le choix `none` ou `mirror-x`. Cuivre, perçages et contours utilisent le même repère et le même placement. Ce mécanisme qualifie le calcul d’une face indépendante, pas le retournement physique d’un PCB double face.

Le perçage filtre un diamètre Excellon, ordonne les points avec les fonctions pures retenues et produit des retraits/plongées G0/G1. Le profil de post-traitement désactive cycles fixes, arcs et changements d’outil automatiques. La découpe assemble les segments fermés Edge.Cuts, classe intérieur/extérieur, applique l’offset du rayon, génère les niveaux Z et relève localement le contour extérieur aux attaches. Le dégagement soustrait une marge autour du cuivre puis produit des offsets concentriques.

Chaque G-Code final est relu par `src/verification/gcode.ts`. La plaque brute et les fixations sont contrôlées sur les segments à Z négatif ; les limites et rectangles interdits intègrent le rayon nominal de l’outil. Toute alerte bloque l’export. `calculateManufacturingPackage` calcule de nouveau chaque opération et refuse le lot si un programme n’est pas exportable.

`src/project/zip.ts` écrit une archive ZIP stockée, UTF-8 et CRC32 sans dépendance nouvelle. Le lot contient des fichiers séparés, les outils et les consignes manuelles de changement d’outil/référencement Z. Voir [P2_VALIDATION_REPORT.md](P2_VALIDATION_REPORT.md) et [reports/P2_GEOMETRY_RESULTS.md](reports/P2_GEOMETRY_RESULTS.md).

## Extension P3 — séparation de la qualification G-Code

P3 ne modifie ni l’adaptateur CAM ni les 26 fichiers TraceMill. Le nouvel analyseur `src/gcode/analyzer.ts` est placé hors de `src/cam/` et n’importe ni TraceMill, ni Clipper2, ni le postprocesseur. `src/verification/gcode.ts` conserve l’API historique et délègue au profil strict du nouvel analyseur. L’import externe emploie un profil plus large mais ses hypothèses sont visibles ; il ne réduit pas les exigences appliquées aux exports ALE.

Les six programmes P2 sont passés comme texte à l’espace Machine. La simulation n’utilise donc pas un parcours CAM parallèle susceptible de diverger du fichier. Voir [GCODE_VALIDATION.md](GCODE_VALIDATION.md) et [P3_VALIDATION_REPORT.md](P3_VALIDATION_REPORT.md).
