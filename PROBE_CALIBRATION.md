# Calibration du palpage Z — P4C

P4 permet un palpage ponctuel et une mesure répétée au même point ; ces fonctions ont été validées matériellement par l’utilisateur. P5 ajoute la cartographie multipoint selon [AUTO_LEVEL.md](AUTO_LEVEL.md). Le présent document reste la référence pour la répétabilité au même point.

## Conditions obligatoires

- firmware GRBL 1.1 identifié par le diagnostic ;
- état modal `$G` contenant `M5` juste avant `G38.2` ;
- machine réelle armée, position dégagée et broche arrêtée ;
- entrée PROBE inactive avant la descente, active au contact, puis inactive après remontée ;
- distance et vitesse de recherche volontairement faibles ;
- possibilité de couper physiquement l’alimentation.

## Plaque métallique

L’épaisseur par défaut est **0,80 mm** et reste modifiable après mesure au micromètre ou au pied à coulisse. Après un `[PRB:x,y,z:1]` réussi, l’application remonte en relatif, vérifie le relâchement de PROBE, puis définit temporairement `G92 Z0.800`. Un double palpage peut refaire un contact à vitesse réduite avant cette compensation finale.

Si aucun contact n’est trouvé, si `[PRB:…:1]` manque, si la sonde est déjà active ou reste active, aucune origine Z n’est créée. Un `ALARM` n’est jamais déverrouillé automatiquement.

## Cuivre direct

Le cuivre direct emploie une épaisseur de contact de **0,00 mm**. Il exige une confirmation expérimentale supplémentaire. Risques : rayure du cuivre, faux contact, oxydation, pince mal placée ou pointe non conductrice. Qualifier d’abord la plaque.

## Répétabilité

Le mode répétition affiche chaque Z de surface, minimum, maximum, moyenne, écart-type population et étendue maximale. Effectuer au moins cinq mesures sans déplacer la plaque ni l’outil. La livraison logicielle ne fixe pas de seuil d’acceptation matériel : consigner les valeurs obtenues avant de décider avec l’utilisateur.

Après tout palpage, **retirer les deux pinces crocodiles avant une future utilisation de la broche**.
