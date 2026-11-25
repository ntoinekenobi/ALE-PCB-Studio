(ALE P2 SIMULATION UNIQUEMENT - NON VALIDE POUR UNE UTILISATION MATERIELLE)
(PCB TraceMill G-code - grbl post)
(Project: Coupon asym?trique P2-Per?age ?3.200 mm ? coupon-NPTH.drl)
(File: Coupon_asym?trique_P2-Per?age_?3.200_mm_?_coupon-NPTH.drl_01_percage-3-200-mm-coupon-npth-drl.nc)
(Machine: ALE P2 - profil num?rique uniquement)
(Date: P2 SIMULATION - aucune validation mat?rielle)
(Units: mm)
(Estimated time: 32 s)
(Work zero: X0 Y0 at the job origin, Z0 = top of the copper surface)
(Tools:)
(#1 3.2 mm drill "Foret PCB ?3,2 mm" - 10000 rpm)
(Steps:)
(1. Per?age ?3.200 mm ? coupon-NPTH.drl [drill, top, T1])
G21
G90 G94 G17
(ALE P2 SIMULATION UNIQUEMENT - NON VALIDE POUR UNE UTILISATION MATERIELLE)
G0 Z5
(Tool #1 3.2 mm drill "Foret PCB ?3,2 mm" must be loaded and Z zeroed on the copper before starting)
(Step: Per?age ?3.200 mm ? coupon-NPTH.drl [drill, top side] with tool #1 3.2 mm drill "Foret PCB ?3,2 mm")
M3 S10000
G0 X15 Y45
G0 Z0.5
G1 Z-1.7 F30
G0 Z5
G0 X65
G0 Z0.5
G1 Z-1.7
G0 Z5
(End of program)
M5
M30
