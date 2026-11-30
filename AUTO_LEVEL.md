# Auto-Level

Ce module facultatif transforme une grille de contacts Z en correction locale des trajectoires de gravure. Il est désactivé par défaut : un palpage Z simple permet de graver sans compensation.

## Utilisation dans l’atelier

1. Importer le Gerber, calculer la gravure, connecter la CNC et définir l’origine XY.
2. Ouvrir **Auto-Level** pour activer la compensation. La grille couvre uniquement le rectangle des trajectoires à graver. Edge.Cuts reste une référence géométrique du dessin ; il ne définit ni les fixations ni la zone de palpage et ne crée aucun parcours de gravure ou découpe.
3. Renseigner la largeur réellement réservée aux fixations dans la marge intérieure et l’écart entre les points. ALE affiche immédiatement X × Y, le nombre total de points et la durée estimée en minutes. Les boutons 5, 10 et 15 mm servent de raccourcis.
4. Laisser **Cuivre direct** ou choisir la plaque acier. Les vitesses et courses restent disponibles sous **Réglages avancés**.
5. Placer la pointe au-dessus du cuivre, dans la course de recherche, puis cliquer **Lancer l’Auto-Level**.
6. ALE vérifie l’état réel de la broche et de PROBE, établit Z0, mesure la grille et génère le G-Code compensé sans demander de confirmations intermédiaires.
7. Examiner la carte 2D/3D et l’écart de planéité. Un point peut être sélectionné et remesuré.
8. **Retirer les pinces crocodiles** avant toute rotation de broche.

Après une erreur, ALE arrête la mesure. Le bouton **Arrêter** reste disponible pendant le palpage et après son échec. Une perte de connexion ou une alarme de position invalide les références ; un simple échec de contact conserve le repère en attente de vérification. Il n’existe aucune reprise automatique.

## Zone, sécurité et références

- Le Gerber source n’est ni déplacé, ni redimensionné, ni réécrit. Pour l’usinage, le miroir commun éventuel et le placement explicite sont appliqués au cuivre, aux perçages et aux contours. `X CNC = X transformé + placement X − origine plaque X`, et de même en Y. La marge et la confirmation des dimensions ne changent jamais les coordonnées.
- La plaque apparaît de X0 à Xlargeur dans le repère CNC. Le cadre utile commence à `marge, marge` et finit à `largeur − marge, hauteur − marge`. Les bordures restent exclues du palpage et de la coupe.
- Le cadre utile est visible en pointillés sur la vue du PCB ; seules les trajectoires qui atteignent le cuivre doivent rester à l’intérieur. Aucun point de palpage n’est placé sur le bord physique de la plaque.
- L’écart entre points est modifiable de 2 à 50 mm. Les bornes du rectangle des trajectoires sont incluses, à condition de rester hors des marges et fixations ; 10 mm est proposé par défaut pour éviter une cartographie inutilement longue.
- Les points sont contrôlés contre les dimensions de la plaque physique, la marge choisie et les fixations déclarées. Un dessin plus petit, décalé ou comportant des ouvertures ne crée pas de fixation supplémentaire. Une trajectoire réellement hors de la zone utile est signalée sans déplacer ses coordonnées. Avec le Z0 de l’outil déjà établi, le départ depuis XY0 rejoint directement le premier point intérieur après une remontée à la hauteur de sécurité du programme ; aucun nouveau palpage Z0 ni G92 n’est émis sur les bords. L’outil descend à la hauteur d’approche uniquement après son arrivée au point. Les remesures et le retour XY0 utilisent aussi cette hauteur de sécurité. Les zones de fixation explicitement dessinées restent interdites aux transferts. Une marge de fixation ne doit pas être réduite pour faire entrer une grille.
- Les limites X/Y/Z du profil sont contrôlées si elles sont connues. Sur la CNC sans fins de course, les limites inconnues ne sont jamais inventées : l’opérateur reste responsable de la course physique disponible.
- La carte est liée à l’empreinte du projet, à la plaque, au repère physique et à l’outil. Changement de projet, origine, palpage simple, reset, désarmement, alarme, interruption, déconnexion ou nouvelle session : la carte est conservée comme trace mais marquée invalide et les programmes compensés sont supprimés.
- **Invalider la carte** est disponible lorsqu’une plaque ou une fixation a été touchée sans que le logiciel puisse le détecter.

## Données et interpolation

La carte est une grille rectangulaire enregistrée dans le projet ALE : axes X/Y, valeur Z et validité de chaque point, mode de contact, épaisseur de plaque, espacement, Z de référence, outil, date et empreinte physique.

Dans une cellule, ALE utilise l’interpolation bilinéaire des quatre sommets. La correction appliquée est :

```text
Z corrigé = Z nominal + Z local interpolé (mesures réelles déjà exprimées par rapport à Z0)
```

Une cellule incomplète est refusée. Une coordonnée hors grille provoque une erreur ; il n’existe aucune extrapolation silencieuse. Une variation totale supérieure à 2 mm est bloquée comme incohérente pour le domaine P5.

## Segmentation et pointe en V

Les lignes et arcs qui atteignent le cuivre sont segmentés en déplacements G0/G1 dont la longueur XY maximale est réglable de 0,05 à 5 mm. Les mouvements entièrement situés au-dessus du cuivre restent inchangés et peuvent sortir de la grille sans extrapolation. Chaque point compensé est réinterprété par l’analyseur indépendant P3.

Pour une pointe en V, le rapport affiche le diamètre effectif théorique à la profondeur nominale :

```text
D = d + 2 × h × tan(angle / 2)
```

Cette valeur ne modélise ni faux-rond, flexion, usure, profondeur réelle, épaisseur variable du cuivre ni état de surface.

## Arrêt et reprise

**Arrêter** est accessible dans le panneau Auto-Level et dans le pilotage CNC, y compris quand celui-ci est replié ou qu’un `G38.2` attend sa réponse. Il envoie immédiatement `!`, interrompt l’acquisition et empêche l’envoi des points suivants.

Pour les alarmes de contact `ALARM:4/5`, l’action demandée par l’utilisateur libère uniquement cette alarme avec `$X`, rétablit le mode absolu et arrête la broche, sans reset ni `G92`. Les coordonnées machine et travail doivent rester identiques pendant cette récupération. Si un mouvement a été suspendu, ALE attend `Hold:0`, vide le mouvement par reset puis restaure et vérifie le repère seulement si la position machine n’a pas changé. **Retour XY0** redevient alors disponible avec dégagement Z. Une limite physique, un redémarrage imprévu, une déconnexion ou une position non vérifiable restent des cas distincts : aucune conservation du repère n’est affirmée.

La carte incomplète est conservée comme trace et ne peut pas servir à compenser la gravure. Corriger le contact puis relancer la mesure. Ce bouton n’est pas un arrêt d’urgence matériel ; utiliser la coupure physique si l’arrêt des axes n’est pas confirmé.

Référence du comportement GRBL : [cycle de palpage et synchronisation de la position](https://github.com/gnea/grbl/blob/master/grbl/motion_control.c).

Chaque recherche `G38.2` est précédée de `G91` : « Recherche max » est donc exactement la course descendante maximale depuis la position courante, et non une coordonnée Z absolue. Après le contact, la remontée est également relative, puis `G90` est restauré. Le Z0 est placé au niveau du cuivre (ou sous la plaque d’acier selon son épaisseur) ; la position remontée conserve une coordonnée Z positive égale au dégagement plus l’épaisseur éventuelle.

L’accusé `ok` de GRBL confirme seulement l’acceptation d’un mouvement. Après la remontée, ALE interroge donc l’état jusqu’à recevoir `Idle`, puis seulement vérifie que PROBE est redevenue inactive et définit Z0. Une entrée encore active après la fin confirmée du mouvement reste une véritable erreur électrique ou mécanique.

## Résultat

La carte, les mesures, le mode de contact, l’écart total, le G-Code original et le compensé sont conservés dans le projet. Lorsque la compensation Auto-Level est activée, le programme compensé devient la version utilisée pour la gravure tant que la carte et les références physiques restent valides.
