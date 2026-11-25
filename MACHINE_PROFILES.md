# Profils machine — P3 complétée

Les profils machine sont modifiables et persistés dans IndexedDB, séparément des projets et des outils. Ils servent uniquement à analyser et simuler ; aucune valeur n’est écrite vers un contrôleur.

## Schéma

| Champ | Signification |
| --- | --- |
| `travelX/Y/Z` | Courses utiles déclarées, ou `null` tant qu’elles ne sont pas relevées |
| `limitsX/Y/Z` | Bornes admises, ou `null` ; aucune limite commerciale inventée |
| `maxFeedXY`, `maxFeedZ` | Avances maximales déclarées, ou `null` |
| `acceleration` | Valeur documentaire future, ou `null` ; non utilisée par l’estimation P3 |
| `maxSpindle` | Consigne S maximale déclarée, ou `null` |
| `limitSwitches`, `homingAvailable`, `zProbe` | Capacités matérielles confirmées ou inconnues |
| `origin` | Avant-gauche, avant-droite, centre dessus, XY manuel ou inconnue |
| `probePlateThickness` | Épaisseur de la plaque de contact ; 0,80 mm sur la machine ALE |
| `directCopperProbe`, `autoLevel` | Indisponible, à qualifier ou qualifié |
| `firmware` | Texte déclaré, ou `null` tant que `$I` n’a pas été lu |
| `baudRate`, `rxBuffer` | Valeurs mesurées/configurées, ou `null` ; le simulateur signale son fallback interne |
| `indicative` | Vrai tant que les valeurs ne sont pas mesurées sur notre machine |

La validation refuse valeurs non finies, domaines excessifs, limites inversées, type d’origine inconnu et buffer renseigné inférieur à 16 octets. Une valeur inconnue reste vide dans l’interface et `null` dans les données. Les profils peuvent être dupliqués puis enregistrés localement.

## Profil matériel ALE CNC 3018

Ce profil est distinct du profil générique. Seuls les faits fournis sont préconfigurés : trois axes, fins de course absentes, homing indisponible, origines XY manuelles, sonde Z présente et plaque de contact en acier de 0,80 mm. Le palpage direct du cuivre et l’Auto-Level portent le statut **à qualifier**.

Firmware, courses, limites, vitesses maximales, accélérations, broche, débit série et buffer restent `null`. L’analyseur affiche alors des hypothèses au lieu de prétendre contrôler ces limites. Le buffer virtuel utilise 128 octets uniquement comme paramètre du simulateur et l’étiquette comme tel ; il ne devient pas une caractéristique de la machine.

## Profil CNC 3018 / GRBL 1.1 générique

Le profil générique déclare 300 × 180 × 45 mm, 1000 mm/min XY, 200 mm/min Z, 10 000 tr/min, 115 200 bauds et buffer 128 octets. **Toutes ces valeurs sont indicatives.** « 3018 » est une désignation commerciale, pas une mesure de course. L’origine est inconnue, les fins de course et la sonde Z sont absentes par défaut, le firmware est « présumé — non identifié physiquement ».

Les limites Z par défaut autorisent -45 à +50 mm pour ne pas confondre course mécanique et repère travail théorique. Cette enveloppe n’est pas une certification de déplacement sûr.

## Diagnostic P4 futur, en lecture seule

Après autorisation spécifique de la première connexion, lire `$I`, `$$`, `$G`, `$#`, `$N` et `?`, puis consigner firmware, paramètres, courses configurées, modes, références et plateforme dans **ALE CNC 3018**. L’ouverture du port pouvant provoquer un reset, cette procédure reste hors P3. Ne jamais modifier automatiquement l’EEPROM pour faire correspondre la machine au profil.
