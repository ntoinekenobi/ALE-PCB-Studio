# Limitations connues — P2

25 novembre 2026. P1 est validée et figée ; P2 est livrée pour revue. Aucun résultat logiciel n’autorise l’utilisation du G-Code sur une machine réelle.

## Import et repères

- Le corpus est analytique et synthétique. Les variantes complètes Gerber/XNC, toutes les sorties KiCad, les suites amont et les comparaisons pcb2gcode/FlatCAM ne sont pas exhaustivement qualifiées.
- Import Gerber, Excellon, manifeste Gerber Job `.gbrjob` et Edge.Cuts **exporté en Gerber**. Pas de lecture native `.kicad_pcb`, DXF, ZIP ou projet KiCad.
- Toutes les couches conservent leurs coordonnées d’origine en mm. Aucun miroir, recentrage ou rotation par couche. Des fichiers issus de repères CAO incompatibles ne sont pas automatiquement recalés ; l’interface garantit la conservation des coordonnées, pas leur cohérence physique initiale.
- Cuivre inférieur affiché dans le repère commun depuis le dessus. P2 peut calculer cette face avec un miroir X explicite et contrôlé, mais ne qualifie ni retournement physique, ni pions d’alignement, ni fabrication double face.
- Les métadonnées/noms contradictoires ou inconnus exigent une attribution de rôle. Tous les avertissements d’import amont sont bloquants, mais cela ne garantit pas que toute erreur silencieuse du parseur sera détectée.
- Unités explicites requises. Les coordonnées Excellon décimales sont lues littéralement ; les coordonnées entières à zéros supprimés exigent un format explicite. Step-and-repeat et rainures Excellon sont refusés. Les constructions implicites ou avancées non éprouvées ne sont pas réputées conformes.
- Le `.gbrjob` est un manifeste de métadonnées, pas une géométrie. Il classe les fichiers présents dans le même import par correspondance de leur nom de base avec `FilesAttributes[].Path`. Un renommage ultérieur, une entrée absente ou des fonctions contradictoires exige une attribution manuelle.
- PTH/NPTH provient des métadonnées et, si nécessaire, des conventions du parseur ; une métallisation non explicitée produit un avertissement. Aucun contrôle physique de métallisation.
- Edge.Cuts est affiché et interprété par ses lignes centrales. La découpe exige des boucles fermées, applique la compensation au rayon et distingue le plus grand contour extérieur des évidements. Auto-intersections, arcs/contours exotiques et placement manuel des attaches ne sont pas exhaustivement qualifiés.
- Un import portant le même nom qu’un fichier existant le remplace et invalide le CAM. Les noms dupliqués dans une sélection ou un projet portable sont refusés.

## Domaine numérique et CAM

- Grille géométrique de 0,0001 mm, arcs polygonisés à 0,005 mm. Une largeur 0,00004 mm peut disparaître. Erreur de bornes maximale constatée : environ 0,0049 mm. Aucune promesse de précision matérielle correspondante.
- Domaine logiciel : coordonnées ±1000 mm, étendue cuivre 200 mm, fichier 1 Mo, 24 fichiers par projet, programme ≤ 100 000 mouvements, worker limité à 30 s. Ce sont des bornes d’acceptation, pas la preuve que chaque cas aux limites est rapide ou géométriquement correct.
- Isolation de la face sélectionnée avec pointe V uniquement, 1–4 passes latérales et recouvrement 50 %. Le mode intelligent/centreline reste désactivé.
- La largeur souhaitée augmente le nombre de passes quand nécessaire. La largeur publiée est nominale sur un contour dégagé ; elle n’est pas garantie partout dans les espaces serrés. Plus de quatre passes nécessaires : refus explicite.
- Forets et fraises cylindriques produisent perçage par diamètre, dégagement concentrique et découpe compensée. Les rainures Excellon, poches adaptatives, rampes/hélices, cycles de débourrage et changements d’outil automatiques ne sont pas pris en charge.
- Plusieurs opérations peuvent être exportées en lot, mais restent des fichiers indépendants. L’ordre est celui du projet ; il n’existe pas d’optimisation globale entre outils ni d’exécution automatique du lot.
- Les avances XY 1–1000 mm/min, plongées 1–100 mm/min, broche 1–12000 tr/min et Z sûr 0,5–10 mm sont uniquement des domaines numériques. Aucun réglage n’est recommandé pour notre machine par le fait qu’il soit accepté.
- Marge géométrique supplémentaire de 0,015 mm, non qualifiée physiquement. Le contrôle indépendant vérifie le rayon complet contre le cuivre polygonisé et ne prend pas en compte faux-rond, flexion, variations du matériau, fixation ou usure.
- Le balayage et la différence cuivre initial/conservé utilisent Clipper2 et le diamètre nominal. Ils complètent le contrôle indépendant ; ils ne constituent pas un second parseur Gerber indépendant, un contrôle de netlist ou une simulation de tous les résidus d’une plaque pleine.
- Un espace de 0,04 mm est détecté comme inaccessible et l’export est bloqué. L’absence de problème signalé ne prouve pas l’isolement électrique complet de tout PCB.

## G-Code, simulation et matériel

- Analyseur ALE indépendant de TraceMill/Clipper2, mais sous-ensemble GRBL restreint ; ni émulateur complet du firmware ni simulateur tiers certifié.
- Rapides distincts visuellement, position XYZ et vitesse de lecture ; temps estimé par longueur/avance avec rapides hypothétiques de 600 mm/min. Pas d’accélérations, réception USB, planner, latence ou premier déplacement depuis une position physique connue.
- Aucun réglage d’origine machine. Les exports conservent le repère source plus le placement explicite ; Z0 reste une convention théorique au-dessus du cuivre. Le brut et les rectangles de fixation sont numériques et intègrent le rayon de l’outil, mais ni pince/porte-outil 3D, ni courses réelles ne sont connus.
- Le laboratoire historique ALP-0B reste accessible séparément et conserve son placement de test à +5 mm, indiqué dans cette interface. Ne pas confondre ses coordonnées avec les exports P1.
- Aucune connexion série, commande GRBL, EEPROM, broche réelle, palpage, mise à jour firmware ou déploiement public. Firmware et matériel toujours non identifiés/qualifiés.
- Compensation Z réservée aux tests synthétiques historiques ; aucune carte réelle ni commande de palpage dans P2. Grille incomplète et extrapolation refusées par l’adaptateur. Pas de preuve d’erreur de segmentation universelle sur une surface arbitraire.

## Persistance et interface

- IndexedDB dépend de l’origine et du profil de navigateur. Pas de sauvegarde cloud ; les données peuvent être supprimées par l’utilisateur/navigateur. Utiliser les exports `.ale-pcb.json` pour les sauvegardes externes et transferts.
- Sauvegarde explicite du projet, pas d’autosauvegarde périodique, historique d’annulation ou fusion de versions. En cas d’édition concurrente dans plusieurs onglets, dernière sauvegarde gagnante.
- Le dialogue bibliothèque persiste immédiatement ses modifications. Les paramètres d’outil modifiés dans le panneau droit sont persistés lors de l’enregistrement du projet. Ouvrir un projet restaure son propre instantané d’outils.
- Le format ALE v1 refuse les versions futures. Géométries et G-Code sont recalculés après ouverture ; aucun mécanisme de migration depuis une version historique inexistante.
- Les booléens d’affichage, largeurs de panneaux et vitesse de simulation sont sauvegardés ; la position temporaire de la caméra, le segment de mesure et la progression de lecture ne le sont pas.
- Catalogue français typé pour les libellés principaux. Anglais non livré ; des textes détaillés et messages techniques amont restent à extraire/traduire. Les diagnostics moteur d’origine peuvent être anglais, avec un contexte français dans l’interface.
- Vérification macOS ARM64/Chrome seulement. Windows, Edge, Safari, Firefox et écrans tactiles réels non exécutés. La vue étroite testée dans Chrome bureau n’est pas une qualification mobile.
- npm et l’installation éventuelle de Chromium nécessitent Internet initialement. Ensuite le serveur local et les assets suffisent. Pas de PWA ni de lancement `file://` ; le serveur local doit rester accessible.
- Résistance exhaustive aux fichiers hostiles, mémoire de pic et très grands circuits non qualifiées. Le worker est annulable mais n’est pas une isolation de sécurité système.
- Le code original ALE reste sans licence de redistribution choisie ; licences tierces et notices conservées. P2 n’ajoute aucune dépendance. Aucun push ou déploiement public effectué.

## Porte de validation

Valider P2 et son périmètre de fabrication simple face simulée avant de définir P3. Une qualification matérielle distincte reste obligatoire avant tout usage de production. **Attendre l’accord utilisateur ; ne pas commencer P3 ni le pilotage matériel.**
