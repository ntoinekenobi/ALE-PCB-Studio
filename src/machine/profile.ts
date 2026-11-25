export interface AxisLimits { min: number; max: number }

export interface MachineProfile {
  id: string;
  name: string;
  travelX: number;
  travelY: number;
  travelZ: number;
  limitsX: AxisLimits;
  limitsY: AxisLimits;
  limitsZ: AxisLimits;
  maxFeedXY: number;
  maxFeedZ: number;
  acceleration: number;
  maxSpindle: number;
  limitSwitches: boolean;
  zProbe: boolean;
  origin: "front-left-top" | "front-right-top" | "center-top" | "unknown";
  firmware: string;
  baudRate: number;
  rxBuffer: number;
  indicative: boolean;
  updatedAt: string;
}

export const GENERIC_CNC_3018: MachineProfile = {
  id: "cnc3018-grbl11-generic",
  name: "CNC 3018 générique · GRBL 1.1",
  travelX: 300,
  travelY: 180,
  travelZ: 45,
  limitsX: { min: 0, max: 300 },
  limitsY: { min: 0, max: 180 },
  limitsZ: { min: -45, max: 50 },
  maxFeedXY: 1000,
  maxFeedZ: 200,
  acceleration: 50,
  maxSpindle: 10000,
  limitSwitches: false,
  zProbe: false,
  origin: "unknown",
  firmware: "GRBL 1.1 présumé — non identifié physiquement",
  baudRate: 115200,
  rxBuffer: 128,
  indicative: true,
  updatedAt: "2026-11-25T00:00:00.000Z",
};

const finite = (value: unknown, min: number, max: number, label: string) => {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max)
    throw new Error(`${label} hors domaine ${min}–${max}`);
  return value;
};

export function validateMachineProfile(value: unknown): MachineProfile {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Profil machine invalide");
  const p = value as Record<string, unknown>;
  const text = (key: string, max = 200) => {
    const result = p[key];
    if (typeof result !== "string" || !result.trim() || result.length > max)
      throw new Error(`Profil machine : ${key} invalide`);
    return result;
  };
  const limits = (key: "limitsX" | "limitsY" | "limitsZ") => {
    const candidate = p[key];
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate))
      throw new Error(`Profil machine : ${key} invalide`);
    const record = candidate as Record<string, unknown>,
      min = finite(record.min, -5000, 5000, `${key}.min`),
      max = finite(record.max, -5000, 5000, `${key}.max`);
    if (max <= min) throw new Error(`Profil machine : ${key} inversé`);
    return { min, max };
  };
  const origin = p.origin;
  if (!["front-left-top", "front-right-top", "center-top", "unknown"].includes(origin as string))
    throw new Error("Configuration d’origine inconnue");
  if (typeof p.limitSwitches !== "boolean" || typeof p.zProbe !== "boolean")
    throw new Error("Capacités machine invalides");
  if (typeof p.indicative !== "boolean") throw new Error("Statut indicatif manquant");
  return {
    id: text("id"),
    name: text("name"),
    travelX: finite(p.travelX, 1, 5000, "Course X"),
    travelY: finite(p.travelY, 1, 5000, "Course Y"),
    travelZ: finite(p.travelZ, 1, 1000, "Course Z"),
    limitsX: limits("limitsX"),
    limitsY: limits("limitsY"),
    limitsZ: limits("limitsZ"),
    maxFeedXY: finite(p.maxFeedXY, 1, 100000, "Avance XY"),
    maxFeedZ: finite(p.maxFeedZ, 1, 10000, "Avance Z"),
    acceleration: finite(p.acceleration, 0.1, 10000, "Accélération"),
    maxSpindle: finite(p.maxSpindle, 1, 100000, "Broche"),
    limitSwitches: p.limitSwitches,
    zProbe: p.zProbe,
    origin: origin as MachineProfile["origin"],
    firmware: text("firmware"),
    baudRate: finite(p.baudRate, 1200, 2_000_000, "Débit série"),
    rxBuffer: finite(p.rxBuffer, 16, 4096, "Buffer GRBL"),
    indicative: p.indicative,
    updatedAt: text("updatedAt"),
  };
}

export const cloneGenericProfile = (): MachineProfile => structuredClone(GENERIC_CNC_3018);
