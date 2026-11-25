# Rapport de qualification logicielle P4

> Mise à jour du 25 novembre 2026 : l’utilisateur a ensuite validé matériellement la connexion USB GRBL, les jogs XYZ, les origines, le palpage avec plaque acier de 0,80 mm et le palpage direct du cuivre. P4 est figée au commit `a4cd5c1cff2c422c25e63596081c10120a58c38f`, tag `alp-p4-validated`.

25 novembre 2026 — branche `codex/p4-real-cnc-control`.

## Référence et décision

P3 est validée au commit `e48c8a6`, tag `alp-p3-validated`. P4A, P4B et P4C sont implémentées pour permettre à l’utilisateur d’effectuer lui-même la qualification physique depuis Chrome. Codex n’a ouvert aucun port série et aucune CNC réelle n’a été connectée pendant le développement.

La qualification **logicielle** P4 est réussie lorsque les suites indiquées ci-dessous sont vertes. La qualification physique reste à réaliser avec l’utilisateur. Aucun résultat P4 n’autorise l’exécution réelle d’un programme de fabrication ou le démarrage de la broche.

## Livraisons

- transport Web Serial isolé derrière `GrblTransport`, sélection de port sur geste utilisateur, débit configurable et fermeture propre ;
- réassemblage CR/LF, fragments, réponses asynchrones, délais et perte de connexion ;
- reset à l’ouverture détecté sans reset logiciel automatique ni déverrouillage ;
- diagnostic strictement limité à `$I`, `$$`, `$G`, `$#`, `$N`, `?`, exportable en JSON et texte ;
- profil persistant ALE CNC 3018 conservant les valeurs non vérifiées à `null` ;
- jogs `$J=` unitaires, pas 0,01/0,1/1/10/personnalisé, vitesse configurable, annulation `0x85` et sérialisation ;
- zéros X/Y/Z/XY par `G92`, sans écriture EEPROM ;
- retour origine réel, homing `$H`, programme réel, broche et reprise automatique absents ou bloqués ;
- palpage plaque 0,80 mm et cuivre direct 0 mm, contrôle M5/PROBE/`[PRB]`, remontée, double palpage et répétabilité ;
- assistant historique de première mise en service en neuf confirmations indépendantes, retiré du parcours normal après validation matérielle ;
- mode virtuel P3 intégralement conservé.

## Sécurité vérifiée par logiciel

Les mouvements réels sont inaccessibles avant connexion, diagnostic, identification GRBL 1.1, confirmation de zone libre et armement. Une seule commande incompatible peut être en cours. Reset, bannière, alarme ou déconnexion invalident l’armement et les références. Les courses configurées ne sont jamais présentées comme protections physiques.

Le palpage relit `$G` et exige `M5`, refuse une entrée déjà active, exige `[PRB:…:1]`, contrôle le relâchement après remontée et ne crée `G92 Z…` qu’après succès. L’interface rappelle le retrait des pinces.

## Qualification reproductible

| Vérification | Résultat |
| --- | --- |
| TypeScript et frontières | réussi ; Web Serial isolé ; 26 fichiers TraceMill byte-identiques |
| Tests logiciels | **104/104** |
| Scénarios navigateur production | **27/27** |
| Scénarios navigateur développement | **27/27** |
| Build Vite statique | réussi |
| Dépendances et lockfile depuis P3 | inchangés |
| Accès série physique par Codex | aucun |

Résultats bruts : [reports/p4/results.json](reports/p4/results.json) et [reports/P4_TEST_RESULTS.md](reports/P4_TEST_RESULTS.md).

```sh
cd "/Volumes/BigDocs/Developper/codex/ALE PCB Studio"
npm ci
npm run check
npm test -- --run
npm run build
npm run test:e2e
ALP_DEV_SERVER=1 npm run test:e2e
npm run report:p4
```

Les tests Web Serial utilisent exclusivement des mocks. Les captures représentent l’interface réelle alimentée par un faux contrôleur : [reports/P4-real-control.png](reports/P4-real-control.png).

## Non prouvé et arrêt de phase

- compatibilité du convertisseur USB, débit et firmware de la CNC réelle ;
- sens, courses, vitesses, accélérations et répétabilité mécaniques ;
- câblage et polarité réels de PROBE ;
- précision de la plaque de 0,80 mm et qualité du contact cuivre ;
- efficacité d’une pause ou fermeture de navigateur sur la machine physique.

Cette porte a été franchie par la validation matérielle déclarée par l’utilisateur. P5 a donc été autorisée sur une branche séparée. Le rapport automatisé historique ci-dessus reste volontairement daté de la livraison logicielle P4 et ne transforme pas les mocks en preuve matérielle.
