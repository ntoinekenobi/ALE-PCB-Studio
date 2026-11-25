# Mesures géométriques P1

Exécution : 2026-11-25T08:07:39.768Z. darwin arm64, v24.14.0. Référence ALP-0B : `4fffe2c23fa1e1591fdacd30803ae2ea330c6496`. Coordonnées source conservées ; aucune validation matérielle.

| Circuit | Bornes source obtenues Xmin/Ymin/Xmax/Ymax (mm) | Erreur max (mm) | Collisions | Cuivre protégé retiré (mm²) | Mouvements | Durée théorique (s) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| through-hole | 4.0000 / 4.0000 / 16.0000 / 16.0000 | 0.0000 | 0 | 0.000000 | 131 | 39.10 |
| fine-traces | 5.0000 / 5.0000 / 25.0000 / 5.6000 | 0.0000 | 0 | 0.000000 | 39 | 53.52 |
| ground-plane | 2.0000 / 2.0000 / 28.0000 / 22.0000 | 0.0000 | 0 | 0.000000 | 47 | 106.33 |
| plated-nonplated | 3.5049 / 3.5012 / 16.5000 / 6.4988 | 0.0049 | 0 | 0.000000 | 133 | 24.06 |
| complex-shapes | 2.0000 / 2.0000 / 30.0000 / 24.0000 | 0.0000 | 0 | 0.000000 | 282 | 85.60 |

Aucune translation par couche : les bornes sont comparées directement aux valeurs analytiques d’origine. Les rôles du corpus analytique sont explicitement déclarés cuivre supérieur/perçage. Les conversions d’unités conservent le repère commun. Durée : somme des longueurs 3D divisées par les avances émises ; rapides hypothétiques à 600 mm/min, sans accélérations ni premier positionnement depuis une position physique inconnue.

Le cuivre conservé est la différence entre les polygones de cuivre protégés et le balayage nominal de l’outil calculé avec Clipper2. Le contrôle de collision indépendant reste actif ; cette comparaison polygonale n’est pas une preuve de connectivité électrique ou de qualité d’usinage. Données et positions des trous : [p1/results.json](p1/results.json).
