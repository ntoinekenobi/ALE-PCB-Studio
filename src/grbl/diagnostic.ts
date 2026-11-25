export const READ_ONLY_GRBL_COMMANDS = ["$I", "$$", "$G", "$#", "$N", "?"] as const;
export type ReadOnlyGrblCommand = (typeof READ_ONLY_GRBL_COMMANDS)[number];

export interface GrblDiagnosticReport {
  createdAt: string;
  firmware: string | null;
  raw: Partial<Record<ReadOnlyGrblCommand, string[]>>;
  settings: Record<string, number>;
  derived: {
    stepsPerMm: { x: number | null; y: number | null; z: number | null };
    maxRates: { x: number | null; y: number | null; z: number | null };
    accelerations: { x: number | null; y: number | null; z: number | null };
    configuredTravel: { x: number | null; y: number | null; z: number | null };
    spindle: { min: number | null; max: number | null };
    softLimits: boolean | null;
    hardLimits: boolean | null;
    homing: boolean | null;
    probePinInverted: boolean | null;
  };
  warning: string;
}

const setting = (settings: Record<string, number>, number: number) =>
  settings[String(number)] ?? null;
const flag = (settings: Record<string, number>, number: number) => {
  const value = setting(settings, number);
  return value === null ? null : value !== 0;
};

export function buildDiagnosticReport(
  firmware: string | null,
  raw: Partial<Record<ReadOnlyGrblCommand, string[]>>,
): GrblDiagnosticReport {
  const settings: Record<string, number> = {};
  for (const line of raw["$$"] ?? []) {
    const match = /^\$(\d+)=([+-]?(?:\d+(?:\.\d*)?|\.\d+))/.exec(line);
    if (match) settings[match[1]] = Number(match[2]);
  }
  return {
    createdAt: new Date().toISOString(),
    firmware,
    raw,
    settings,
    derived: {
      stepsPerMm: { x: setting(settings, 100), y: setting(settings, 101), z: setting(settings, 102) },
      maxRates: { x: setting(settings, 110), y: setting(settings, 111), z: setting(settings, 112) },
      accelerations: { x: setting(settings, 120), y: setting(settings, 121), z: setting(settings, 122) },
      configuredTravel: { x: setting(settings, 130), y: setting(settings, 131), z: setting(settings, 132) },
      spindle: { min: setting(settings, 31), max: setting(settings, 30) },
      softLimits: flag(settings, 20),
      hardLimits: flag(settings, 21),
      homing: flag(settings, 22),
      probePinInverted: flag(settings, 6),
    },
    warning: "Les courses $130–$132 sont configurées, pas vérifiées physiquement. Ce rapport ne modifie aucune valeur EEPROM.",
  };
}

export function diagnosticReportText(report: GrblDiagnosticReport) {
  const value = (candidate: number | boolean | null) =>
    candidate === null ? "inconnu" : String(candidate);
  return [
    "ALE PCB Studio — diagnostic GRBL en lecture seule",
    `Date : ${report.createdAt}`,
    `Firmware : ${report.firmware ?? "inconnu"}`,
    "",
    `Pas/mm : X ${value(report.derived.stepsPerMm.x)} · Y ${value(report.derived.stepsPerMm.y)} · Z ${value(report.derived.stepsPerMm.z)}`,
    `Vitesses max : X ${value(report.derived.maxRates.x)} · Y ${value(report.derived.maxRates.y)} · Z ${value(report.derived.maxRates.z)}`,
    `Accélérations : X ${value(report.derived.accelerations.x)} · Y ${value(report.derived.accelerations.y)} · Z ${value(report.derived.accelerations.z)}`,
    `Courses configurées : X ${value(report.derived.configuredTravel.x)} · Y ${value(report.derived.configuredTravel.y)} · Z ${value(report.derived.configuredTravel.z)}`,
    `Broche : min ${value(report.derived.spindle.min)} · max ${value(report.derived.spindle.max)}`,
    `Limites logicielles : ${value(report.derived.softLimits)} · limites matérielles : ${value(report.derived.hardLimits)} · homing : ${value(report.derived.homing)}`,
    `Entrée PROBE inversée : ${value(report.derived.probePinInverted)}`,
    "",
    report.warning,
    "",
    ...READ_ONLY_GRBL_COMMANDS.flatMap((command) => [command, ...(report.raw[command] ?? []), ""]),
  ].join("\n");
}

export function firmwareSupportsJogAndProbe(firmware: string | null) {
  const match = /Grbl\s+(\d+)\.(\d+)/i.exec(firmware ?? "");
  if (!match) return false;
  return Number(match[1]) > 1 || (Number(match[1]) === 1 && Number(match[2]) >= 1);
}
