# Feuille de route et portes de validation

25 novembre 2026 — ALP-0, ALP-0B, P1 et P2 validées ; P3 qualification G-Code et GRBL virtuel livrée pour revue. Les phases sont des incréments vérifiables, pas un engagement de durée. Une phase échouée revient à sa qualification ; on ne contourne pas un défaut de sécurité pour tenir un calendrier.

## 1. État réel du projet

| Élément | État après P3 |
| --- | --- |
| ALP-0 et ALP-0B | Validés explicitement par l’utilisateur |
| Références Git | ALP-0B : `4fffe2c` / `alp-0b-validated` ; P1 : `d29b096` / `alp-p1-validated` ; P2 : `c43259d` / `alp-p2-validated` |
| P1 | Validée : atelier français, import multicouche, vue métrique, outils, IndexedDB, projets portables |
| P2 | Faces contrôlées, isolation, perçage, dégagement, découpe, brut/fixations, ZIP multi-outil |
| P3 | Analyse G-Code indépendante, import externe, profils machine, simulation et contrôleur GRBL virtuel |
| Moteur et dépendances | 26 fichiers amont, versions et lockfile inchangés ; cinq exports ALP-0B bit à bit identiques |
| Tests | 88 tests logiciels ; 24 scénarios navigateur en production et 24 en développement |
| Matériel | Aucun accès série, mouvement, EEPROM, broche, palpage ou firmware |
| Déploiement | Aucun déploiement public ni push |
| Suite | Validation de P3 attendue ; P4 non démarrée ; aucun pilotage matériel autorisé |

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
  P3 --> G3{Validation P3 attendue}
  G3 --> P4[P4 À définir et autoriser]
  P4 --> G1{Accord matériel distinct}
  G1 --> P5[P5 Banc GRBL et mouvements à vide]
  P5 --> P6[P6 Palpage et compensation]
  P6 --> P7[P7 Coupon cuivre et livraison autonome]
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

Les six programmes P2 sont relus sans erreur bloquante. 88 tests logiciels et 24 scénarios navigateur passent en production comme en développement, sans modification des dépendances ni des 26 fichiers TraceMill. Preuves : [P3_VALIDATION_REPORT.md](P3_VALIDATION_REPORT.md).

**Porte G3 :** présenter les résultats, limites, captures et scénarios de panne ; attendre validation. Aucun Web Serial ou accès matériel n’est présent.

### P4 — À définir après validation P3

P4 n’est ni autorisée ni démarrée. Son périmètre sera fixé par le responsable du projet après revue de P3. Les thèmes possibles — approfondissement du protocole, qualification multiplateforme, préparation Web Serial ou amélioration de simulation — ne sont pas implicitement autorisés.

**Entrée obligatoire :** validation P3 et mission explicite. Toute activité matérielle exige en plus une autorisation distincte et les préconditions de [CNC_SAFETY.md](CNC_SAFETY.md).

### P5 — Qualification du contrôleur et mouvements à vide

**Entrée :** machine identifiée physiquement, protections et arrêt indépendant disponibles, opérateur présent, essais autorisés. Broche et moteurs inhibés matériellement lorsque le protocole est étudié sans mouvement ; attention aux effets d’ouverture USB et blocs de démarrage.

Relever bannière/version/build, débit, paramètres en lecture, type de carte, pilotes USB, entrées de limites et palpeur. Déterminer le profil réel : si le contrôleur n’est pas GRBL 1.1 compatible, compléter le pilote/profil avant de poursuivre. Pas de mise à jour firmware ni de réglage EEPROM automatique.

Procéder ensuite, sous contrôle opérateur, aux plus petits déplacements bornés puis à un parcours à vide au-dessus du brut ; vérifier sens, référence physique, limites, coordonnées et arrêts. Si absence de homing, décider et qualifier une procédure de référence manuelle conservatrice ; ne pas déclarer les limites machine fiables sur la seule base des valeurs affichées.

**Sortie :** rapport par couple OS/navigateur/carte, paramètres consignés, arrêts et défauts testés dans une configuration sans risque de coupe. Une validation macOS ne vaut pas validation Windows ; déclarer explicitement une plateforme non testée si nécessaire.

### P6 — Palpage et compensation

Développer d’abord l’acquisition simulée, l’interpolation et la segmentation sur surfaces analytiques. Puis, sur matériel qualifié, tester entrée électrique, palpage unique et répétabilité ; seulement ensuite grille sur cuivre fixé, affichage des points et compensation.

**Sortie :** aucun mouvement de grille après échec ; absence d’extrapolation ; preuve de validité des repères, du point de Z0 et du changement d’outil. Carte incomplète/périmée/simulée refusée pour l’exécution. Comparer hauteurs prédites à des mesures indépendantes en points de contrôle ; le défaut observé doit rester compatible avec le budget de gravure choisi.

### P7 — Validation sur coupon puis distribution autonome

Effectuer une fabrication supervisée sur coupon sacrificiel, avec paramètres déterminés pour le matériel et les outils réels : isolation, perçage puis découpe. Mesurer dimensions, largeur et continuité des gravures, cuivre résiduel, trous et tenue des attaches. Contrôler continuité des pistes et absence de courts-circuits avec les moyens adaptés.

Finaliser ergonomie, sauvegardes/migrations, packaging statique, cache hors ligne, récupération après fermeture et absence de réseau externe obligatoire. Vérifier installation locale puis hébergement HTTPS de test ; publier sur Hostinger seulement dans le cadre d’une demande de déploiement.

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
| Firmware/carte non prévu | Commandes ou buffers incompatibles | Blocage sur profil inconnu, relevé P5 |
| Broche non contrôlable ou contact instable | Palpage dangereux/inutilisable | Vérification physique et procédure, aucune grille avant P6 |
| Veille, USB perdu, onglet fermé | Machine pouvant continuer | Arrêt matériel, pas de reprise automatique ; P3 ne prouve que le virtuel |
| PCB change de forme après mesure | Profondeur d’isolation erronée | Fixation, mesure de répétabilité et points de contrôle P6/P7 |
| Licence non résolue | Module non distribuable comme prévu | Notices tierces établies en ALP-0B ; licence du code original à choisir avant redistribution |

## 5. Validation demandée après P3

ALP-0, ALP-0B, P1 et P2 sont validées. La présente revue porte sur les livrables P3, l’analyse G-Code, les profils et le protocole virtuel.

1. Accepter ou corriger la qualification logicielle P3.
2. Définir seulement après retour utilisateur le périmètre de P4.
3. Conserver les portes de qualification simulée puis matérielle : aucun pilotage réel avant accord spécifique.

Le choix de licence du code original reste distinct pour une future redistribution. Aucun déploiement public n’est demandé.

**Arrêt après livraison P3. P4 et le pilotage matériel ne sont pas commencés.**
