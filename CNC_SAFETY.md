# Sécurité CNC et règles de fonctionnement

> Mise à jour P5, 25/11/2026 : la connexion, les jogs, les origines et les deux modes de palpage P4 ont été validés matériellement par l’utilisateur. La cartographie et la compensation P5 sont livrées logiciellement ; Codex n’a connecté aucune CNC réelle. Procédure : [AUTO_LEVEL.md](AUTO_LEVEL.md).


24 novembre 2026 — exigences de conception et protocole de qualification futur. **Aucune étape matérielle ci-dessous n’a été exécutée en phase 0.** Les commandes citées servent à spécifier le logiciel ; ce document n’est pas un programme à envoyer à la CNC.

## 1. Limites fondamentales

Une CNC peut continuer ses mouvements déjà reçus si le câble USB est retiré, si le navigateur se ferme ou si le poste se met en veille. Le moteur de rendu, la simulation, les confirmations de l’interface et la fermeture du port ne peuvent pas assurer un arrêt physique.

L’opérateur reste présent pendant l’exécution, avec un moyen d’arrêt indépendant capable de mettre les actionneurs dans un état sûr selon le câblage réel. Une coupure mal conçue peut elle-même entraîner une chute d’axe ou laisser la broche alimentée ; le comportement de cette machine doit être identifié avant utilisation.

Une réponse `ok` signifie que le contrôleur a accepté/traité une ligne selon son protocole ; elle ne démontre ni la fin du mouvement, ni une position physique exacte, ni une gravure réussie. Sans capteur, une consigne de broche à zéro ne mesure pas la rotation.

## 2. Invariants de sécurité du logiciel

| ID | Invariant obligatoire | Vérification |
| --- | --- | --- |
| SAFE-01 | Aucun accès matériel en mode simulation ; aucune commande réelle durant P0 | Transport séparé et tests d’absence d’ouverture/écriture |
| SAFE-02 | Aucun mouvement avant identité, état et repères suffisamment établis | Contrôle au moment de l’écriture, pas seulement dans le bouton |
| SAFE-03 | Une seule opération possède le port : job, jog, palpage ou service | Exclusion mutuelle et file centrale |
| SAFE-04 | Aucune écriture EEPROM automatique | Filtre sémantique à l’entrée de toute commande, y compris console et programmes |
| SAFE-05 | Toute incertitude numérique/format affectant la trajectoire bloque l’exécution | Diagnostics bloquants, valeurs finies, limites vérifiées |
| SAFE-06 | Palpage interdit tant que broche en rotation ou arrêt non confirmé | Interlock logique et confirmation physique opérateur ; capteur si disponible |
| SAFE-07 | Timeout, ALARM, ERROR, reset ou perte de transport invalide les autorisations concernées | Pas de retransmission/reprise automatique |
| SAFE-08 | Les références changées invalident les artefacts dépendants | Empreinte outil/repère/carte/projet vérifiée avant lancement |
| SAFE-09 | Limites vérifiées sur les mouvements finaux, compensés et arrondis | Trajets complets, volume outil et obstacles déclarés |
| SAFE-10 | Pause et arrêt logiciel ne sont pas présentés comme arrêt d’urgence matériel | États distincts et message d’action physique si liaison perdue |
| SAFE-11 | Un changement d’outil interdit la reprise tant que le nouveau Z0 n’est pas qualifié | Programmes par outil et séquence dédiée |
| SAFE-12 | La restauration d’un projet ne restaure jamais une autorisation matérielle | Session éphémère, cartes historiques non automatiquement actives |

## 3. Commandes : lecture, mouvement et persistance

La [documentation des commandes GRBL](https://github.com/gnea/grbl/blob/master/doc/markdown/commands.md) et les [notes EEPROM](https://github.com/gnea/grbl/blob/master/doc/markdown/interface.md) fondent la classification. Elle doit être adaptée au firmware effectivement identifié.

| Classe | Exemples GRBL | Politique ALE proposée |
| --- | --- | --- |
| Lecture | `?`, `$$`, `$I`, `$G`, `$#`, `$N` | Aux phases matérielles autorisées ; les requêtes ligne passent par l’ordonnanceur |
| Mouvement / énergie | G0/G1, G38.2, `$J=…`, M3/M5 | Action explicite, état autorisé, course et contexte validés ; `$H` interdit sur ALE CNC 3018 sans fins de course |
| Reprise / déverrouillage | `~`, `$X` | Jamais automatiques après faute ; `$X` n’établit pas une référence physique |
| Reset / mode de vérification | octet `0x18`, `$C` | Pas d’usage caché ; reset et sortie de `$C` peuvent invalider l’origine et déclencher des comportements de démarrage |
| Origine volatile | G92 et suppression de ses offsets | Action explicite contrôlée ; vérifier mode, offsets et résultat ; requalifier après reset |
| Écriture persistante | `$n=…`, `$I=…`, `$Nn=…`, `$RST=…`, G10 L2/L20, G28.1, G30.1 | Interdites à l’automatisation et aux programmes générés ; éventuelle configuration manuelle ultérieure séparée |

Le filtre analyse la sémantique des commandes ; une simple recherche de sous-chaînes ne suffit pas. Une commande inconnue est refusée dans le profil usinable. Aucun paramètre n’est modifié pour « faire fonctionner » une connexion, une broche ou un palpeur.

Lire `$N` ne les exécute pas, mais des blocs de démarrage déjà présents peuvent s’exécuter lors d’un reset. L’ouverture série peut provoquer ce reset sur certaines cartes : les premiers relevés se font en configuration physique maîtrisée, avec actionneurs inhibés lorsque nécessaire. Ne pas flasher le firmware ou inverser l’entrée du palpeur automatiquement.

## 4. Contrôle avant exécution

1. **Environnement :** machine stable, pièce et martyr fixés, brides identifiées, espace dégagé, éclairage et arrêt indépendant accessibles.
2. **Protection :** lunettes et protection adaptée aux projections, cheveux/vêtements tenus à l’écart ; gestion des poussières selon le substrat et les consignes du fabricant. Éviter toute intervention à proximité d’un outil tournant.
3. **Outil :** type, montage, serrage, longueur utile, état et dimensions vérifiés ; pas de valeurs de coupe héritées automatiquement d’un exemple.
4. **Machine :** sens et courses qualifiés, référence physique connue, profil firmware confirmé, état frais, mode d’unités et offsets relus.
5. **Projet :** face et miroir examinés, dimensions plausibles, unités résolues, contour fermé, opérations et ordre revus.
6. **Trajectoire :** zone balayée, Z de retrait, enveloppe finale et bridage compatibles ; toute inaccessibilité analysée.
7. **Compensation :** carte réelle complète, même pièce/bridage/face/repère, référence Z de l’outil courant, absence d’extrapolation.
8. **Lancement :** programme exact simulé et validé, empreinte inchangée, aucun job concurrent, opérateur prêt et commande de départ explicite.

Les limites de GRBL, si présentes, sont une protection supplémentaire. Elles ne remplacent pas les vérifications de parcours ; leur absence ne doit pas être cachée. Sur une machine sans référencement fiable, le logiciel ne doit pas prétendre certifier les limites machine : une procédure de mise en référence doit être décidée et qualifiée avant les jobs automatiques.

## 5. Jog, origine et broche

Pour GRBL 1.1 qualifié, utiliser la commande de jog dédiée avec unités, avance et distance explicites. Interdire le jog pendant le streaming ou le palpage. Borner chaque incrément ; la perte de focus ou le relâchement de commande demande l’annulation du jog. Ne pas alimenter une longue file de jogs continus qui survivrait à une interaction perdue. [Protocole de jogging GRBL](https://github.com/gnea/grbl/blob/master/doc/markdown/jogging.md).

Le bouton « mettre à zéro » modifie uniquement l’axe demandé dans un contexte vérifié. Les origines par G92 sont volatiles et doivent être recontrôlées après reset/reconnexion. Ne pas effectuer de G10 L20 implicite derrière un bouton présenté comme non persistant.

La broche possède une commande explicite et une plage de consigne issue du profil qualifié. Les paramètres `$30/$31/$32` sont lus, pas changés automatiquement. Le contrôle d’une broche en mode laser, une plage inconnue ou une alimentation manuelle non documentée bloque la procédure tant que le fonctionnement n’est pas compris.

## 6. Procédure de palpage et cartographie

**Préconditions :** broche physiquement immobile, source d’entraînement neutralisée si nécessaire, pince et câblage sécurisés, outil conducteur, contact testé, état machine Idle frais, offsets connus, course Z et avance validées.

Deux modes sont prévus : plaque d’acier de 0,80 mm, où le contact place la pointe à Z = +0,80 mm au-dessus de la surface de référence, et contact direct du cuivre avec épaisseur 0. Les deux ont été validés fonctionnellement par l’utilisateur en P4, sans mesure métrologique comparative de répétabilité. Dans les deux cas, le palpage Z0 contrôlé vérifie automatiquement l’entrée inactive, exige `[PRB:…:1]`, remonte puis vérifie le retour inactif ; `ok` seul ne prouve aucun contact.

Avant la grille, réaliser un palpage Z0 unitaire contrôlé. Le contact manuel outil-cuivre n’est pas demandé : il imposait un positionnement imprécis et ne validait pas la course réelle. Une broche annoncée arrêtée par GRBL mais encore en roue libre n’autorise pas le palpage. L’absence d’un champ d’état ne vaut pas confirmation d’arrêt.

Commencer par un point unique et une course minimale appropriée à la configuration réelle. Chaque recherche passe explicitement en coordonnées relatives (`G91`) avant `G38.2`, puis restaure `G90` après remontée. La limite de recherche est donc un plafond de déplacement depuis la position courante, pas une coordonnée absolue ni une profondeur de coupe. La choisir pour éviter tout contact mécanique dangereux en cas de fil rompu. Aucun chiffre universel de course/avance n’est prescrit par cette phase.

Pour chaque point de grille : vérifier accès et conductivité, retrait sûr, déplacement XY, entrée non déclenchée, commande G38.2, résultat `[PRB:…:1]` associé au cycle, puis retrait. Une entrée déjà déclenchée, un non-contact, une mesure hors plage ou un timeout arrête la séquence. Ne pas déverrouiller automatiquement une alarme pour continuer.

Après arrêt pour faute, pas de retrait automatique tant que position et cause ne sont pas établies. La reprise de grille est une nouvelle décision supervisée ; les mesures déjà prises restent conservées mais ne remplacent pas les points manquants.

Retirer la pince de contact et vérifier le dégagement des fils avant la rotation de la broche. Après changement d’outil, établir le nouveau Z0 sur une zone encore conductrice et relier cette référence à la carte. Le cuivre après isolation peut être électriquement discontinu.

## 7. Pause, interruption et incidents

| Événement | Réaction logiciel attendue | Limite / action opérateur |
| --- | --- | --- |
| Pause demandée | Suspendre nouveaux blocs, demander hold, attendre confirmation de fin de décélération | La broche peut continuer ; ne pas toucher la pièce/l’outil |
| Reprise | Action explicite après contrôle session/état/artefact | Interdite après déplacement manuel de pièce ou perte de référence |
| Interruption volontaire | Abandonner tâche hôte, hold si liaison présente, procédure d’arrêt du profil qualifié | Pas de promesse de purge instantanée ; contrôler l’arrêt physique |
| `error:n` | Geler l’envoi et signaler la ligne ; hold si possible | Des blocs déjà acceptés peuvent encore s’exécuter |
| `ALARM:n` | État défaut, aucune nouvelle opération ou déverrouillage automatique | Identifier cause, contrôler position et requalifier avant mouvement |
| Bannière de reset inattendue | Invalider FIFO, origine et session | Vérifier blocs de démarrage, état de la machine et référence |
| USB perdu / écriture échouée | Arrêter toutes nouvelles écritures, marquer position inconnue, conserver journal | La machine peut continuer ; utiliser l’arrêt physique si nécessaire |
| Veille, crash ou fermeture | Aucune reprise au redémarrage ; projet restaurable seulement | L’application ne peut plus protéger la machine pendant son absence |
| Carte périmée / NaN / dépassement | Refuser export usinable et lancement | Corriger les données puis régénérer et revoir |

`M5` envoyé dans une file normale peut attendre ; `!` demande un arrêt d’avance, pas un arrêt garanti de broche. Un reset logiciel n’est pas présenté comme universellement sûr. Un débranchement USB n’est jamais l’instruction d’arrêt d’urgence proposée.

Lors d’une suspension de fenêtre détectable, le logiciel peut demander un hold préventif, mais ne doit pas promettre de recevoir l’événement à temps. Le maintien d’éveil éventuel est une aide ergonomique, pas une fonction de sûreté. Empêcher les mises à jour/rechargements automatiques durant une session.

## 8. Requalification et preuves

Tout changement de firmware, carte, navigateur majeur, pilote USB, outil, montage de palpeur ou procédure d’origine réouvre les essais pertinents. Refaire systématiquement les contrôles de référence après perte de pas suspectée ou arrêt perturbant la position.

Conserver journaux TX/RX horodatés, version du profil, état de référence et empreinte du programme, sans affirmer que le journal prouve la position physique. Le rapport matériel doit contenir les mesures et observations opérateur séparément.

Les critères détaillés et scénarios de panne sont dans [TEST_PLAN.md](TEST_PLAN.md). Une case « simulation réussie » n’autorise jamais de cocher « essai matériel réussi ».

## 9. État des invariants après P5 logiciel

SAFE-01, SAFE-04, SAFE-05, SAFE-07, SAFE-09 et SAFE-10 disposent de preuves logicielles sur les chemins virtuel et Web Serial mocké : transport isolé, aucune commande automatique à l’ouverture, diagnostic en lecture seule, blocage des programmes réels, états distincts, sérialisation des jogs et absence de reprise automatique. Ces preuves ne qualifient pas le contrôleur physique, le câblage ou l’arrêt d’un mouvement déjà accepté par GRBL.

Pause, annulation de jog, interruption, fermeture du navigateur et reset restent accompagnés d’un avertissement : aucun n’est un arrêt d’urgence. Sans fins de course, `$H` est absent et les positions absolues sont invalidées après connexion, bannière, alarme, reset ou déconnexion. Aucun `$X` automatique n’est envoyé.

Le palpage simple impose M5 relu dans `$G`, entrée PROBE inactive avant descente, `[PRB:…:1]`, remontée et entrée inactive avant `G92 Z…`. Un défaut ne modifie pas l’origine Z. La plaque vaut 0,80 mm ; le cuivre direct 0 mm a été validé par l’utilisateur. Les pinces doivent être retirées avant toute future broche.

La carte P5 n’écrit aucun `G92`, s’arrête au premier défaut et devient invalide dès que les références physiques sont incertaines. L’extrapolation, une cellule incomplète et un outil différent sont bloqués. Depuis P6, le G-Code compensé d’isolation peut être exécuté après retrait confirmé des pinces, parcours à vide et confirmation finale. Une réponse `ok` n’est pas assimilée à une exécution : la fin exige le retour `Idle`.
