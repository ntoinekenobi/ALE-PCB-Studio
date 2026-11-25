# Rapport de validation logicielle P3

25 novembre 2026 — branche `codex/p3-gcode-qualification`.

## Décision et périmètre

P2 a été validée explicitement puis figée au commit `c43259dd094842f208bb16bcad8f425a4c73e0d8`, tag `alp-p2-validated`, avant le démarrage de P3. P3 livre une qualification autonome du G-Code, son import et sa simulation, des profils CNC 3018 persistants et une architecture GRBL **strictement virtuelle**. Elle ne livre aucun transport Web Serial, accès USB, mouvement, broche, palpage ou écriture EEPROM réels.

La qualification logicielle P3 est réussie dans son périmètre. Elle ne valide ni une CNC, ni son firmware, ni les valeurs du profil générique, ni l’usinage d’un PCB.

## Livraisons

- analyseur indépendant dans `src/gcode/analyzer.ts`, sans import du CAM, de TraceMill ou de Clipper2 ;
- interprétation modale de G0/G1/G2/G3, G17, G20/G21, G90/G91, G94, G54–G59, G4, M3/M4/M5, M2/M30, F/S et commentaires ;
- refus explicite des commandes inconnues, cycles fixes, macros, plans non pris en charge et arcs incohérents ;
- import externe `.nc`, `.gcode`, `.tap`, `.ngc` sans réécriture du texte source ;
- simulation depuis le texte G-Code réellement analysé, avec ligne, position XYZ, broche, profondeur, matière nominale retirée et estimation de temps ;
- contrôle des limites machine, du brut et des zones interdites dilatées du rayon outil ;
- profils machine éditables, duplicables et persistés dans IndexedDB ;
- `GrblTransport` abstrait et unique implémentation `VirtualGrblTransport` ;
- streaming simulé avec buffer RX compté en octets, fragments, FIFO `ok`, `error`, `ALARM`, déconnexion, reset, pause et reprise explicite ;
- préparation pure de carte de hauteur synthétique, avec interpolation bilinéaire sans extrapolation et invalidation par empreinte ;
- interface Machine marquée en permanence « MACHINE VIRTUELLE ».
- profil distinct **ALE CNC 3018** : fins de course absentes, homing indisponible, XY manuels, sonde Z présente et plaque 0,80 mm ; toute autre valeur matérielle reste `null` ;
- jog virtuel avec pas prédéfinis/personnalisé, vitesse, zéros individuels/XY, annulation et retour XY0 après dégagement ;
- modèles purs pour les modes plaque/cuivre direct, correction de l’épaisseur, répétabilité et grille évitant les zones interdites.

La vue 3D n’est pas livrée : sans modèle volumique qualifié du brut, des outils et des attaches, elle donnerait une précision trompeuse. La vue 2D expose clairement son modèle nominal.

## Résultats reproductibles

| Vérification | Résultat |
| --- | --- |
| TypeScript et frontières | réussi ; 26 fichiers TraceMill amont byte-identiques ; aucun import série/Electron |
| Tests logiciels | **90/90** : 39 ALP-0B, 25 P1, 9 P2, 17 P3 |
| Scénarios navigateur production | **24/24** |
| Scénarios navigateur développement | **24/24** |
| Build Vite statique | réussi |
| Dépendances et lockfile depuis P2 | inchangés |
| Six programmes P2 relus | 6/6 sans erreur bloquante |
| Scénarios GRBL virtuels | 6/6 conformes, dont erreurs et pertes sans reprise automatique |

Les mesures par programme sont dans [reports/P3_GCODE_RESULTS.md](reports/P3_GCODE_RESULTS.md). Les défauts injectés sont dans [reports/P3_FAILURE_SCENARIOS.md](reports/P3_FAILURE_SCENARIOS.md), et les données brutes dans [reports/p3/results.json](reports/p3/results.json).

## Contrôles significatifs

Les six fichiers produits par le lot P2 sont analysés depuis leur texte final : isolation, quatre groupes de perçage et découpe. Les bornes Z, longueurs, segments et temps théoriques sont recalculés par le nouvel analyseur. Le corpus externe couvre arcs I/J et R, pouces et relatif, puis un cycle G81 refusé avec diagnostics visibles.

Le contrôleur virtuel confirme que le nombre d’octets en vol ne dépasse pas le buffer, qu’un `ok` libère une seule ligne FIFO et qu’une entrée fragmentée est réassemblée. `error`, `ALARM`, reset et déconnexion imposent un rechargement ; aucune reconnexion ne reprend un ancien job. Les jogs et origines restent des intentions virtuelles.

La carte de hauteur P3 est un type de données synthétique. Elle refuse les cellules incomplètes et toute extrapolation ; son empreinte est invalidée si projet, repère ou outil change. Aucun G38.2 n’est émis.

La spécification matérielle complémentaire est intégrée sans inventer les courses ou réglages. Le calcul synthétique distingue plaque 0,80 mm et cuivre direct 0 mm, produit min/max/moyenne/écart-type/étendue et planifie une grille avec points bloqués. Il ne simule ni continuité électrique ni résultat `[PRB]` réel.

## Limites et éléments non prouvés

- Le profil CNC 3018 générique est indicatif : courses, limites, avances, accélération, broche, baud et buffer ne sont pas des mesures de notre machine.
- Le profil ALE CNC 3018 contient des champs inconnus explicites ; ils devront être renseignés uniquement à partir du futur diagnostic P4 en lecture seule.
- G54–G59 sont suivis, mais leurs offsets inconnus sont simulés à zéro avec avertissement.
- Le temps ignore accélération réelle, planner GRBL, latence USB, arrêts aux angles, faux-rond et flexion.
- La matière retirée utilise le diamètre nominal de l’outil ; elle ne prédit pas l’état de surface ni la gravure réelle.
- Le simulateur virtuel n’est pas un émulateur électromécanique ni une preuve du firmware GRBL présent.
- Aucun test Windows/Edge, Safari, Firefox ou matériel n’a été exécuté.
- Le sous-ensemble G-Code est volontairement plus étroit que les possibilités de GRBL.

La liste complète est dans [LIMITATIONS.md](LIMITATIONS.md), le contrat G-Code dans [GCODE_VALIDATION.md](GCODE_VALIDATION.md), le protocole dans [GRBL_PROTOCOL.md](GRBL_PROTOCOL.md) et les profils dans [MACHINE_PROFILES.md](MACHINE_PROFILES.md).

## Reproduction locale

```sh
cd "/Volumes/BigDocs/Developper/codex/ALE PCB Studio"
npm ci
npm run check
npm test -- --run
npm run build
npm run test:e2e
ALP_DEV_SERVER=1 npm run test:e2e
npm run report:p3
```

Lancer l’application avec `npm run dev`, ouvrir `http://127.0.0.1:5173/`, charger le coupon P2 puis choisir **Machine virtuelle**. Les fichiers externes peuvent être déposés dans le panneau Programmes G-Code.

## Porte de validation

P3 complétée est livrée pour revue. **P4 et P5 ne sont pas commencées.** Aucun code de connexion série réelle n’est présent. Attendre la validation explicite de P3 et une autorisation spécifique de première connexion ; une mission logicielle P4 ne vaut pas automatiquement autorisation d’essai matériel.
