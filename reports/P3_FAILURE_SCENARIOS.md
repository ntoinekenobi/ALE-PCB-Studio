# Scénarios de défaillance GRBL virtuels

Transport virtuel uniquement. Ces scénarios ne prouvent aucun comportement du contrôleur physique.

| Scénario | État final | Lignes acquittées | Rechargement requis | Buffer borné |
| --- | --- | ---: | --- | --- |
| nominal-fragmenté | Idle | 8/8 | non | oui |
| pause-reprise-explicite | Idle | 8/8 | non | oui |
| erreur-commande | Error | 5/8 | oui | oui |
| alarme-mouvement | Alarm | 5/8 | oui | oui |
| déconnexion-programme | Disconnected | 0/8 | oui | oui |
| reset-programme | Idle | 0/8 | oui | oui |

Après déconnexion, reset, erreur ou alarme, aucune reprise automatique n’est autorisée. Pause/hold et interruption logicielle ne sont pas des arrêts d’urgence physiques. Les journaux détaillés sont dans [p3/results.json](p3/results.json).
