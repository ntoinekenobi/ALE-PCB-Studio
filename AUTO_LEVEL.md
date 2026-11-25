# Auto-Level P5

25 novembre 2026. Ce module transforme une grille de contacts Z en correction locale des trajectoires. Le palpage multipoint est autorisé ; **l’exécution physique du G-Code compensé ne l’est pas encore**.

## Premier essai physique demandé

1. Lancer l’application avec `npm run dev`, ouvrir un projet contenant un programme d’isolation, puis ouvrir **Atelier CNC** et choisir **Machine réelle · Web Serial**.
2. Connecter le port USB, exécuter le diagnostic en lecture seule et armer les mouvements après avoir confirmé la zone libre et l’accès à la coupure physique.
3. Définir l’origine XY. Le panneau Auto-Level établit ensuite le Z0 par un palpage contrôlé ; toute redéfinition ultérieure invalide la carte.
4. Dans **Auto-Level P5**, cliquer **Test 20 × 20 mm · 25 points**. Le rectangle 0–20 mm sur X et Y, espacé de 5 mm, contient bien 5 × 5 points.
5. Laisser **Cuivre direct · validé** pour le premier essai. Le mode plaque reste disponible et soustrait 0,80 mm par défaut.
6. Confirmer que la broche est arrêtée, placer la pointe au-dessus du cuivre à moins de la distance de recherche, puis cliquer **Palper et définir Z0**. Ce cycle vérifie l’entrée inactive, descend en relatif sur une course strictement limitée, exige un résultat `[PRB:…:1]`, remonte et vérifie le retour inactif. Aucun contact manuel outil-cuivre n’est demandé.
7. Une fois « Z0 contrôlé » affiché, contrôler visuellement tous les points et l’absence de bride dans la grille, puis lancer la cartographie. Une erreur, alarme, déconnexion ou absence de contact arrête le cycle ; il n’existe aucune reprise automatique.
8. Examiner les 25 valeurs, le minimum et maximum relatifs, l’écart de planéité, puis les vues 2D et 3D. La 3D peut amplifier Z de ×1 à ×100 sans modifier les données.
9. Un point peut être sélectionné dans la vue 2D et remesuré tant que la référence Z0 contrôlée reste valide.
10. **Retirer les pinces crocodiles.** Générer ensuite le G-Code compensé, vérifier `Analyse P3 : 0 erreur`, puis exporter séparément l’original et le compensé.

Le test de répétabilité au même point reste directement accessible dans **Palpage Z simple · P4C**. Aucun assistant de mise en service ne doit être suivi.

Après une erreur ou une alarme, ALE désarme volontairement les mouvements réels. Le panneau affiche alors le prérequis manquant : reconnecter si nécessaire, relancer le diagnostic et réarmer avant de retenter le palpage. Le bouton Z0 reste cliquable pour expliquer un blocage, mais aucune commande de mouvement n’est envoyée tant qu’un prérequis manque.

## Zone, sécurité et références

- **Automatique** reprend les bornes XY du programme sélectionné. **Rectangle manuel** accepte min/max X et Y.
- Les espacements proposés sont 2,5, 5 et 10 mm. Les bords du rectangle sont toujours inclus.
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

Les lignes et arcs du programme sont segmentés en déplacements G0/G1 dont la longueur XY maximale est réglable de 0,05 à 5 mm. Les mouvements de coupe et les dégagements reçoivent la même variation locale afin de conserver leur hauteur relative. Chaque point généré est réinterprété par l’analyseur indépendant P3.

Pour une pointe en V, le rapport affiche le diamètre effectif théorique à la profondeur nominale :

```text
D = d + 2 × h × tan(angle / 2)
```

Cette valeur ne modélise ni faux-rond, flexion, usure, profondeur réelle, épaisseur variable du cuivre ni état de surface.

## Arrêt et reprise

**Interrompre** envoie un hold logiciel `!`, rejette immédiatement la commande en attente, désarme les mouvements et invalide les références. Ce n’est pas un arrêt d’urgence : utiliser la coupure physique si le mouvement ne s’arrête pas comme attendu. Après tout incident, reconnecter, requalifier les origines et recommencer la carte entière.

Chaque recherche `G38.2` est précédée de `G91` : « Recherche max » est donc exactement la course descendante maximale depuis la position courante, et non une coordonnée Z absolue. Après le contact, la remontée est également relative, puis `G90` est restauré. Le Z0 est placé au niveau du cuivre (ou sous la plaque d’acier selon son épaisseur) ; la position remontée conserve une coordonnée Z positive égale au dégagement plus l’épaisseur éventuelle.

L’accusé `ok` de GRBL confirme seulement l’acceptation d’un mouvement. Après la remontée, ALE interroge donc l’état jusqu’à recevoir `Idle`, puis seulement vérifie que PROBE est redevenue inactive et définit Z0. Une entrée encore active après la fin confirmée du mouvement reste une véritable erreur électrique ou mécanique.

## Résultat attendu avant validation P5

Conserver la capture de la carte, les 25 mesures, le mode de contact, la vitesse, l’écart total, le G-Code original et le compensé. Ne pas lancer ce dernier sur la CNC. La validation de P5 exige encore le retour de l’utilisateur sur la cartographie physique et l’examen du fichier compensé.
