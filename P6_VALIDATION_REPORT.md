# Rapport de validation P6

Date logicielle : 25 novembre 2026. Branche : `codex/p6-real-pcb-manufacturing`.

## Livré

- streaming USB réel avec fenêtre glissante limitée par le buffer RX GRBL ;
- progression séparant lignes envoyées, réponses `ok` et fin physique confirmée par l’état `Idle` ;
- pause `!`, reprise `~` seulement après pause normale, interruption sans reprise automatique ;
- invalidation de l’armement et des références après erreur, alarme, reset, déconnexion ou échec d’écriture USB ;
- commande manuelle M3/M5 avec confirmation du retrait des pinces et accès à la coupure physique ;
- sélection explicite du G-Code original ou compensé ;
- exécution réelle séparée de l’isolation, du perçage et de la découpe ;
- ordre de fabrication intégré : isolation, PTH, NPTH, découpe intérieure, découpe extérieure ;
- transformation, placement, contour et origine XY communs, sans recentrage des Excellon ;
- regroupement des trous par diamètre exact et sélection d’un outil par opération ;
- perçage direct ou par étapes en G0/G1, sans cycle fixe GRBL ;
- usage expérimental d’une fraise coupe au centre seulement après confirmation et diamètre exact ;
- changement manuel d’outil par M5 et dégagement Z uniquement, avec nouvelle référence Z sur une zone fixe protégée ;
- verrouillage de la découpe extérieure jusqu’à la fin des opérations précédentes ;
- parcours à vide avec broche neutralisée et décalage Z positif ;
- refus défensif des commandes `$`, G10, G28 et G30 dans un programme réel ;
- analyse des limites connues, de la plaque brute et des zones de fixation avant chargement.
- atelier unique avec panneau CNC compact, coordonnées, jogs, origines, palpage, Auto-Level, progression et lancement directement accessibles ;
- sélection automatique du G-Code compensé lorsque la carte Auto-Level et la compensation sont valides ;
- motif précis affiché lorsqu’un lancement est indisponible ;
- vérification rapide du périmètre sans rotation de broche, en complément du parcours à vide complet ;
- console, diagnostics détaillés, simulateur historique et exemples conservés dans des sections techniques repliées.
- exemples et simulateur historique entièrement absents de l’interface normale, accessibles seulement par l’URL développeur ;
- synchronisation de démarrage GRBL avant `$I`, avec attente du bandeau, interrogation d’état et nouvelle tentative bornée ;
- confirmation des dimensions de la plaque directement dans le panneau CNC, suivie d’un recalcul automatique ;
- suppression de l’ancien brut générique 100 × 80 × 1,6 mm : toute plaque réelle doit être renseignée explicitement ;
- exports `.nc` et ZIP de fabrication sans noms ni avertissements hérités des phases de simulation.
- Auto-Level ramené à une action d’atelier : marge intérieure et écart entre points, durée lisible, Z0, carte et compensation enchaînés automatiquement ;
- suppression des cases de qualification et du préréglage de test 20 × 20 mm ; les contrôles M5, PROBE, alarmes et déconnexion restent exécutés par le moteur GRBL.
- grille Auto-Level calculée dans la plaque réelle avec marge intérieure réglable, écart numérique entre points, total X × Y et durée lisible ; suppression des coordonnées min/max manuelles.
- lancement Auto-Level toujours accessible hors cartographie active : un clic expose le blocage exact sans mouvement au lieu de laisser un bouton grisé sans explication.
- fichier Gerber source conservé ; la marge translate le repère CNC commun à toutes les opérations. Avec 100 × 70 mm et 3 mm, le point source X3 Y3 devient X0 Y0 CNC, la grille couvre X0–94/Y0–64 et aucun palpage n’atteint le bord physique. Le cadre utile reste visible sur le PCB et les trajectoires sont superposées à la carte Auto-Level.
- compensation limitée aux trajectoires qui atteignent le cuivre : les rapides de sécurité hors grille restent inchangés, sans extrapolation Z.
- une compensation refusée conserve désormais la carte multipoint valide au lieu de la déclarer à tort incomplète.
- pourtour extérieur d’un plan de masse exclu de l’isolation lorsqu’il existe des parcours internes ; Gerber original et opération Edge.Cuts inchangés.

## Validation logicielle

- `npm run check` : réussi ; frontières du moteur et Web Serial intactes ;
- `npm test` : 136/136 ;
- `npm run build` : réussi ;
- Playwright production : 35/35 ;
- Playwright développement : 35/35.

Les tests P6 vérifient le relèvement Z et la neutralisation de broche, la confirmation de sécurité consolidée, le streaming réel mocké, l’état final `Idle`, M3/M5 et le désarmement sur erreur. Ils couvrent également T02 à Ø1,000 mm exact, le peck drilling sans G81/G83, le refus d’une substitution de diamètre, le dégagement d’outil sans commande XY et le verrouillage de la découpe extérieure. Un scénario navigateur part d’un projet vide, importe un Gerber utilisateur et parcourt toute la chaîne intégrée jusqu’au lancement mocké. Un autre contrôle le périmètre sans aucune commande M3/M4. Les tests utilisent exclusivement un port Web Serial simulé. Codex n’a contacté aucune CNC.

## Invariants de sécurité

Le programme original est conservé. Un parcours à vide n’est jamais produit en modifiant XY. Une réponse `ok` signifie seulement que GRBL a accepté la ligne ; ALE ne déclare le programme exécuté qu’après acceptation complète et retour `Idle`. Aucune alarme, erreur, perte USB ou interruption ne déclenche de reprise automatique. Aucune commande EEPROM, homing ou déverrouillage d’alarme n’est émise.

## Limites et porte de validation

- La CNC ne possédant pas de fins de course, les limites physiques inconnues ne peuvent pas être déduites du logiciel. Les limites renseignées dans le profil sont contrôlées, mais la validation visuelle du volume reste obligatoire.
- M5 est proposé en état `Idle`. Pendant une pause, la broche peut continuer : utiliser la coupure physique si son arrêt est nécessaire.
- Le temps restant n’est pas présenté comme une mesure : GRBL 1.1 ne fournit pas la ligne physiquement exécutée. La progression exacte disponible est envoyé/accepté/retour `Idle`.
- Le premier coupon, le faux-rond, les vitesses et la qualité de gravure ne sont pas encore validés matériellement.
- Le perçage avec T02 et la découpe réelle restent à qualifier physiquement par l’utilisateur ; leur réussite logicielle ne prouve ni la qualité du trou ni l’absence d’arrachement du cuivre.

P6 logicielle est prête pour le parcours à vide et le premier essai surveillé décrits dans [FIRST_REAL_ENGRAVING.md](FIRST_REAL_ENGRAVING.md). Attendre la validation physique de l’utilisateur avant P7.
