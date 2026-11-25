# Rapport de validation logicielle P5

25 novembre 2026 — branche `codex/p5-auto-level`.

## Décision et référence

P4 a été validée matériellement par l’utilisateur pour la connexion USB, les jogs XYZ, les origines, le palpage avec plaque acier de 0,80 mm et le palpage direct du cuivre. Le commit P4 `a4cd5c1cff2c422c25e63596081c10120a58c38f` est figé par le tag `alp-p4-validated`.

P5 est livrée logiciellement pour l’essai physique de cartographie. Codex n’a ouvert aucun port série réel et n’a exécuté aucun mouvement matériel. L’exécution réelle d’un programme d’usinage et la broche restent interdites jusqu’à la phase suivante.

## Livraisons

- panneau Auto-Level directement intégré à l’atelier ; assistant P4 retiré du parcours normal ;
- rectangle automatique depuis le programme ou manuel, espacements 2,5/5/10 mm et préréglage 20 × 20 mm / 5 mm / 25 points ;
- palpage direct cuivre prioritaire et plaque 0,80 mm conservée ;
- palpage Z0 contrôlé sans contact manuel, progression, interruption et remesure d’un point ;
- carte persistante avec points invalides, statistiques, vues 2D et 3D et amplification visuelle Z ;
- invalidation sur modification du projet, des origines ou perte de certitude physique ;
- compensation bilinéaire, segmentation réglable, conservation original/compensé et géométrie de pointe V ;
- seconde analyse indépendante P3 du G-Code compensé ;
- documentation [AUTO_LEVEL.md](AUTO_LEVEL.md), résultats bruts et exemples dans `reports/p5/`.

## Protections exercées

- aucune commande au branchement ; diagnostic et armement P4 inchangés ;
- état modal `M5` et entrée PROBE inactive vérifiés avant le premier contact ;
- toutes les recherches `G38.2` sont exécutées en `G91` : la recherche maximale est une course relative stricte et non une cible Z absolue ;
- après remontée, `G92` tient compte du dégagement afin que Z0 reste placé sur le cuivre ou sous la plaque de palpage ;
- la remontée doit être confirmée `Idle` avant de contrôler le retour inactif de PROBE : l’accusé `ok` seul n’est pas traité comme une fin de mouvement ;
- grille refusée sans palpage Z0 de référence, avec point interdit, hors brut déclaré ou hors limites de profil connues ;
- aucun `G92` pendant la carte ; les origines P4 restent sous contrôle explicite ;
- arrêt sur échec de contact, erreur, alarme ou perte USB ; aucune reprise automatique ;
- extrapolation, point manquant, carte invalidée, outil/empreinte différents et déformation supérieure à 2 mm bloqués ;
- aucune écriture EEPROM, homing, démarrage de broche ou streaming réel de programme.

## Résultats reproductibles

| Vérification | Résultat |
| --- | ---: |
| Tests logiciels | 114 réussis |
| Dont contrôles P5 | 9 réussis |
| Scénarios navigateur production | 29 réussis |
| Scénarios navigateur développement | 29 réussis |
| Cartographie navigateur simulée | 25/25 points |
| Analyse de l’exemple compensé | 0 erreur |
| Dépendances et lockfile | inchangés depuis P4 |
| Modules TraceMill | 26 fichiers byte-identiques |

Commandes exécutées :

```sh
npm run check
npm test
npm run build
npm run test:e2e
ALP_DEV_SERVER=1 npm run test:e2e
npm run report:p5
```

Preuves : [résultats automatisés](reports/P5_TEST_RESULTS.md), [données JSON](reports/p5/results.json), [capture Auto-Level](reports/P5-auto-level.png), [original exemple](reports/p5/example-original.nc) et [compensé exemple](reports/p5/example-compensated.nc).

## Limitations et validation attendue

La cartographie physique P5 reste à effectuer par l’utilisateur. Les tests navigateur utilisent un faux port Web Serial et une surface constante. Ils ne prouvent ni répétabilité, ni bruit électrique, ni course disponible, ni flexion, ni qualité de gravure.

Le premier essai autorisé est la grille 20 × 20 mm / 5 mm / 25 points décrite dans [AUTO_LEVEL.md](AUTO_LEVEL.md). Après l’essai, fournir les valeurs et observations ; ne pas exécuter le G-Code compensé. P3/P4 ne sont pas recommencées et P6 ne doit pas débuter avant validation explicite de P5.
