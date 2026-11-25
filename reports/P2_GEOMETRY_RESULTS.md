# Résultats géométriques P2

Exécution : 2026-11-25T08:29:52.806Z. Référence P1 : `d29b09608d38f1f3dee12864d07e0f343c1ff63c`, tag `alp-p1-validated`. Qualification purement logicielle ; aucun accès CNC et aucune validation matérielle.

| Opération | Type | Outil | Passes | Mouvements | Z min (mm) | Longueur 3D (mm) | Collisions | Cuivre protégé retiré (mm²) |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Isolation · coupon-F_Cu.gbr | isolation | Pointe V 30° | 2 | 59 | -0.100 | 713.508 | 0 | 0.000000 |
| Perçage Ø0.800 mm · coupon-PTH.drl | drill | Foret PCB Ø0,8 mm | 1 | 11 | -1.700 | 56.200 | 0 | 0.000000 |
| Perçage Ø1.000 mm · coupon-PTH.drl | drill | Foret PCB Ø1 mm | 1 | 3 | -1.700 | 13.400 | 0 | 0.000000 |
| Perçage Ø1.200 mm · coupon-PTH.drl | drill | Foret PCB Ø1,2 mm | 1 | 3 | -1.700 | 13.400 | 0 | 0.000000 |
| Perçage Ø3.200 mm · coupon-NPTH.drl | drill | Foret PCB Ø3,2 mm | 1 | 7 | -1.700 | 76.800 | 0 | 0.000000 |
| Découpe · coupon-Edge_Cuts.gbr | cutout | Fraise cylindrique Ø1 mm | 4 | 189 | -1.700 | 1034.782 | 0 | 0.000000 |

## Transformations et dimensions

- Contour source : 60.000 × 40.000 mm, bornes X 10.000–70.000 et Y 10.000–50.000 mm.
- Découpe extérieure compensée par la fraise Ø1.000 mm : borne attendue X 9.500–70.500 mm, contrôlée par test automatisé.
- Découpe à 1.700 mm en quatre profondeurs maximales de 0.500 mm, avec quatre attaches extérieures.
- B.Cu est miroir uniquement sur demande autour de X=40.000 mm ; ses bornes X deviennent 26.9000–63.0950 mm. Le texte source reste byte-identique en mémoire.
- Perçages PTH groupés et exportés séparément en Ø0.800, Ø1.000 et Ø1.200 mm ; NPTH en Ø3.200 mm. Aucun G81/G83 n’est émis.
- Les zones interdites sont dilatées du rayon de l’outil avant le test d’intersection.

## Contrôles

Les 6 programmes sont analysés avec le vérificateur G-Code ALE indépendant du postprocesseur. Les collisions avec le cuivre protégé, les bornes de plaque, les fixations, les profondeurs et le sous-ensemble GRBL sont bloquants. Les mesures n’intègrent ni faux-rond, ni flexion, ni tolérance de foret, ni accélération GRBL et ne valent pas qualification de fabrication.
