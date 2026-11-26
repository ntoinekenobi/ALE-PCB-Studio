# Feuille de route et portes de validation

25 novembre 2026 — ALP-0 à P5 validées ; P6 livrée logiciellement pour le parcours à vide et la première gravure physique supervisée. Les phases sont des incréments vérifiables, pas un engagement de durée.

## 1. État réel du projet

| Élément | État après livraison P6 logicielle |
| --- | --- |
| ALP-0 et ALP-0B | Validés explicitement par l’utilisateur |
| Références Git | ALP-0B : `4fffe2c` ; P1 : `d29b096` ; P2 : `c43259d` ; P3 : `e48c8a6` ; P4 : `a4cd5c1` / `alp-p4-validated` |
| P1 | Validée : atelier français, import multicouche, vue métrique, outils, IndexedDB, projets portables |
| P2 | Faces contrôlées, isolation, perçage, dégagement, découpe, brut/fixations, ZIP multi-outil |
| P3 | Analyse G-Code indépendante, import externe, profils machine, simulation et contrôleur GRBL virtuel |
| P4 | Validée matériellement par l’utilisateur : USB, XYZ, origines, plaque 0,80 mm et cuivre direct |
| P5 | Validée par l’utilisateur : cartographie cuivre et G-Code compensé opérationnels |
| P6 | Streaming réel, isolation, perçage et découpe séparés dans un référentiel commun ; qualification physique à faire |
| Moteur et dépendances | 26 fichiers amont, versions et lockfile inchangés ; cinq exports ALP-0B bit à bit identiques |
| Tests | 134 tests logiciels ; 35 scénarios navigateur en production et 35 en développement |
| Matériel | P4 et P5 validées par l’utilisateur ; aucun port réel ouvert par Codex ; gravure P6 non encore testée physiquement |
| Déploiement | Aucun déploiement public ni push |
| Suite | Parcours à vide puis gravure d’isolation T01 sur le Gerber réel de l’utilisateur ; validation physique requise avant P7 |

## 2. Progression proposée

```mermaid
flowchart LR
  P0[P0 Étude] --> G0{Accord utilisateur}
  G0 --> Q[ALP-0B Validée]
  Q --> G0B{Accord P1 obtenu}
  G0B --> P1[P1 Interface validée]
  P1 --> P2[P2 Fabrication simple face simulée]
  P2 --> G2{P2 validée}
  G2 --> P3[P3 G-Code et GRBL virtuel]
  P3 --> G3{P3 validée}
  G3 --> P4[P4 USB, diagnostic et jogs]
  P4 --> G1{Qualification physique P4}
  G1 --> P5[P5 Palpage et Auto-Level]
  P5 --> P6[P6 Coupon cuivre supervisé]
  P6 --> P7[P7 Livraison autonome]
  P7 --> P8[P8 Double face]
```

### P0 — Étude et architecture : livrable présent

Étudier les sept projets demandés, identifier les dépendances, préciser les licences, concevoir les modules et les validations. Produire README, spécification, audit, architecture, feuille de route, sécurité et plan de tests.

**Sortie :** dossier cohérent avec réserves explicites, sans prétendre qualifier le matériel. **Porte G0 :** validation explicite de l’utilisateur avant toute création de l’application.

### ALP-0B — Qualification logicielle : réalisée

Mission explicitement autorisée après approbation de l’architecture, avant l’interface complète P1. Prototype local, extraction ciblée de 26 modules TraceMill, Clipper2 épinglé, cinq circuits synthétiques, benchmark, contrôles indépendants et compensation purement numérique. Les essais et décisions sont consignés dans [QUALIFICATION_REPORT.md](QUALIFICATION_REPORT.md), [GEOMETRY_RESULTS.md](reports/GEOMETRY_RESULTS.md), [CAM_ADAPTER.md](CAM_ADAPTER.md), [LIMITATIONS.md](LIMITATIONS.md) et [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

**Décision technique :** retenir l’adaptateur TraceMill/Clipper2 pour la suite restreinte ; ne pas employer la politique brute de carte de hauteur amont pour une exécution réelle. **Porte G0B : franchie** par validation explicite de l’utilisateur et autorisation P1. Le jalon a été commité et tagué avant toute modification.

### P1 — Socle produit et interface : livrée, sans matériel

**Entrée :** autorisation P1 reçue ; jalon ALP-0B préservé. Le choix de licence du code original reste distinct, avant redistribution publique.

Livraison effectuée : atelier React/TypeScript/Vite en français, panneaux redimensionnables, vue Canvas/SVG métrique avec zoom/pan/mesure, imports Gerber/Excellon/Edge.Cuts Gerber, lecture des manifestes KiCad `.gbrjob`, rôles et visibilité, outils locaux modifiables, opérations, paramètres d’usinage, compensation inverse du placement interne pour conserver les coordonnées source à l’export, simulation et rapports d’erreurs. IndexedDB et format ALE portable versionné sont implémentés. Le moteur CAM amont n’est pas modifié.

**Sortie mesurée :** 39 tests historiques et 25 tests P1 ; 6 scénarios historiques et 12 scénarios P1 ; build statique et vérification des versions. Les mesures, captures réelles et restrictions sont dans [P1_VALIDATION_REPORT.md](P1_VALIDATION_REPORT.md). Forets/fraises restent des profils de bibliothèque, Edge.Cuts un contour affiché, le CAM limité à l’isolation V supérieure par opération.

**Porte P1 franchie :** validation explicite reçue le 25 novembre 2026. Le jalon a été commité puis tagué `alp-p1-validated` avant P2.

### P2 — Fabrication complète simple face simulée : livrée

Livraison effectuée sur la branche `codex/p2-pcb-manufacturing` : F.Cu/B.Cu avec miroir explicite, isolation multi-passes, dégagement optionnel, perçage Excellon séparé par diamètre, découpe intérieure/extérieure compensée avec passes et attaches, brut/placement/origines/fixations, programmes indépendants et ZIP de fabrication simulée.

Le coupon KiCad asymétrique contient deux faces, plan de masse, trois diamètres PTH, NPTH et deux contours. Mesures, programmes et captures sont produits automatiquement. 73 tests logiciels et 21 scénarios navigateur passent sans modification des dépendances ni des 26 fichiers TraceMill.

**Porte G2 franchie :** validation explicite reçue le 25 novembre 2026. Le jalon a été tagué `alp-p2-validated` au commit `c43259d` avant P3. Une simulation réussie n’autorise aucun usinage réel.

### P3 — Qualification G-Code et GRBL virtuel : livrée

Livraison effectuée sur la branche `codex/p3-gcode-qualification` : analyseur indépendant du CAM, états modaux et arcs, import externe inchangé, simulation depuis le texte, profils CNC 3018 persistants, carte de hauteur synthétique et transport GRBL exclusivement virtuel. Le streaming simulé compte le buffer en octets et exerce fragments, `ok`, erreurs, alarmes, pause/reprise, reset et déconnexion sans reprise automatique.

Les six programmes P2 sont relus sans erreur bloquante. Le profil ALE CNC 3018 conserve les inconnues matérielles à `null`, les jogs sans homing et les calculs de palpage restent virtuels. 90 tests logiciels et 24 scénarios navigateur passent en production comme en développement, sans modification des dépendances ni des 26 fichiers TraceMill. Preuves : [P3_VALIDATION_REPORT.md](P3_VALIDATION_REPORT.md).

**Porte G3 franchie :** validation explicite reçue ; commit `e48c8a6` tagué `alp-p3-validated` avant P4.

### P4 — USB, diagnostic GRBL et pilotage manuel : validée

Web Serial est isolé derrière l’abstraction P3. Le diagnostic lit seulement `$I`, `$$`, `$G`, `$#`, `$N` et `?`. Les jogs `$J=` sont unitaires, armés, bornés et sérialisés ; les origines emploient `G92`. Le palpage ponctuel vérifie M5, PROBE et `[PRB]`, compense la plaque 0,80 mm ou le cuivre direct 0 mm et permet la répétabilité au même point. `$H`, EEPROM, retour origine réel, programme réel et broche restent bloqués.

**Porte franchie :** l’utilisateur a validé la connexion USB, les jogs XYZ, les origines, le palpage plaque 0,80 mm et le cuivre direct. Le jalon est figé au tag `alp-p4-validated`. L’assistant de mise en service a été retiré du parcours normal ; les commandes et protections P4 restent accessibles.

### P5 — Cartographie et Auto-Level : livrée logiciellement

**Entrée :** qualification physique P4 validée, G38.2 confirmé sur la machine, références qualifiées, protections et arrêt indépendant disponibles.

Le panneau intégré planifie une zone automatique ou manuelle, offre 2,5/5/10 mm, cartographie prioritairement le cuivre direct, persiste la carte, affiche les vues 2D/3D et permet la remesure. La compensation bilinéaire segmente le G-Code, conserve l’original, tient compte de la géométrie V et repasse l’analyseur P3.

Toute absence de `[PRB:…:1]`, point manquant, extrapolation, changement de XY/fixation ou position incertaine invalide la carte. Après changement d’outil, refaire Z et réconcilier explicitement la référence commune avant de conserver une carte.

**Qualification logicielle :** 114 tests et 29 scénarios navigateur dans chacun des modes production/développement. L’utilisateur a ensuite confirmé la cartographie et le G-Code compensé ; la porte P5 est franchie.

### P6 — Coupon cuivre supervisé : livrée logiciellement

Le streaming USB réel gère le buffer GRBL, `ok`, fin confirmée à `Idle`, pause, reprise et interruption. La connexion attend désormais la fin du redémarrage GRBL avant le diagnostic et réessaie l’interrogation d’état si nécessaire. La broche M3/M5, le contrôle rapide du périmètre et le parcours à vide sont disponibles sous confirmation consolidée. Un atelier unique réunit fichiers, carte, paramètres et panneau CNC compact ; l’ancien écran CNC indépendant et les outils de qualification sont absents du parcours normal et réservés à l’URL développeur. La chaîne intégrée conserve le même XY, placement, miroir et contour pour l’isolation, les groupes PTH/NPTH et les découpes. Les changements d’outil arrêtent la broche, ne déplacent que Z pour le dégagement et exigent un nouveau palpage Z sur une zone fixe. La découpe extérieure est toujours la dernière opération.

**Qualification logicielle :** 134 tests et 35 scénarios navigateur dans chacun des modes production/développement, dont l’absence de brut présumé, la migration de l’ancien défaut non confirmé, un démarrage GRBL retardé, la suppression du pourtour extérieur d’un plan de masse, un parcours complet depuis un projet vide et un Gerber utilisateur jusqu’au lancement mocké, un lot utilisateur renommé, les sept opérations ordonnées, T02 expérimental à diamètre exact et le changement d’outil sans modification XY. **Sortie encore requise :** parcours à vide de chaque outil, rapport matériel, photos et mesures de gravure/perçage/découpe ; aucun résultat logiciel seul ne franchit cette porte.

### P7 — Distribution autonome

Après validation du coupon P6, finaliser ergonomie, sauvegardes/migrations, packaging statique, cache hors ligne, récupération après fermeture et absence de réseau externe obligatoire. Vérifier installation locale puis hébergement HTTPS de test ; publier sur Hostinger seulement dans le cadre d’une demande de déploiement.

**Sortie :** rapport matériel avec photos/mesures, versions et empreintes des programmes, défauts connus, statut de chaque plateforme et manuel d’atelier. Un résultat raté ne devient pas une validation parce que le G-Code a fini sans `error`.

### P8 — Extension double face

Après validation simple face : définition du retournement, repères mécaniques, perçages d’alignement, miroir commun cuivre/perçage/contour, nouveau palpage et nouvelles références après retournement. Valider sur coupon dédié avant carte utile. Une carte de hauteur de la première face ne sert pas automatiquement à la seconde.

## 3. Ordre des dépendances et suivi

La robustesse numérique et la conformité des imports précèdent les parcours ; les parcours validés précèdent le streaming ; le protocole simulé précède les premiers essais matériels ; le palpage unique précède la grille ; le coupon précède une carte utile. Les améliorations esthétiques peuvent être livrées avec chaque incrément, sans retarder les validations critiques.

Pour chaque phase, conserver : commit ALE, versions tierces, corpus et empreintes, commande de test, environnement, résultat, mesures, écarts et décision. Les IDs d’exigences sont suivis dans [TEST_PLAN.md](TEST_PLAN.md). Les autorisations matérielles et leur périmètre sont consignés séparément du résultat des tests logiciels.

## 4. Principaux risques et réponses

| Risque | Impact | Réponse / porte concernée |
| --- | --- | --- |
| TraceMill jeune ou import incomplet | Cuivre manquant malgré rendu plausible | Corpus négatif, diagnostics stricts, comparaison indépendante P1–P3 |
| Port Clipper2 TS différent de l’amont | Îlots/tolérances incorrects | Tests différentiels et adaptateur remplaçable P1 |
| Débit de segments compensés trop élevé | Affamement du planner, marques d’arrêt | Mesure taille/débit, tolérance et segmentation à qualifier après P3 |
| Firmware/carte non prévu | Commandes ou buffers incompatibles | Champs `null`, diagnostic P4 en lecture seule |
| Broche non contrôlable ou contact instable | Palpage dangereux/inutilisable | Vérification ouverte/contact/ouverte et M5 avant chaque carte P5 |
| Veille, USB perdu, onglet fermé | Machine pouvant continuer | Arrêt matériel, pas de reprise automatique ; P4 invalide l’état mais ne garantit pas l’arrêt physique |
| PCB change de forme après mesure | Profondeur d’isolation erronée | Fixation, répétabilité et points de contrôle P5/P6 |
| Licence non résolue | Module non distribuable comme prévu | Notices tierces établies en ALP-0B ; licence du code original à choisir avant redistribution |

## 5. Validation demandée après livraison logicielle P6

ALP-0 à P5 sont validées. La présente revue porte sur le parcours à vide et la première gravure d’isolation réelle.

1. Suivre [FIRST_REAL_ENGRAVING.md](FIRST_REAL_ENGRAVING.md) avec le coupon P2 et T01.
2. Exécuter d’abord le parcours à vide, broche arrêtée et Z relevé.
3. Si ce parcours est correct, lancer la gravure surveillée puis mesurer le coupon.
4. Valider ou corriger P6 ; ne pas démarrer P7 avant cette validation.

Le choix de licence du code original reste distinct pour une future redistribution. Aucun déploiement public n’est demandé.

**Arrêt après livraison logicielle P6. La première gravure physique reste à valider ; P7 n’est pas commencée.**
