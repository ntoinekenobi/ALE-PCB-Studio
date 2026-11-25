# Première gravure réelle — P6

Cette procédure concerne uniquement l’isolation avec T01 `PJ1D30EVOMAX`. Elle ne valide ni le perçage ni la découpe. Le premier résultat physique reste à qualifier par l’utilisateur.

## Paramètres de départ expérimentaux

- pointe V-Cut 30°, pointe 0,10 mm ;
- profondeur 0,06 mm ; diamètre effectif théorique 0,1322 mm ;
- avance XY 100 mm/min ; plongée 30 mm/min ; une passe ;
- Auto-Level : grille 5 mm ;
- consigne de broche : valeur lue dans le G-Code et modifiable, à confronter aux limites `$30/$31` du contrôleur.

## Préparation

1. Démarrer l’application avec `npm run dev` dans Chrome ou Edge, puis importer le Gerber cuivre ou charger le coupon P2.
2. Garder uniquement l’opération **Isolation**, sélectionner T01 et contrôler les paramètres ci-dessus.
3. Déclarer la plaque brute, son origine et toutes les fixations comme zones interdites. Calculer, lire les diagnostics et simuler la trajectoire.
4. Ouvrir **Atelier CNC**, choisir **Machine réelle · Web Serial**, connecter l’USB, autoriser le diagnostic en lecture seule et vérifier GRBL 1.1, les vitesses et la broche. Aucune valeur EEPROM n’est écrite.
5. Confirmer la zone libre et armer les mouvements. Définir XY manuellement. Effectuer le palpage Z0 cuivre direct, puis la cartographie avec une grille de 5 mm.
6. Générer le G-Code compensé et sélectionner **Compensé Auto-Level**. Vérifier que l’analyse indépendante affiche zéro erreur.

## Parcours à vide obligatoire avant le premier essai

1. Retirer physiquement les deux pinces crocodiles et vérifier qu’aucune fixation ne dépasse dans le volume parcouru.
2. Cocher **Toutes les pinces crocodiles sont retirées** et **Coupure physique immédiatement accessible**.
3. Conserver au moins 2 mm de dégagement pour le premier parcours à vide.
4. Cliquer **Lancer le parcours à vide**, puis confirmer la boîte finale. ALE remplace M3/M4 par M5 et ajoute le dégagement à tous les Z absolus ; un programme comportant un Z relatif est refusé.
5. Observer tout le parcours. La progression distingue les lignes envoyées, acceptées, et la fin réellement confirmée seulement lorsque GRBL revient à `Idle`.

## Gravure

1. Revenir à `Idle`. Recontrôler Z0, la validité de la carte, l’outil, les fixations et le retrait des pinces.
2. Cocher l’autorisation explicite de rotation de broche. La coupure électrique physique doit rester immédiatement accessible.
3. Régler la stabilisation de broche (2 s par défaut). Facultatif : tester M3 puis M5 avec les boutons dédiés, outil dégagé au-dessus de la plaque.
4. Cliquer **Lancer la gravure réelle** et confirmer. Ne jamais laisser la CNC sans surveillance.
5. **Pause** envoie `!` et laisse généralement la broche en rotation. **Reprise** envoie `~` uniquement après une pause normale. **Interrompre** interdit toute reprise et impose diagnostic, références et rechargement. Une alarme, une erreur, un reset ou une déconnexion fait de même.

En cas de mouvement inattendu, utiliser la coupure physique : aucun bouton logiciel n’est un arrêt d’urgence.

## Après l’essai

Photographier le coupon, mesurer largeur d’isolation et profondeur apparente, noter la consigne de broche, le faux-rond, les bavures et toute alarme. Ne pas valider P6 tant que le parcours à vide et une gravure surveillée n’ont pas été jugés corrects.
