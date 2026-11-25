# Architecture du protocole GRBL — P3/P4

25 novembre 2026. Le transport virtuel P3 reste inchangé. P4 ajoute un transport Web Serial isolé, ouvert uniquement par le clic utilisateur et sans commande automatique. La conception et les gardes réelles sont détaillées dans [GRBL_REAL_TRANSPORT.md](GRBL_REAL_TRANSPORT.md).

## Frontières

```mermaid
flowchart LR
  UI[Interface Machine] --> S[GrblSession]
  S --> T[Interface GrblTransport]
  T --> V[VirtualGrblTransport P3]
  T --> W[WebSerialTransport P4]
  V --> RX[Fragments, ok, error, ALARM, états]
  RX --> S
```

`GrblTransport` expose connexion, déconnexion, ligne, commande temps réel et abonnement aux événements. Ses types sont `virtual` et `web-serial`. Seul `src/grbl/web-serial.ts` touche l’API navigateur ; le contrôle de frontières interdit cet accès ailleurs.

## Session et buffer

`GrblSession` retire seulement commentaires et lignes vides pour le streaming virtuel. Le texte d’analyse original reste inchangé. Une ligne consomme sa longueur UTF-8 plus le retour ligne. La session n’envoie que si la somme des lignes non acquittées reste inférieure ou égale au buffer déclaré. Chaque `ok` libère exactement la première ligne FIFO ; `error:n` ou `ALARM:n` gèle et vide la file à envoyer.

États hôte : `Disconnected`, `Connecting`, `Idle`, `Run`, `Hold`, `Alarm`, `Error`, `Interrupted`. Les rapports `<…|MPos:…|WPos:…>` actualisent les coordonnées machine et travail. La réception assemble les données fragmentées avant de typer les lignes.

## Commandes temps réel simulées

| Commande | Effet virtuel | Limite |
| --- | --- | --- |
| `?` | Rapport d’état | Lecture simulée |
| `!` | Run → Hold | N’est pas un arrêt d’urgence |
| `~` | Hold → Run | Action explicite seulement |
| annulation jog `0x85` | Jog → Idle virtuel ou demande d’annulation réelle | Pas un arrêt d’urgence |
| reset `0x18` conceptuel | Bannière, file invalidée | Rechargement obligatoire |

Les jogs utilisent `$J=G91 G21 …` dans les deux modes. En réel, diagnostic GRBL 1.1, armement et sérialisation sont obligatoires. Les origines utilisent G92 sans EEPROM. Le retour origine réel et `$H` sont désactivés pour la machine sans fins de course.

## Diagnostic P4 prévu, non implémenté

La première connexion réelle, après autorisation spécifique, sera limitée à `$I`, `$$`, `$G`, `$#`, `$N` et `?`. L’ouverture du port peut provoquer un reset : aucune origine ou position machine ne sera réputée fiable après connexion. Les résultats alimenteront les champs actuellement `null` du profil ALE CNC 3018. Aucune commande d’écriture EEPROM ne fait partie de ce diagnostic.

## Défaillances

Le simulateur injecte délai, fragmentation, `error`, `ALARM` et déconnexion sur une ligne donnée. Après reset, déconnexion, erreur, alarme ou interruption, `requiresReload` est vrai et la reprise automatique est interdite. Une reconnexion n’autorise pas implicitement l’ancien programme.

L’interruption logicielle demande d’abord un hold virtuel puis abandonne les files côté hôte. Elle ne prétend pas purger instantanément un contrôleur réel. Le journal distingue TX, RX et événements système. Résultats : [reports/P3_FAILURE_SCENARIOS.md](reports/P3_FAILURE_SCENARIOS.md).

## Écritures persistantes

Le contrôleur virtuel refuse `$n=…`, `$RST`, `$Nn=…` et G10. L’interface réelle n’expose aucune fonction d’écriture EEPROM. Le diagnostic réel utilise une liste blanche fermée ; les commandes de mouvement sont construites par des méthodes typées, jamais par une console libre.

## Ce que le simulateur ne prouve pas

- taille du buffer, fragmentation, débit ou firmware de notre carte physique ;
- comportement des blocs de démarrage au reset ;
- cinématique, limites, offsets, broche ou arrêt réel ;
- sécurité d’une perte USB ou d’un navigateur fermé ;
- conformité de Web Serial sur macOS ou Windows.

Toute implémentation réelle exige une nouvelle mission, une revue de cette frontière et les portes de [CNC_SAFETY.md](CNC_SAFETY.md).
