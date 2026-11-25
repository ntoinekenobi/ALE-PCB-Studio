# Rapport de fabrication ALE P2

ALE P2 SIMULATION UNIQUEMENT - NON VALIDE POUR UNE UTILISATION MATERIELLE

Projet : Coupon asymétrique P2
Plaque brute : 90 × 70 × 1.6 mm
Cuivre : 0.035 mm
Origine : X0 Y0, Z0 au dessus du cuivre
Transformation B.Cu : none

## Ordre des opérations
1. Isolation · coupon-F_Cu.gbr — Pointe V 30° — 01-isolation-coupon-f-cu-gbr-T1-SIMULATION-NON-VALIDE.nc
2. Perçage Ø0.800 mm · coupon-PTH.drl — Foret PCB Ø0,8 mm — 02-percage-0-800-mm-coupon-pth-drl-T2-SIMULATION-NON-VALIDE.nc
3. Perçage Ø1.000 mm · coupon-PTH.drl — Foret PCB Ø1 mm — 03-percage-1-000-mm-coupon-pth-drl-T3-SIMULATION-NON-VALIDE.nc
4. Perçage Ø1.200 mm · coupon-PTH.drl — Foret PCB Ø1,2 mm — 04-percage-1-200-mm-coupon-pth-drl-T4-SIMULATION-NON-VALIDE.nc
5. Perçage Ø3.200 mm · coupon-NPTH.drl — Foret PCB Ø3,2 mm — 05-percage-3-200-mm-coupon-npth-drl-T5-SIMULATION-NON-VALIDE.nc
6. Découpe · coupon-Edge_Cuts.gbr — Fraise cylindrique Ø1 mm — 06-decoupe-coupon-edge-cuts-gbr-T6-SIMULATION-NON-VALIDE.nc

## Procédure manuelle obligatoire
- Arrêter la broche avant chaque changement d’outil.
- Charger l’outil indiqué par le fichier.
- Refaire manuellement le référencement Z0 sur le dessus du cuivre.
- Ne jamais modifier l’origine XY entre les fichiers d’une même face.
- Pour B.Cu, appliquer uniquement la transformation documentée et contrôler l’orientation sur le coupon asymétrique.

Aucune simulation ne constitue une validation matérielle.
