# Architecture du protocole GRBL — P3

25 novembre 2026. P3 implémente uniquement un transport virtuel. Aucun appel Web Serial, aucune demande de permission navigateur et aucun accès USB/série ne sont présents.

## Frontières

```mermaid
flowchart LR
  UI[Interface Machine] --> S[GrblSession]
  S --> T[Interface GrblTransport]
  T --> V[VirtualGrblTransport P3]
  T -. phase future autorisée .-> W[Web Serial non implémenté]
  V --> RX[Fragments, ok, error, ALARM, états]
  RX --> S
```

`GrblTransport` expose connexion, déconnexion, ligne, commande temps réel et abonnement aux événements. Son type P3 est littéralement `virtual`. Le commentaire de frontière réserve une implémentation réelle future, sans code dormant capable d’ouvrir un port.

## Session et buffer

`GrblSession` retire seulement commentaires et lignes vides pour le streaming virtuel. Le texte d’analyse original reste inchangé. Une ligne consomme sa longueur UTF-8 plus le retour ligne. La session n’envoie que si la somme des lignes non acquittées reste inférieure ou égale au buffer déclaré. Chaque `ok` libère exactement la première ligne FIFO ; `error:n` ou `ALARM:n` gèle et vide la file à envoyer.

États hôte : `Disconnected`, `Connecting`, `Idle`, `Run`, `Hold`, `Alarm`, `Error`, `Interrupted`. Les rapports `<…|MPos:…|WPos:…>` actualisent les coordonnées machine et travail. La réception assemble les données fragmentées avant de typer les lignes.

## Commandes temps réel simulées

| Commande | Effet virtuel | Limite |
| --- | --- | --- |
| `?` | Rapport d’état | Lecture simulée |
| `!` | Run → Hold | N’est pas un arrêt d’urgence |
| `~` | Hold → Run | Action explicite seulement |
| annulation jog `0x85` conceptuelle | Jog → Idle virtuel | Aucun octet réel émis en P3 |
| reset `0x18` conceptuel | Bannière, file invalidée | Rechargement obligatoire |

Les jogs utilisent une intention `$J=G91 G21 …` dans le simulateur. L’origine virtuelle utilise G92. Le retour origine dégage d’abord Z, puis rejoint XY0 dans le repère de travail ; il exige une confirmation manuelle de position. `$H` est refusé pour le profil ALE sans fins de course. Aucun de ces textes ne peut sortir du transport virtuel en P3.

## Diagnostic P4 prévu, non implémenté

La première connexion réelle, après autorisation spécifique, sera limitée à `$I`, `$$`, `$G`, `$#`, `$N` et `?`. L’ouverture du port peut provoquer un reset : aucune origine ou position machine ne sera réputée fiable après connexion. Les résultats alimenteront les champs actuellement `null` du profil ALE CNC 3018. Aucune commande d’écriture EEPROM ne fait partie de ce diagnostic.

## Défaillances

Le simulateur injecte délai, fragmentation, `error`, `ALARM` et déconnexion sur une ligne donnée. Après reset, déconnexion, erreur, alarme ou interruption, `requiresReload` est vrai et la reprise automatique est interdite. Une reconnexion n’autorise pas implicitement l’ancien programme.

L’interruption logicielle demande d’abord un hold virtuel puis abandonne les files côté hôte. Elle ne prétend pas purger instantanément un contrôleur réel. Le journal distingue TX, RX et événements système. Résultats : [reports/P3_FAILURE_SCENARIOS.md](reports/P3_FAILURE_SCENARIOS.md).

## Écritures persistantes

Le contrôleur virtuel refuse `$n=…`, `$RST`, `$Nn=…` et G10. L’application ne possède aucune fonction d’écriture EEPROM. Une future phase réelle devra appliquer un filtre sémantique avant le transport, mais P3 ne peut servir de preuve de son efficacité matérielle.

## Ce que le simulateur ne prouve pas

- taille du buffer, fragmentation, débit ou firmware de notre carte physique ;
- comportement des blocs de démarrage au reset ;
- cinématique, limites, offsets, broche ou arrêt réel ;
- sécurité d’une perte USB ou d’un navigateur fermé ;
- conformité de Web Serial sur macOS ou Windows.

Toute implémentation réelle exige une nouvelle mission, une revue de cette frontière et les portes de [CNC_SAFETY.md](CNC_SAFETY.md).
