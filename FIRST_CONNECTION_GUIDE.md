# Guide de première connexion CNC 3018

Ce guide concerne la qualification physique manuelle P4. Il n’autorise ni programme d’usinage, ni broche, ni Auto-Level. La machine n’a ni fins de course ni homing : gardez une main à proximité de sa coupure d’alimentation.

## Préparation

1. Utiliser Chrome ou Edge sur ordinateur, en contexte local `http://127.0.0.1` ou HTTPS.
2. Retirer tout programme d’usinage et laisser la broche arrêtée. Si possible, débrancher son alimentation.
3. Placer les axes loin des butées mécaniques. Dégager outil, plaque, câbles et brides.
4. Identifier la coupure physique de la CNC. Pause, annulation, fermeture du navigateur et reset logiciel ne sont pas un arrêt d’urgence.
5. Lancer `npm run dev`, ouvrir `http://127.0.0.1:5173/`, puis ouvrir **Machine virtuelle** et choisir **Machine réelle · Web Serial**.

## Assistant intégré

Chaque étape est confirmée séparément ; l’application n’enchaîne aucun mouvement.

1. Cliquer **Connecter USB**, choisir le contrôleur, puis autoriser le diagnostic en lecture seule. Exporter les rapports JSON et texte.
2. Vérifier dans le rapport que le firmware est GRBL 1.1 et que `$22=0` correspond à l’absence de homing attendue. Ne modifier aucun paramètre.
3. Confirmer broche arrêtée, zone libre et accès à la coupure physique, puis armer les mouvements.
4. Sélectionner 0,01 mm et une vitesse faible. Tester X+ une seule fois, observer le sens, puis X−.
5. Répéter séparément pour Y puis Z. Ne jamais utiliser 10 mm lors de cette première vérification.
6. Placer manuellement la machine au repère souhaité et définir zéro X, Y ou XY avec les boutons dédiés.
7. Tester l’entrée PROBE : ouverte, elle doit être inactive ; outil et plaque en contact, elle doit devenir active ; après séparation, elle doit redevenir inactive.
8. Suivre [PROBE_CALIBRATION.md](PROBE_CALIBRATION.md) pour la plaque de 0,80 mm.
9. Le cuivre direct est expérimental et ne doit être essayé qu’après succès et répétabilité acceptable de la plaque.

## Arrêt immédiat

En cas de sens inattendu, bruit, butée proche, câble accroché, état Alarm ou position douteuse : couper physiquement l’alimentation. Ne pas compter sur le navigateur. Après reset ou reconnexion, les références et l’armement sont invalidés ; recommencer la procédure.
