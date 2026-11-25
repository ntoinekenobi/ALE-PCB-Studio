export interface AxisLimits { min: number; max: number }
export type QualificationStatus = "unavailable" | "pending-qualification" | "qualified";

export interface MachineProfile {
  id: string;
  name: string;
  travelX: number | null;
  travelY: number | null;
  travelZ: number | null;
  limitsX: AxisLimits | null;
  limitsY: AxisLimits | null;
  limitsZ: AxisLimits | null;
  maxFeedXY: number | null;
  maxFeedZ: number | null;
  acceleration: number | null;
  maxSpindle: number | null;
  limitSwitches: boolean;
  homingAvailable: boolean | null;
  zProbe: boolean;
  origin: "front-left-top" | "front-right-top" | "center-top" | "manual-xy" | "unknown";
  probePlateThickness: number | null;
  directCopperProbe: QualificationStatus;
  autoLevel: QualificationStatus;
  firmware: string | null;
  baudRate: number | null;
  rxBuffer: number | null;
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
  homingAvailable: null,
  zProbe: false,
  origin: "unknown",
  probePlateThickness: null,
  directCopperProbe: "unavailable",
  autoLevel: "unavailable",
  firmware: "GRBL 1.1 présumé — non identifié physiquement",
  baudRate: 115200,
  rxBuffer: 128,
  indicative: true,
  updatedAt: "2026-11-25T00:00:00.000Z",
};

export const ALE_CNC_3018: MachineProfile = {
  id: "ale-cnc3018-real",
  name: "ALE CNC 3018",
  travelX: null,
  travelY: null,
  travelZ: null,
  limitsX: null,
  limitsY: null,
  limitsZ: null,
  maxFeedXY: null,
  maxFeedZ: null,
  acceleration: null,
  maxSpindle: null,
  limitSwitches: false,
  homingAvailable: false,
  zProbe: true,
  origin: "manual-xy",
  probePlateThickness: 0.8,
  directCopperProbe: "pending-qualification",
  autoLevel: "pending-qualification",
  firmware: null,
  baudRate: null,
  rxBuffer: null,
  indicative: true,
  updatedAt: "2026-11-25T00:00:00.000Z",
};

const finite = (value: unknown, min: number, max: number, label: string) => {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max)
    throw new Error(`${label} hors domaine ${min}–${max}`);
  return value;
};
const nullableFinite = (value: unknown, min: number, max: number, label: string) =>
  value === null || value === undefined ? null : finite(value, min, max, label);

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
  const nullableText = (key: string, max = 200) => {
    const result = p[key];
    if (result === null || result === undefined || result === "") return null;
    if (typeof result !== "string" || !result.trim() || result.length > max)
      throw new Error(`Profil machine : ${key} invalide`);
    return result;
  };
  const limits = (key: "limitsX" | "limitsY" | "limitsZ") => {
    const candidate = p[key];
    if (candidate === null || candidate === undefined) return null;
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate))
      throw new Error(`Profil machine : ${key} invalide`);
    const record = candidate as Record<string, unknown>,
      min = finite(record.min, -5000, 5000, `${key}.min`),
      max = finite(record.max, -5000, 5000, `${key}.max`);
    if (max <= min) throw new Error(`Profil machine : ${key} inversé`);
    return { min, max };
  };
  const origin = p.origin;
  if (!["front-left-top", "front-right-top", "center-top", "manual-xy", "unknown"].includes(origin as string))
    throw new Error("Configuration d’origine inconnue");
  if (typeof p.limitSwitches !== "boolean" || typeof p.zProbe !== "boolean")
    throw new Error("Capacités machine invalides");
  if (typeof p.indicative !== "boolean") throw new Error("Statut indicatif manquant");
  const homingAvailable = p.homingAvailable;
  if (homingAvailable !== undefined && homingAvailable !== null && typeof homingAvailable !== "boolean")
    throw new Error("Disponibilité du homing invalide");
  const qualification = (key: "directCopperProbe" | "autoLevel", fallback: QualificationStatus) => {
    const value = p[key] ?? fallback;
    if (!["unavailable", "pending-qualification", "qualified"].includes(value as string))
      throw new Error(`Statut ${key} invalide`);
    return value as QualificationStatus;
  };
  return {
    id: text("id"),
    name: text("name"),
    travelX: nullableFinite(p.travelX, 1, 5000, "Course X"),
    travelY: nullableFinite(p.travelY, 1, 5000, "Course Y"),
    travelZ: nullableFinite(p.travelZ, 1, 1000, "Course Z"),
    limitsX: limits("limitsX"),
    limitsY: limits("limitsY"),
    limitsZ: limits("limitsZ"),
    maxFeedXY: nullableFinite(p.maxFeedXY, 1, 100000, "Avance XY"),
    maxFeedZ: nullableFinite(p.maxFeedZ, 1, 10000, "Avance Z"),
    acceleration: nullableFinite(p.acceleration, 0.1, 10000, "Accélération"),
    maxSpindle: nullableFinite(p.maxSpindle, 1, 100000, "Broche"),
    limitSwitches: p.limitSwitches,
    homingAvailable: homingAvailable === undefined ? null : homingAvailable as boolean | null,
    zProbe: p.zProbe,
    origin: origin as MachineProfile["origin"],
    probePlateThickness: nullableFinite(p.probePlateThickness, 0, 20, "Épaisseur de plaque de palpage"),
    directCopperProbe: qualification("directCopperProbe", p.zProbe ? "pending-qualification" : "unavailable"),
    autoLevel: qualification("autoLevel", p.zProbe ? "pending-qualification" : "unavailable"),
    firmware: nullableText("firmware"),
    baudRate: nullableFinite(p.baudRate, 1200, 2_000_000, "Débit série"),
    rxBuffer: nullableFinite(p.rxBuffer, 16, 4096, "Buffer GRBL"),
    indicative: p.indicative,
    updatedAt: text("updatedAt"),
  };
}

export const cloneGenericProfile = (): MachineProfile => structuredClone(GENERIC_CNC_3018);
export const cloneAleProfile = (): MachineProfile => structuredClone(ALE_CNC_3018);
