# Transport GRBL réel — P4

25 novembre 2026. P4 ajoute `WebSerialTransport` derrière le contrat `GrblTransport`. Le simulateur P3 reste disponible et séparé.

## Ouverture et fermeture

Le port n’est demandé qu’après un clic sur **Connecter USB**. Le débit proposé est 115200 bauds et reste modifiable avant l’ouverture. Aucun octet, reset, déverrouillage, homing ou mouvement n’est envoyé automatiquement à la connexion. L’ouverture peut néanmoins provoquer un reset électrique du contrôleur ; toute bannière `Grbl …` invalide les références et l’armement.

La lecture emploie un `ReadableStream`, accepte des réponses arbitrairement fragmentées et reconstitue les lignes CR/LF. L’écriture garde une ligne GRBL par transaction. Les octets temps réel sont `?`, `!`, `~`, Ctrl-X (`0x18`) et annulation de jog (`0x85`). Ctrl-X n’est envoyé qu’après confirmation dans l’interface. La fermeture annule le lecteur, libère les verrous et ferme le port. Une erreur de flux ou une déconnexion invalide immédiatement position, armement et reprise.

## Diagnostic en lecture seule

Après consentement explicite, la session autorise exactement `$I`, `$$`, `$G`, `$#`, `$N` et `?`. Chaque commande attend sa réponse ou expire. Le rapport JSON/texte conserve les lignes brutes et extrait : firmware, pas/mm, vitesses, accélérations, courses configurées, broche, limites, homing, inversion PROBE et états modaux.

Les valeurs `$130`–`$132` sont étiquetées **courses configurées, non vérifiées physiquement**. Aucune commande `$n=…`, `$RST`, `$H`, `$X`, `G10`, bloc de démarrage écrit ou flashage n’existe dans le flux P4.

## Mouvements manuels

Le mode réel impose successivement : connexion, diagnostic complet, firmware GRBL 1.1 identifié, confirmation de zone libre, puis armement. Les jogs utilisent `$J=G91 G21 … F…`, sont unitaires, limités à 10 mm et sérialisés. Une commande suivante incompatible reste bloquée jusqu’à confirmation `Idle`. Le maintien de bouton et les raccourcis clavier sont absents.

Les origines temporaires emploient `G92`, qui n’écrit pas l’EEPROM. L’annulation de jog émet `0x85`. Le retour automatique XY0 reste désactivé. Depuis P6, l’isolation compensée peut être streamée avec fenêtre RX, M3/M5 et parcours à vide sous confirmations ; perçage, découpe, homing et EEPROM restent bloqués.

## Limites de la preuve

Les tests P4 utilisent des implémentations `SerialPort` simulées et le contrôleur virtuel. Ils couvrent fragments, délais, reset, alarmes, perte de connexion, jog, origines et palpage. Ils ne prouvent ni le câblage USB, ni le débit réel, ni la cinématique, ni le sens des axes, ni la distance disponible, ni l’arrêt physique de la machine.
