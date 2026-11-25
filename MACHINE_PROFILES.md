# Profils machine — P3

Les profils machine sont modifiables et persistés dans IndexedDB, séparément des projets et des outils. Ils servent uniquement à analyser et simuler ; aucune valeur n’est écrite vers un contrôleur.

## Schéma

| Champ | Signification |
| --- | --- |
| `travelX/Y/Z` | Courses utiles déclarées |
| `limitsX/Y/Z` | Bornes de coordonnées de travail admises par l’analyseur |
| `maxFeedXY`, `maxFeedZ` | Avances maximales déclarées |
| `acceleration` | Valeur documentaire future ; non utilisée par l’estimation P3 |
| `maxSpindle` | Consigne S maximale |
| `limitSwitches`, `zProbe` | Présence déclarée, jamais détectée automatiquement |
| `origin` | Avant-gauche, avant-droite, centre dessus ou inconnue |
| `firmware` | Texte déclaré par l’utilisateur |
| `baudRate`, `rxBuffer` | Paramètres du transport futur et du buffer virtuel |
| `indicative` | Vrai tant que les valeurs ne sont pas mesurées sur notre machine |

La validation refuse valeurs non finies, domaines excessifs, limites inversées, type d’origine inconnu et buffer inférieur à 16 octets. Les profils peuvent être dupliqués puis enregistrés localement.

## Profil CNC 3018 / GRBL 1.1 générique

Le profil initial déclare 300 × 180 × 45 mm, 1000 mm/min XY, 200 mm/min Z, 10 000 tr/min, 115 200 bauds et buffer 128 octets. **Toutes ces valeurs sont indicatives.** « 3018 » est une désignation commerciale, pas une mesure de course. L’origine est inconnue, les fins de course et la sonde Z sont absentes par défaut, le firmware est « présumé — non identifié physiquement ».

Les limites Z par défaut autorisent -45 à +50 mm pour ne pas confondre course mécanique et repère travail théorique. Cette enveloppe n’est pas une certification de déplacement sûr.

## Qualification future

Lorsque l’accès matériel sera spécifiquement autorisé, créer un nouveau profil mesuré au lieu de transformer silencieusement le profil générique. Consigner firmware, carte, `$I`, paramètres lus, courses observées, limites, origine, buffer réellement retenu et plateforme. Ne jamais modifier automatiquement l’EEPROM pour faire correspondre la machine au profil.
