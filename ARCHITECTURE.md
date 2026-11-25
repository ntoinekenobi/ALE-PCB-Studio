# Architecture proposée

> Mise à jour P1, 24/11/2026 : ALP-0B a été validée et P1 autorisée puis livrée. Ce document conserve la spécification/l’étude initiale ; les fonctions exécutées, tests, captures et limites actuelles sont dans [P1_VALIDATION_REPORT.md](P1_VALIDATION_REPORT.md). Aucun pilotage matériel n’a commencé.


Phase 0 — 24 novembre 2026. Ce document décrit le système à construire après validation, pas du code déjà présent.

## 1. Décisions structurantes

| Décision | Choix proposé | Motif et condition |
| --- | --- | --- |
| ADR-01 | Application statique React + TypeScript strict + Vite | macOS/Windows, hébergement HTTPS simple, aucun backend métier |
| ADR-02 | Cœur CAM pur, adaptateurs vers TraceMill et Clipper2 | Réutiliser les algorithmes existants tout en gardant les contrats ALE indépendants |
| ADR-03 | Canvas 2D + surcouche SVG | Géométrie dense hors du DOM, repères/sélections accessibles ; mesure de performance avant complexification |
| ADR-04 | Worker dédié aux calculs CAM | Annulation et progrès, pas de calcul géométrique synchrone dans React |
| ADR-05 | Contrôleur GRBL indépendant du store React | États et ordonnanceur testables sans interface ; un seul propriétaire du port |
| ADR-06 | Web Serial natif et transport simulé de même contrat | Aucun serveur série ni `serialport` Node obligatoire |
| ADR-07 | IndexedDB + export portable | Transactions, gros objets et schémas versionnés ; localStorage limité aux préférences non critiques |
| ADR-08 | Modèle de mouvements avant G-Code | Compensation, contrôle des limites et visualisation portent sur une représentation commune |
| ADR-09 | Programmes distincts par outil | Retouche Z explicite ; pas de M6 ni reprise opaque au milieu d’un programme |
| ADR-10 | Opérations réelles conditionnées par des validations | Pas de connexion, reprise, homing, déverrouillage ou réglage EEPROM automatique |

Les choix de bibliothèques sont motivés et conditionnels dans [OPEN_SOURCE_AUDIT.md](OPEN_SOURCE_AUDIT.md). Le recours à WASM reste un remplacement possible du noyau géométrique, pas une obligation initiale.

## 2. Modules et frontières

```mermaid
flowchart TD
  UI[Interface React] --> APP[Services de projet et opérations]
  APP --> STORE[Stockage local et exports]
  APP --> WORKER[Worker CAM]
  WORKER --> IMPORT[Adaptateurs Gerber et Excellon]
  IMPORT --> BOARD[Modèle PCB normalisé]
  BOARD --> CAM[Planification des parcours]
  CAM --> GEOM[Noyau Clipper2 interchangeable]
  CAM --> MOTION[Modèle de mouvements]
  MOTION --> HEIGHT[Compensation de hauteur]
  HEIGHT --> VALID[Validation numérique et machine]
  VALID --> POST[Postprocesseur GRBL]
  POST --> ART[Programme immuable et empreinte]
  ART --> VIEW[Visualisation et simulation]
  ART --> JOB[Contrôleur de session]
  UI --> JOB
  JOB --> POLICY[Politique de sécurité]
  POLICY --> PROTO[Parseur et ordonnanceur GRBL]
  PROTO --> REAL[Transport Web Serial]
  PROTO --> SIM[Transport simulé]
```

La géométrie n’accède jamais au port série. Le transport ignore React et les opérations PCB. Le simulateur est un transport sélectionné explicitement et un lecteur de mouvements ; il ne peut pas rendre une carte simulée valide pour une machine réelle.

Arborescence future indicative, à ne pas créer avant P1 :

```text
src/
  app/                    composition, routage léger, fournisseurs de services
  ui/                     panneaux, commandes, diagnostics et visualisation
  domain/                 types PCB, outils, opérations, repères, artefacts
  import/                 contrats et adaptateurs Gerber/Excellon/Edge.Cuts
  geometry/               GeometryKernel, précision, transformations
  cam/                    isolation, perçage, découpe, ordre des opérations
  heightmap/              interpolation, validité, segmentation
  gcode/                  postprocesseur, analyse du sous-ensemble émis
  machine/                état, capacités, politiques, session de travail
  grbl/                   protocole, messages, FIFO et commandes temps réel
  transport/              WebSerialTransport et SimulatedTransport
  simulation/             parcours et émulation des événements GRBL
  storage/                IndexedDB, migrations, sauvegardes
  workers/                hôte CAM, messages, annulation
  third_party/            sous-ensemble extrait et notices, si qualification positive
tests/
  fixtures/               données de test avec origine et droits
  unit/ integration/ e2e/ qualification/
```

Un projet Vite unique suffit au départ. Pas de monorepo, microservice ou framework de plugins avant qu’un besoin concret le justifie.

## 3. Modèles et repères

| Objet | Données essentielles |
| --- | --- |
| `Project` | ID, version de schéma, fichiers sources/empreintes, calques, brut, outils, opérations, transformations, préférences |
| `ParsedLayer` | Unités d’origine, format, primitives, polygones avec trous, provenance et diagnostics typés |
| `BoardGeometry` | Polygones cuivre normalisés, contour et évidements, trous, origine commune, face |
| `ToolProfile` | Type, diamètre/extrémité/angle, profondeur utile, avances et consignes ; origine des valeurs, statut non qualifié/qualifié |
| `Operation` | Type, outil et révision, face, profondeur, passes, recouvrement, retraits, dépendances |
| `MotionPlan` | Déplacements typés rapid/cut/plunge/retract, outil, opération, coordonnées nominales et liens de provenance |
| `HeightMap` | Grille, points bruts machine, points convertis, Z de référence, succès, face, bridage, outil, origine, date et provenance réel/simulé |
| `MachineProfile` | Firmware/capacités, débit, limites RX/ligne, courses et vitesses vérifiées, broche, homing, palpeur ; aucun paramètre implicitement appliqué |
| `Session` | Identité de connexion, époque de reset, état, valeurs fraîches, offsets, confirmations et exclusive opération en cours |
| `JobArtifact` | Programme exact, empreinte SHA-256, versions CAM, outils, paramètres, carte et repères, diagnostics et résultat de validation |

Les fichiers et polygones restent dans le repère conception commun. Il est interdit de recentrer chaque couche indépendamment. Les étapes de transformation sont explicites :

```text
repère fichier → mm/conception → face et placement sur brut → travail → machine
```

Le miroir de la face inférieure est une matrice enregistrée avec son axe et son point pivot. Son application doit renormaliser l’orientation des anneaux et préserver trous/îlots. Une vue « dessous » graphique ne modifie pas à elle seule le repère d’usinage. Le double face futur ajoutera un montage de retournement et des repères d’alignement qualifiés.

Unités internes : mm, mm/min, degrés pour la saisie d’outil ; radians à la frontière des fonctions trigonométriques. Z positif s’éloigne de la surface ; profondeur de coupe `h` positive, Z nominal de coupe `−h`. Représenter les repères par des types distincts afin d’éviter les mélanges accidentels.

## 4. Contrats et diagnostics

Le contrat d’import renvoie des données normalisées et des diagnostics `info`, `warning` ou `blocking`, avec fichier, position et construction concernée. Une commande inconnue modifiant potentiellement le cuivre est bloquante. Une unité supposée exige une résolution utilisateur puis un nouveau parsing ; acquitter un avertissement ne rend pas une géométrie partielle fiable.

Le noyau géométrique expose union, différence, intersection, offset, normalisation et opérations sur polylignes. Les types Clipper2 restent confinés à son adaptateur. Les polygones normalisés sont indépendants du rendu Canvas/SVG.

Chaque message worker porte `requestId`, `projectRevision`, paramètres et empreinte des entrées. Une réponse obsolète est ignorée. L’annulation coopérative se fait entre étapes ; une opération de bibliothèque non interruptible nécessite de terminer puis recréer le worker. L’ancien résultat reste marqué périmé. Les gros tableaux peuvent être transférés en conservant une source restaurable.

La machine est un service long vivant ; les abonnements React ne sont que des vues de son état. Aucun effet React ne doit ouvrir un port, envoyer un mouvement ou rejouer une commande à la remontée d’un composant.

## 5. Chaîne CAM

1. **Importer** : vérifier taille/encodage, interpréter les constructions prises en charge et signaler les autres.
2. **Normaliser** : convertir en mm, résoudre polarités dans leur ordre, appliquer macros/répétitions supportées, conserver la provenance ; fermer/valider les contours sans réparation silencieuse.
3. **Préparer** : sélectionner face, brut, bridage et outil ; appliquer le placement commun ; vérifier la compatibilité des opérations.
4. **Générer** : utiliser les booléens/offsets de bibliothèque et produire les trajectoires nominales.
5. **Contrôler la couverture** : calculer l’aire balayée et le cuivre résiduel dans la région demandée ; détecter les violations du cuivre protégé et les passages impossibles.
6. **Ordonner** : grouper par outil, respecter les dépendances ; optimiser les déplacements à vide sans raccourci à hauteur de coupe. La découpe libérant le PCB vient en dernier.
7. **Compenser** : si carte applicable, segmenter et corriger Z ; sinon afficher explicitement « non compensé ».
8. **Valider** : bornes, vitesses, Z de retrait, tolérances, valeurs finies, longueur et volume du programme.
9. **Émettre et relire** : G-Code restrictif, arrondi puis analyse indépendante du sous-ensemble émis ; revérifier les bornes et l’empreinte.
10. **Présenter** : visualiser le programme final, exporter ou préparer une session liée à cette même empreinte.

### Isolation et précision

Pour un cuivre normalisé `C`, un diamètre effectif `D`, une marge `m ≥ 0`, un recouvrement `o` dans `[0,1[` et une passe latérale `k` commençant à zéro, la proposition nominale suit la frontière de :

```text
offset(C, D/2 + m + k × D × (1 − o))
```

La formule ne suffit pas à prouver l’isolation : le brut limite les parcours possibles, les offsets peuvent fusionner des îlots, les trous peuvent disparaître et les passages étroits laisser du cuivre. Analyser l’aire balayée par l’outil et le résidu ; traiter aussi les fentes à l’intérieur d’un même îlot. Les stratégies avancées de Voronoï/lignes médianes sont différées jusqu’à qualification.

La largeur de protection tient compte de `D(h + incertitudeZ)`, du faux-rond mesuré et du budget numérique ; les valeurs inconnues ne sont pas remplacées par zéro pour déclarer une opération sûre. Les alertes géométriques ne sont pas un DRC électrique fondé sur une netlist.

Échelle entière initiale proposée : 10 000 unités/mm dans l’adaptateur, cohérente avec le candidat TraceMill. Vérifier tous les produits et toutes les coordonnées contre la plage sûre du port TS ; refuser les valeurs hors domaine. La quantification n’est pas une promesse de précision mécanique. Tolérance de discrétisation initiale proposée : 0,005 mm, à affiner selon les espacements ; ne jamais simplifier au-delà du budget d’erreur global. Les petits polygones ne sont pas supprimés automatiquement comme du bruit.

### Perçage et découpe

Les trous sont regroupés par foret, profondeur et face. Le postprocesseur produit des déplacements G0/G1 explicites, avec retrait avant déplacement XY et débourrage explicite si demandé/qualifié. Les rainures Excellon sont préservées au modèle mais restent bloquées tant qu’une opération de fraisage adaptée n’est pas disponible.

La découpe utilise le contour physique, pas la largeur graphique de son trait. Compensation du centre d’outil à l’extérieur, profondeur par passes et attaches de maintien prévues. Les évidements internes sont traités avant le contour libérant la pièce. Un contour non fermé ou un brut incompatible bloque l’opération.

### Profil G-Code initial

Le programme d’usinage initial émet seulement le sous-ensemble qualifié : G0/G1, G4 si nécessaire, modes G17/G21/G90/G94, M3 avec consigne S validée, M5 et fin M2 ou M30 selon le profil. G38.2 appartient à la séquence de palpage séparée ; `$J` au service de jog. G2/G3 peuvent être lus à l’import géométrique mais sont linéarisés dans la première sortie usinable.

Exclure les cycles G81/G83, M6, G41/G42, variables/macros, déplacements de parking G28/G30, écritures persistantes et en-têtes libres. Le rayon outil est déjà compensé dans la géométrie. Aucun déplacement de retour à une origine machine supposée n’est ajouté en fin de programme.

Les modes qui influencent les coordonnées doivent être établis et vérifiés **avant** la prise d’origine : système de travail sélectionné, éventuel offset de longueur annulé selon la procédure, origine volatile antérieure traitée explicitement. Le programme ne change pas ensuite de système de coordonnées, de G92 ou d’offset outil. Un postprocesseur qui annulerait un offset après le Z0 invaliderait la calibration ; la relecture du programme doit détecter ce cas. Le lancement vérifie que le contexte machine correspond toujours au contexte de préparation.

## 6. Palpage et compensation

**État P5 :** l’acquisition multipoint est implémentée dans `GrblSession.mapSurface`, le modèle persistant dans `probe/height-map.ts`, la planification dans `probe/planning.ts` et la transformation pure dans `probe/compensation.ts`. L’interface ne construit pas elle-même les corrections. Le compensé repasse l’analyseur indépendant P3 avant d’être enregistré avec l’original.

### Acquisition

Le service de palpage possède exclusivement l’ordonnanceur. Après contrôle broche arrêtée et test électrique, chaque point suit : retrait à hauteur validée, déplacement XY, vérification d’entrée non déclenchée, G38.2 borné, réception du rapport de succès associé, acquittement et état cohérent, enregistrement, puis retrait. Aucune commande de palpage suivante n’est préchargée.

Les données `[PRB]` sont en coordonnées machine pour le profil GRBL ciblé ; convertir avec l’offset de travail frais de la session, sans prendre un ancien `$#` comme résultat du nouveau palpage. L’époque de connexion/reset et l’identifiant de la commande doivent correspondre. Point manquant, rapport hors course, contact initial incohérent ou timeout : arrêt de la séquence, carte incomplète inutilisable.

Les points doivent appartenir à une zone de cuivre effectivement conductrice jusqu’à la pince. Palper avant isolation facilite ce contrôle. Après isolation ou changement d’outil, un point de retouche choisi dans du cuivre isolé électriquement peut ne plus fonctionner. Aucun point automatique n’est présumé conducteur sur la seule base de ses coordonnées.

### Interpolation

Pour une cellule rectangulaire de quatre mesures valides :

```text
u = (x − x0) / (x1 − x0)     v = (y − y0) / (y1 − y0)
H(x,y) = (1−u)(1−v)z00 + u(1−v)z10 + (1−u)v z01 + uv z11
ΔH(x,y) = H(x,y) − H(xref,yref)
Zcorrigé = Znominal + ΔH(x,y)
```

`xref,yref` est le point où le Z0 de l’outil courant a été établi. La carte et cette référence partagent le même repère. Les mesures brutes restent immuables ; la normalisation est dérivée. Sur les frontières, utiliser une convention déterministe ; à l’extérieur de la grille, ne pas extrapoler ni rabattre le point sur le bord. Une cellule avec une mesure invalide est inutilisable.

### Segmentation et déplacements sûrs

Découper les arcs nominaux selon une tolérance de corde, puis les lignes aux frontières de cellules. À l’intérieur d’une cellule bilinéaire, la hauteur le long d’une droite est au plus quadratique : l’écart au milieu par rapport à l’interpolation linéaire permet de borner l’erreur de ce segment. Subdiviser jusqu’au respect de la tolérance Z et de la longueur maximale ; si les bornes de complexité sont atteintes, refuser la compensation plutôt que dégrader silencieusement la précision.

Le résultat compensé initial utilise G1, pas G2/G3 avec Z approximé. Vérifier les vitesses projetées sur Z, la longueur de ligne et le débit série après subdivision. Une grille très fine n’est pas un remède automatique aux flexions ou aux pertes de pas.

Les rapides ne sont pas « corrigés au dernier point » : établir un plan de retrait conservateur au-dessus de la surface et des obstacles déclarés, vérifier le trajet XY complet, puis plonger. Le bord de découpe peut être hors de la carte cuivre ; il doit être couvert par une carte valide ou traité par une stratégie séparée explicitement validée. Jamais d’extrapolation implicite.

## 7. Contrôleur GRBL et transport

La spécification du [protocole GRBL](https://github.com/gnea/grbl/blob/master/doc/markdown/interface.md) est la référence de comportement. Les règles suivantes sont les contraintes de conception ALE.

### États indépendants

Trois dimensions sont conservées séparément : état du transport, état firmware rapporté et état de la tâche ALE. Exemple de cycle de tâche :

```text
Déconnecté → Identification → Prêt → Exécution → Pause demandée → En pause
                                               ↑                    │
                                               └── reprise explicite┘
Tout état → Défaut / Liaison perdue → nouvelle qualification de session
Exécution → Vidange et vérification → Terminé
```

`Run`, `Hold`, `Idle`, `Alarm`, `Jog`, `Door`, etc. restent des états firmware ; « Prêt » est une décision ALE résultant des préconditions. Une autorisation UI périmée n’est pas suffisante : le contrôleur revérifie la politique au moment de l’écriture.

### Transport

`WebSerialTransport` fournit ouverture, lecture de fragments d’octets, écriture ordonnée et fermeture. `SimulatedTransport` fournit le même contrat avec latences et défauts injectables. Pas de sélection automatique du premier port autorisé ; la sélection nécessite un geste explicite. Un verrou par origine/onglet, lorsque disponible, et l’exclusivité du port limitent les doubles propriétaires.

Une seule boucle de lecture reconstitue les lignes malgré les fragments, CR/LF multiples et messages groupés. La taille d’un message et la durée sans progrès sont bornées. Une seule pompe d’écriture arbitre commandes normales et commandes temps réel. Les octets temps réel étendus sont écrits en `Uint8Array` brut : encodage UTF-8 d’un caractère `0x85` interdit.

Les demandes d’ouverture et permissions restent dans le contexte requis par le navigateur. Un worker série distinct peut être évalué en P4 si l’API et le navigateur le permettent ; le worker CAM ne doit jamais héberger aussi le contrôle série. Même avec workers, un navigateur n’est pas un système temps réel.

### Identification et coordonnées

Avant toute commande de mouvement, recueillir bannière, informations de build, paramètres et état, selon le profil détecté. Les requêtes en lecture `$I`, `$$`, `$G`, `$#`, `$N` et `?` seront utilisées seulement aux phases matérielles autorisées. Ne pas envoyer de reset pour « faciliter » la détection : ouvrir le port peut déjà provoquer un reset électrique sur certaines cartes.

État et coordonnées portent un horodatage. `WCO` est mis en cache uniquement dans la même époque de session ; après reset, origine changée ou perte de référence, attendre des données fraîches. `WPos = MPos − WCO`. Une enveloppe de travail ne peut pas être vérifiée contre des coordonnées machine dont la référence physique est inconnue.

Le réglage d’origine initial proposé utilise une action **explicite** G92 volatile, après lecture du mode et des offsets, puis vérification du résultat. Il est invalidé au reset et ne doit pas masquer un ancien offset de longueur outil. Les G10 L2/L20 persistants sont exclus de la voie automatique. La sortie du mode `$C` réinitialisant le contrôleur, elle invalide notamment une origine volatile : pas de `$C` caché après la préparation du travail.

### Streaming et buffers

Deux modes seront implémentés progressivement :

1. **Envoi–réponse :** une ligne puis attente de `ok` ou `error`. Mode initial, commandes de service et cycles de palpage.
2. **Comptage d’octets :** réservé au profil qualifié et aux programmes générés/validés, pour éviter l’affamement du planificateur sur les nombreux segments compensés.

Chaque ligne est normalisée en ASCII, sans commentaire non ASCII, et terminée par un seul LF. Sa taille est le nombre d’octets réellement écrits, LF compris. Conserver une FIFO `{lineId, byteLength, sessionEpoch}`. La somme des tailles en attente plus la prochaine ligne doit rester dans le budget RX sûr du profil. Pour un AVR à buffer nominal 128 octets vérifié, proposer 127 octets utilisables ; ne pas transposer cette valeur aux clones ou autres firmwares. Contrôler séparément la limite du parseur de ligne, hors terminateur, selon le profil.

Un `ok` ou `error:n` retire exactement la tête correspondante ; ni `<status>`, ni `[PRB]`, ni `[MSG]`, ni `ALARM` ne libèrent arbitrairement des octets. Un acquittement sans tête, une bannière de reset ou une erreur d’écriture rendent la session incohérente et bloquent l’envoi. En cas d’`error`, le retrait comptable n’autorise pas la ligne suivante : la tâche passe immédiatement en défaut.

Réserver la ligne dans la FIFO avant l’écriture asynchrone pour ne pas perdre un acquittement rapide. Une écriture rejetée peut avoir été partiellement transmise : ne pas rejouer, ne pas simplement retirer la réservation et continuer. La session doit être requalifiée. Les timeouts de progression prennent en compte les commandes longues connues ; pas de timeout universel court sur G38.2 ou une temporisation.

Les requêtes et commandes manuelles normales partagent l’ordonnanceur et sont bloquées pendant un job, sauf séquences prévues. Les commandes temps réel ne consomment pas le budget des lignes mais passent par la pompe prioritaire. Le champ `Bf` est une observation supplémentaire, jamais un second mécanisme contradictoire qui remettrait la FIFO à zéro.

Les lignes acquittées sont acceptées/traitées par GRBL, pas nécessairement physiquement terminées. La fin exige FIFO vide, totalité du programme acquittée, confirmation Idle reçue après les derniers acquittements et arrêt de broche commandé/acquitté. La rotation effective reste une vérification physique en l’absence de capteur.

### Pause, interruption et défauts

La pause suspend l’alimentation normale de la FIFO et demande le hold temps réel ; afficher « pause demandée » tant que l’état ne confirme pas la fin de décélération. La broche peut continuer à tourner. Reprise uniquement sur action explicite, session inchangée et état autorisé.

L’interruption abandonne la tâche côté hôte ; si le transport fonctionne, demander le hold. La politique de purge/reset du contrôleur est spécifique au profil et au scénario qualifié, avec invalidation de référence et attention aux blocs de démarrage. Aucune procédure générique ne promet qu’un `M5` mis en queue arrêtera immédiatement la broche. En situation dangereuse, arrêt physique indépendant.

Déconnexion ou crash : données affichées périmées, tâche non terminée, autorisations invalidées et message d’action physique. GRBL peut poursuivre son buffer ; ni `close()` ni une reconnexion ne constitue une annulation. Pas de reprise automatique au dernier `ok`.

## 8. Stockage, reproductibilité et distribution

IndexedDB contient projets, sources, outils, cartes et rapports, dans des transactions versionnées. Les programmes dérivés sont liés à leurs empreintes et peuvent être recalculés. Export initial proposé : fichier JSON versionné contenant sources et réglages ; une archive plus compacte pourra être ajoutée ensuite. Valider taille, schéma et nombres à l’import. Une version future inconnue est refusée, jamais réinterprétée silencieusement.

Une reprise d’application restaure le projet, pas l’autorisation de mouvement, la connexion ou la validité physique d’une carte. Les mesures historiques restent consultables mais doivent être requalifiées pour une nouvelle session. Ne pas stocker de permission CNC comme un simple booléen persistant.

Le build contient JS/CSS, workers, polices/icônes locales et éventuel WASM. HTTPS chez Hostinger est une cible de distribution statique ; la compatibilité du plan réel et des en-têtes sera vérifiée au déploiement, sans accès au compte à cette phase. Préférer une application sur une page ou un routage hash afin d’éviter une réécriture serveur obligatoire. Paramétrer `base` pour un sous-répertoire.

Le cache hors ligne est versionné et vérifié. Aucune activation de nouvelle version, recharge automatique ou remplacement d’assets pendant une connexion ou un job. Pas de commande série dans un service worker. Contrôler les requêtes réseau au test d’autonomie ; le fonctionnement hors ligne doit être démontré, pas déduit de l’absence de backend.

Sources Web : [Web Serial, Chrome](https://developer.chrome.com/docs/capabilities/serial/), [disponibilité et contexte sécurisé](https://developer.mozilla.org/en-US/docs/Web/API/Web_Serial_API), [Vite statique](https://vite.dev/guide/static-deploy.html). Les essais réels restent définis séparément dans [TEST_PLAN.md](TEST_PLAN.md).
