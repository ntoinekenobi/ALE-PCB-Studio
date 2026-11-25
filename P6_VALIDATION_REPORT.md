# Rapport de validation P6

Date logicielle : 25 novembre 2026. Branche : `codex/p6-real-pcb-manufacturing`.

## Livré

- streaming USB réel avec fenêtre glissante limitée par le buffer RX GRBL ;
- progression séparant lignes envoyées, réponses `ok` et fin physique confirmée par l’état `Idle` ;
- pause `!`, reprise `~` seulement après pause normale, interruption sans reprise automatique ;
- invalidation de l’armement et des références après erreur, alarme, reset, déconnexion ou échec d’écriture USB ;
- commande manuelle M3/M5 avec confirmation du retrait des pinces et accès à la coupure physique ;
- sélection explicite du G-Code original ou compensé ;
- exécution réelle limitée à l’opération d’isolation avec carte Auto-Level valide ;
- parcours à vide avec broche neutralisée et décalage Z positif ;
- refus défensif des commandes `$`, G10, G28 et G30 dans un programme réel ;
- analyse des limites connues, de la plaque brute et des zones de fixation avant chargement.

## Validation logicielle

- `npm run check` : réussi ; frontières du moteur et Web Serial intactes ;
- `npm test` : 127/127 ;
- `npm run build` : réussi ;
- Playwright production : 33/33 ;
- Playwright développement : 33/33.

Les tests P6 vérifient le relèvement Z et la neutralisation de broche, le refus des Z relatifs, la temporisation de stabilisation, les confirmations obligatoires, le streaming réel mocké, l’état final `Idle`, M3/M5 et le désarmement sur erreur. La non-régression couvre aussi l’import direct F.Cu/B.Cu, les miroirs horizontal et vertical, l’alignement cuivre/perçages/contour et les trois vues géométriques. Les tests navigateur utilisent exclusivement un port Web Serial simulé. Codex n’a contacté aucune CNC.

## Invariants de sécurité

Le programme original est conservé. Un parcours à vide n’est jamais produit en modifiant XY. Une réponse `ok` signifie seulement que GRBL a accepté la ligne ; ALE ne déclare le programme exécuté qu’après acceptation complète et retour `Idle`. Aucune alarme, erreur, perte USB ou interruption ne déclenche de reprise automatique. Aucune commande EEPROM, homing ou déverrouillage d’alarme n’est émise.

## Limites et porte de validation

- La CNC ne possédant pas de fins de course, les limites physiques inconnues ne peuvent pas être déduites du logiciel. Les limites renseignées dans le profil sont contrôlées, mais la validation visuelle du volume reste obligatoire.
- M5 est proposé en état `Idle`. Pendant une pause, la broche peut continuer : utiliser la coupure physique si son arrêt est nécessaire.
- Le temps restant n’est pas présenté comme une mesure : GRBL 1.1 ne fournit pas la ligne physiquement exécutée. La progression exacte disponible est envoyé/accepté/retour `Idle`.
- Le premier coupon, le faux-rond, les vitesses et la qualité de gravure ne sont pas encore validés matériellement.

P6 logicielle est prête pour le parcours à vide et le premier essai surveillé décrits dans [FIRST_REAL_ENGRAVING.md](FIRST_REAL_ENGRAVING.md). Attendre la validation physique de l’utilisateur avant P7.
