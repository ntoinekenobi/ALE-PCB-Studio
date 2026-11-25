(ALP-0B SIMULATION ONLY - NOT VALIDATED FOR HARDWARE)
(Parametres numeriques de test - NE PAS UTILISER SUR CNC)
(PCB TraceMill G-code - grbl post)
(Project: ALE ALP-0B)
(File: ALE_ALP-0B_T1_v-bit-alp-0b.nc)
(Machine: ALP-0B NUMERICAL ONLY)
(Date: QUALIFICATION - no hardware validation)
(Units: mm)
(Estimated time: 1 min 07 s)
(Work zero: X0 Y0 at the job origin, Z0 = top of the copper surface)
(Tools:)
(#1 30deg V-bit 0.1 mm tip "V-bit ALP-0B" - 10000 rpm)
(Steps:)
(1. Isolation ALP-0B [isolate, top, T1])
G21
G90 G94 G17
G0 Z5
(Tool #1 30deg V-bit 0.1 mm tip "V-bit ALP-0B" must be loaded and Z zeroed on the copper before starting)
(Step: Isolation ALP-0B [isolate, top side] with tool #1 30deg V-bit 0.1 mm tip "V-bit ALP-0B")
M3 S10000
G0 X4.9277 Y4.9435
G0 Z0.5
G1 Z-0.1 F30
G1 X4.9082 Y5 F100
G1 Y5.2
G1 X4.9109 Y5.2222
G1 X4.9435 Y5.2723
G1 X5 Y5.2918
G1 X25
G1 X25.0222 Y5.2891
G1 X25.0723 Y5.2565
G1 X25.0918 Y5.2
G1 Y5
G1 X25.0891 Y4.9778
G1 X25.0565 Y4.9277
G1 X25 Y4.9082
G1 X5
G1 X4.9778 Y4.9109
G1 X4.9277 Y4.9435
G0 Z5
G0 X4.9778 Y5.3109
G0 Z0.5
G1 Z-0.1 F30
G1 X4.9277 Y5.3435 F100
G1 X4.9082 Y5.4
G1 Y5.6
G1 X4.9109 Y5.6222
G1 X4.9435 Y5.6723
G1 X5 Y5.6918
G1 X25
G1 X25.0222 Y5.6891
G1 X25.0723 Y5.6565
G1 X25.0918 Y5.6
G1 Y5.4
G1 X25.0891 Y5.3778
G1 X25.0565 Y5.3277
G1 X25 Y5.3082
G1 X5
G1 X4.9778 Y5.3109
G0 Z5
(End of program)
M5
M30
