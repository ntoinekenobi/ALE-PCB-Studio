import type { SourceFile } from "../cam/contracts";
import type { LayerKind } from "./model";

export interface GerberJobEntry {
  path: string;
  kind: Exclude<LayerKind, "job">;
  fileFunction: string;
}

const baseName = (path: string) =>
  path.replaceAll("\\", "/").split("/").filter(Boolean).at(-1) ?? path;

function kindFromFileFunction(value: string): Exclude<LayerKind, "job"> {
  if (/^Copper,.*Top(?:,|$)/i.test(value)) return "top";
  if (/^Copper,.*Bot(?:,|$)/i.test(value)) return "bottom";
  if (/^Profile(?:,|$)/i.test(value)) return "outline";
  if (
    /^(?:Plated|NonPlated|MixedPlating).*(?:Drill|Rout)|^Drill(?:,|$)/i.test(
      value,
    )
  )
    return "drill";
  return "unknown";
}

/** Reads only the file-role index from a UcamX / KiCad Gerber Job JSON file. */
export function parseGerberJob(file: SourceFile): GerberJobEntry[] {
  let value: unknown;
  try {
    value = JSON.parse(file.text);
  } catch {
    throw new Error("Gerber Job : JSON invalide");
  }
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Gerber Job : objet JSON attendu");
  const files = (value as Record<string, unknown>).FilesAttributes;
  if (!Array.isArray(files) || !files.length)
    throw new Error("Gerber Job : FilesAttributes absent ou vide");
  return files.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry))
      throw new Error("Gerber Job : entrée de fichier invalide");
    const record = entry as Record<string, unknown>;
    if (typeof record.Path !== "string" || !record.Path.trim())
      throw new Error("Gerber Job : chemin de fichier manquant");
    if (
      typeof record.FileFunction !== "string" ||
      !record.FileFunction.trim()
    )
      throw new Error("Gerber Job : fonction de fichier manquante");
    return {
      path: baseName(record.Path),
      kind: kindFromFileFunction(record.FileFunction),
      fileFunction: record.FileFunction,
    };
  });
}

/** Conflicting metadata/name hints require explicit user classification. */
export function detectKind(file: SourceFile): LayerKind {
  if (/\.gbrjob$/i.test(file.name)) return "job";
  const candidates = new Set<LayerKind>();
  const functions = [
    ...file.text.matchAll(/[%;]TF?\.?FileFunction,([^*\r\n%]+)/gi),
  ].map((m) => m[1]);
  for (const fn of functions) {
    const kind = kindFromFileFunction(fn);
    if (kind !== "unknown") candidates.add(kind);
  }
  if (/^\s*M48/m.test(file.text) || /\.(drl|xln|exc)$/i.test(file.name))
    candidates.add("drill");
  if (/(?:Edge[._-]?Cuts|\.gko$|\.gm1$)/i.test(file.name))
    candidates.add("outline");
  if (/(?:F[._-]Cu|\.gtl$)/i.test(file.name)) candidates.add("top");
  if (/(?:B[._-]Cu|\.gbl$)/i.test(file.name)) candidates.add("bottom");
  return candidates.size === 1 ? [...candidates][0] : "unknown";
}

/** Combines each file's own X2/name hints with every imported Gerber Job manifest. */
export function detectKinds(files: SourceFile[]): Map<string, LayerKind> {
  const jobHints = new Map<string, Set<LayerKind>>();
  for (const file of files.filter((candidate) =>
    /\.gbrjob$/i.test(candidate.name),
  )) {
    try {
      for (const entry of parseGerberJob(file)) {
        if (entry.kind === "unknown") continue;
        const key = entry.path.toLocaleLowerCase();
        const hints = jobHints.get(key) ?? new Set<LayerKind>();
        hints.add(entry.kind);
        jobHints.set(key, hints);
      }
    } catch {
      // parseLayer reports the manifest error without hiding other valid files.
    }
  }
  return new Map(
    files.map((file) => {
      const own = detectKind(file);
      if (own === "job") return [file.name, own];
      const hints = jobHints.get(baseName(file.name).toLocaleLowerCase());
      if (!hints?.size) return [file.name, own];
      if (hints.size !== 1) return [file.name, "unknown"];
      const hinted = [...hints][0];
      return [
        file.name,
        own === "unknown" || own === hinted ? hinted : "unknown",
      ];
    }),
  );
}
