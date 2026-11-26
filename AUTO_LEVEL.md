# Auto-Level

Ce module transforme une grille de contacts Z en correction locale des trajectoires de gravure.

## Utilisation dans l’atelier

1. Importer le Gerber, calculer la gravure, connecter la CNC et définir l’origine XY.
2. Ouvrir **Auto-Level**. Le fichier Gerber reste strictement inchangé. La marge définit l’origine de travail CNC : sur une plaque 100 × 70 avec 3 mm de marge, le point physique/source X3 Y3 devient le zéro CNC X0 Y0. La grille CNC couvre alors X0–94 et Y0–64, ce qui correspond physiquement à X3–97 et Y3–67 sur la plaque.
3. Régler si nécessaire la marge intérieure et l’écart entre les points. ALE affiche immédiatement X × Y, le nombre total de points et la durée estimée en minutes. Les boutons 5, 10 et 15 mm servent de raccourcis.
4. Laisser **Cuivre direct** ou choisir la plaque acier. Les vitesses et courses restent disponibles sous **Réglages avancés**.
5. Placer la pointe au-dessus du cuivre, dans la course de recherche, puis cliquer **Lancer l’Auto-Level**.
6. ALE vérifie l’état réel de la broche et de PROBE, établit Z0, mesure la grille et génère le G-Code compensé sans demander de confirmations intermédiaires.
7. Examiner la carte 2D/3D et l’écart de planéité. Un point peut être sélectionné et remesuré.
8. **Retirer les pinces crocodiles** avant toute rotation de broche.

Après une erreur, une alarme ou une déconnexion, ALE arrête la mesure et désarme les mouvements. Il n’existe aucune reprise automatique.

## Zone, sécurité et références

- Le Gerber source n’est ni déplacé, ni redimensionné, ni réécrit. Pour l’usinage, la même translation est appliquée au cuivre, aux perçages, aux contours, aux trajectoires et aux zones de fixation : `X CNC = X source − (origine plaque X + marge)` et de même en Y.
- La plaque apparaît donc de X−marge à Xlargeur−marge dans le repère CNC. Le cadre utile de mesure et de coupe commence toujours à X0 Y0 et finit à `largeur − 2 × marge`, `hauteur − 2 × marge`.
- Le cadre utile est visible en pointillés sur la vue du PCB ; seules les trajectoires qui atteignent le cuivre doivent rester à l’intérieur. Aucun point de palpage n’est placé sur le bord physique de la plaque.
- L’écart entre points est modifiable de 2 à 50 mm. Les bords du cadre utile sont toujours inclus ; 10 mm est proposé par défaut pour éviter une cartographie inutilement longue.
- Une zone hors plaque brute déclarée ou comportant un point dans une zone de fixation est bloquée.
- Les limites X/Y/Z du profil sont contrôlées si elles sont connues. Sur la CNC sans fins de course, les limites inconnues ne sont jamais inventées : l’opérateur reste responsable de la course physique disponible.
- La carte est liée à l’empreinte du projet, à la plaque, au repère physique et à l’outil. Changement de projet, origine, palpage simple, reset, désarmement, alarme, interruption, déconnexion ou nouvelle session : la carte est conservée comme trace mais marquée invalide et les programmes compensés sont supprimés.
- **Invalider la carte** est disponible lorsqu’une plaque ou une fixation a été touchée sans que le logiciel puisse le détecter.

## Données et interpolation

La carte est une grille rectangulaire enregistrée dans le projet ALE : axes X/Y, valeur Z et validité de chaque point, mode de contact, épaisseur de plaque, espacement, Z de référence, outil, date et empreinte physique.

Dans une cellule, ALE utilise l’interpolation bilinéaire des quatre sommets. La correction appliquée est :

```text
Z corrigé = Z nominal + Z local interpolé − Z de référence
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

**Interrompre** envoie un hold logiciel `!`, rejette immédiatement la commande en attente, désarme les mouvements et invalide les références. Ce n’est pas un arrêt d’urgence : utiliser la coupure physique si le mouvement ne s’arrête pas comme attendu. Après tout incident, reconnecter, requalifier les origines et recommencer la carte entière.

Chaque recherche `G38.2` est précédée de `G91` : « Recherche max » est donc exactement la course descendante maximale depuis la position courante, et non une coordonnée Z absolue. Après le contact, la remontée est également relative, puis `G90` est restauré. Le Z0 est placé au niveau du cuivre (ou sous la plaque d’acier selon son épaisseur) ; la position remontée conserve une coordonnée Z positive égale au dégagement plus l’épaisseur éventuelle.

L’accusé `ok` de GRBL confirme seulement l’acceptation d’un mouvement. Après la remontée, ALE interroge donc l’état jusqu’à recevoir `Idle`, puis seulement vérifie que PROBE est redevenue inactive et définit Z0. Une entrée encore active après la fin confirmée du mouvement reste une véritable erreur électrique ou mécanique.

## Résultat

La carte, les mesures, le mode de contact, l’écart total, le G-Code original et le compensé sont conservés dans le projet. Le programme compensé devient automatiquement la version utilisée pour la gravure tant que la carte et les références physiques restent valides.
