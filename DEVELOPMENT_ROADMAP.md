# Feuille de route et portes de validation

24 novembre 2026 — architecture ALP-0 validée, qualification ALP-0B réalisée ; poursuite P1 à approuver. Les phases sont des incréments vérifiables, pas un engagement de durée. Une phase échouée revient à sa qualification ; on ne contourne pas un défaut de sécurité pour tenir un calendrier.

## 1. État réel du projet

| Élément | État après ALP-0B |
| --- | --- |
| Architecture ALP-0 | Validée explicitement par l’utilisateur |
| Prototype de qualification | React/TypeScript/Vite, Canvas/SVG, vrai worker, import/isolation/export/simulation exécutables |
| TraceMill / Clipper2 | Sous-ensemble retenu pour le profil testé, voir rapport et limitations |
| Tests | 39 tests logiciels ; 6 tests navigateur ; corpus de 5 circuits et charge de 300 pastilles |
| Résultats | Mesures dimensionnelles, collisions, hauteur synthétique et rapports JSON dans `reports/` |
| Licence ALE | Choix de redistribution encore ouvert ; licences tierces conservées |
| Contrôleur / machine | Aucun accès, aucune commande, aucune écriture EEPROM |
| Phase 1 complète | Non commencée ; validation des résultats ALP-0B attendue |

## 2. Progression proposée

```mermaid
flowchart LR
  P0[P0 Étude] --> G0{Accord utilisateur}
  G0 --> Q[ALP-0B Qualification exécutée]
  Q --> G0B{Validation résultats}
  G0B --> P1[P1 Socle produit et interface]
  P1 --> P2[P2 Import et visualisation]
  P2 --> P3[P3 CAM et export]
  P3 --> P4[P4 Protocole simulé]
  P4 --> G1{Accord essais matériels}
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

**Décision technique :** retenir l’adaptateur TraceMill/Clipper2 pour la suite restreinte ; ne pas employer la politique brute de carte de hauteur amont pour une exécution réelle. **Porte G0B :** validation du rapport et autorisation explicite de poursuivre P1. L’accord ALP-0 ne vaut pas autorisation de phase suivante après cette mission.

### P1 — Socle produit et interface, sans matériel

**Entrée :** G0B approuvée. Choisir la licence du code original avant redistribution publique ; les notices des modules tiers déjà incorporés sont conservées.

Transformer le prototype de qualification en socle produit React/TypeScript/Vite avec mode simulation évident et interface d’atelier. Réutiliser les contrats et harnais existants, améliorer navigation, gestion des projets et diagnostics. Étendre la qualification sur exports réels KiCad et corpus de conformité ; exécuter les suites amont pertinentes et compléter les comparaisons indépendantes. Ne pas considérer le corpus ALP-0B comme une validation universelle des imports.

Épingler commit source et versions effectivement résolues, produire lockfile et notices, examiner licences transitives et alertes de dépendances. Si TS est insuffisant, comparer Clipper2-WASM sous le même contrat. Pas de nouveau moteur géométrique complet pour contourner un échec de qualification.

**Sortie mesurable :** build statique autonome, calcul dans worker, annulation, résultats géométriques élémentaires conformes, zéro dépendance native dans le bundle navigateur. Rapport « retenu/refusé/à compléter » pour chaque bibliothèque. Pas de bouton réel opérationnel ni d’ouverture de port.

**Décision en cas d’échec :** choisir une autre bibliothèque ou rediscuter une voie GPL ; publier les raisons et les impacts avant d’étendre le développement.

### P2 — Import, repères, visualisation et persistance

Implémenter imports Gerber/Excellon/Edge.Cuts, gestion des unités et diagnostics stricts, calques, transformations de face, visualisation, mesure et stockage versionné. Une face cuivre choisie est usinable à ce stade conceptuel ; l’affichage de deux faces ne signifie pas double face qualifié.

**Sortie :** corpus de conformité et fichiers négatifs testés ; trou, contour, boîte englobante et polarité conformes ; aucun export possible après construction inconnue ou unité ambiguë. Sauvegarde/restauration sans modification des coordonnées et refus des versions futures inconnues. Aucun déplacement matériel.

### P3 — CAM simple face et export GRBL

Livrer outils V/cylindriques/forets, isolation multi-passes latérales, détection des zones non accessibles, perçage explicite, découpe avec attaches, ordre des opérations et programmes par outil. Visualisation du programme émis et simulation géométrique ; prise en charge du sous-ensemble GRBL défini.

Comparer indépendamment aux géométries analytiques, puis à pcb2gcode/FlatCAM Evo lorsque leurs environnements de test sont disponibles. Ne pas exiger une égalité textuelle avec un parcours différent mais correct : comparer distances, couverture et invariants.

**Sortie :** aucun empiètement sur cuivre protégé au-delà de la tolérance, aucune coordonnée invalide, commandes hors profil refusées, borne d’outil et de brut respectée ; répétabilité bit à bit des exports. Les temps annoncés restent estimatifs. Pas de port série.

### P4 — GRBL simulé et fiabilité du streaming

Implémenter état machine, tokenizer de messages, transport simulé, envoi–réponse puis comptage d’octets. Ajouter jog, origines et broche comme intentions contrôlées, sans connexion réelle. Tester lecture fragmentée, FIFO, pertes, erreurs, alarmes, resets, pause/reprise et concurrence d’actions UI.

La simulation doit inclure un contrôleur qui continue de traiter des commandes déjà reçues après la perte USB. Une simulation qui s’arrête magiquement dès `close()` masque précisément le risque à tester.

**Sortie :** tous les invariants critiques du protocole passent ; aucune retransmission après timeout, aucune reprise automatique, aucune confusion entre accepté et terminé. Le mode simulé ne peut pas produire des attestations matérielles. Rapport de charge du streaming avec parcours compensés synthétiques.

**Porte G1 :** revue des résultats P1–P4 et accord spécifique pour les essais supervisés. Cet accord futur ne fait pas partie de la phase 0.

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
| Débit de segments compensés trop élevé | Affamement du planner, marques d’arrêt | Mesure taille/débit, tolérance et segmentation qualifiées P4/P6 |
| Firmware/carte non prévu | Commandes ou buffers incompatibles | Blocage sur profil inconnu, relevé P5 |
| Broche non contrôlable ou contact instable | Palpage dangereux/inutilisable | Vérification physique et procédure, aucune grille avant P6 |
| Veille, USB perdu, onglet fermé | Machine pouvant continuer | Arrêt matériel, pas de reprise automatique, scénarios P4/P5 |
| PCB change de forme après mesure | Profondeur d’isolation erronée | Fixation, mesure de répétabilité et points de contrôle P6/P7 |
| Licence non résolue | Module non distribuable comme prévu | Notices tierces établies en ALP-0B ; licence du code original à choisir avant redistribution |

## 5. Validation demandée après ALP-0B

L’architecture React/TypeScript/Vite, Canvas/SVG, CAM indépendant, workers, IndexedDB futur et Web Serial futur est déjà approuvée. Cette livraison ne demande pas de la valider une deuxième fois.

La prochaine décision porte sur :

1. Acceptation des résultats ALP-0B et des limitations observées.
2. Conservation du sous-ensemble TraceMill/Clipper2 derrière l’adaptateur documenté.
3. Autorisation de commencer P1 pour l’interface complète et le socle produit, toujours sans pilotage matériel.

Le choix MIT pour le code original reste une proposition distincte pour une future redistribution publique. Les essais matériels demandent leur propre accord à G1, après les validations logicielles prévues.

**Arrêt à cette porte : P1 et le pilotage matériel ne sont pas commencés.**
