# Limitations connues — ALP-0B

24 novembre 2026. Les contrôles logiciels réussis ne constituent aucune autorisation d’utilisation du G-Code sur machine.

## Import et géométrie

- Qualification sur des fixtures analytiques ALE, pas sur un corpus complet Ucamco, KiCad, Altium ou Eagle. Ni suite amont complète ni comparaison pcb2gcode/FlatCAM exécutée.
- Un Gerber cuivre simple face par calcul. Pas de sélection multicouche, de miroir de face inférieure, de fichier KiCad natif, d’Edge.Cuts exploitable pour découpe ou de double face.
- Déclarations d’unités et formats explicites obligatoires. Avertissements d’import bloquants. Cela évite certains résultats ambigus mais ne détecte pas nécessairement toutes les interprétations silencieuses incorrectes du parseur.
- Step-and-repeat et rainures Excellon refusés. Les modes implicites, constructions complexes non testées, rotations/échelles/attributs spéciaux ne sont pas réputés conformes sur la seule base d’un import sans erreur.
- PTH/NPTH est une information documentaire ; le corpus utilise des commentaires explicites. En absence d’attributs, l’amont peut déduire le statut du nom du fichier ou appliquer une valeur par défaut. Cette information n’est pas une preuve de métallisation.
- Polygones sur une grille de 0,0001 mm ; une largeur 0,00004 mm peut disparaître. Arcs approximés à 0,005 mm. Erreur mesurée des bornes circulaires : environ 0,0049 mm. Aucun engagement de précision submicronique.
- L’adaptateur borne coordonnées et taille ; il ne qualifie pas toute la plage numérique de Clipper2. Les auto-intersections et topologies dégénérées ne sont pas exhaustivement testées.

## CAM et vérification

- Isolation V uniquement, une à quatre passes latérales ; trois passes effectivement éprouvées. Pas de fraise cylindrique, fraisage de poche, parcours de perçage, découpe, attaches ou changement d’outil.
- Mode smart/centreline désactivé. Delaunator reste une dépendance transitive du code importé mais ses stratégies de dégagement ne sont pas qualifiées.
- Détection de zones inaccessibles vérifiée sur un espace de 0,04 mm. Absence de diagnostic ne prouve pas une séparation électrique complète. Pas de netlist, contrôle de continuité ou mesure de cuivre résiduel.
- Le contrôle indépendant vérifie les segments et le rayon contre le cuivre normalisé par le même parseur. Il ne compare pas deux interprétations Gerber indépendantes. Il n’inclut ni défaut de pointe, faux-rond, flexion, variations du cuivre, ni obstacles de bridage.
- Marge numérique 0,015 mm ajoutée au calcul d’isolation ; ce n’est pas un réglage atelier validé. La distance minimale publiée est calculée dans les voisinages géométriques inspectés.
- Le cuivre est déplacé en (5,5) mm ; les coordonnées de sortie ne sont pas des origines de travail réelles. Le brut est une enveloppe synthétique dérivée du cuivre, pas un contour physique importé. Des perçages hors de ce brut peuvent être affichés mais ne sont pas usinés.

## G-Code et simulation

- Analyseur ALE indépendant des bibliothèques testées, sous-ensemble limité G0/G1/G4/G17/G21/G90/G94 et M3/M5/M2/M30. Ce n’est ni un émulateur complet du parseur GRBL ni un simulateur tiers certifié.
- Le premier positionnement XY n’est pas mesuré depuis une origine physique inconnue. Aucun test de collision avec bridage ou enveloppe machine réelle.
- Lecture graphique de durée normalisée, sans accélérations, jerk, débit USB, planner, latence ou temps d’usinage réaliste.
- Paramètres numériques constants de broche/avances/retraits ; firmware non identifié, lignes et états réels non éprouvés. Export lisible ne signifie pas programme usinable.

## Hauteur et matériel

- Compensation uniquement dans les tests, sur carte régulière complète et surface analytique synthétique. Aucun palpage ni import de mesures réelles.
- Comportements amont inacceptables pour exécution future sans contrôles : complétion de mesures manquantes et coordonnées ramenées au bord hors grille. Les wrappers ALE les refusent.
- Segmentation à longueur maximale, sans preuve d’erreur adaptative par cellule sur une surface arbitraire. La précision de l’exemple bilinéaire n’est pas une borne universelle.
- Aucun transport Web Serial, protocole GRBL, EEPROM, mouvement, broche réelle ou capteur n’a été utilisé. Pas de validation électrique, mécanique ou de sécurité machine.

## Environnement et produit

- Qualification exécutée sous macOS ARM64 avec Node 24.14 et Chrome. Windows, Edge, Firefox et Safari restent non testés. Une vue 390 px testée dans Chrome bureau n’est pas une validation mobile.
- Aucun abonnement ou service distant requis à l’exécution. npm et l’installation éventuelle de Chromium demandent le réseau au premier équipement. Le serveur local doit rester lancé ; aucune PWA ni ouverture `file://`.
- Pas de stockage IndexedDB, restauration de projet, historique d’annulation, migration, gestion de profils, zoom/pan complet ou interface atelier finale.
- Charge mesurée sur 300 pastilles, pas sur toutes les cartes industrielles. Le contrôle géométrique peut devenir coûteux ; budget worker de 30 s. Mémoire de pic et résistance aux fichiers hostiles non qualifiées.
- Code original ALE sans licence de redistribution choisie ; notices tierces fournies. Aucun déploiement, publication, commit ou push réalisé dans cette livraison.

## Conditions de poursuite

Conserver le moteur retenu, élargir le corpus d’import et le contrôle de couverture d’isolation avant un usage de production. Qualifier chaque nouvelle opération CAM séparément. Introduire le transport simulé avant tout transport réel, puis obtenir un accord spécifique pour les essais matériels. **Attendre la validation utilisateur avant de commencer P1.**
