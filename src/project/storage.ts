import { mergeWorkshopTools, type Project, type ToolProfile } from "./model";
import {
  cloneAleProfile,
  cloneGenericProfile,
  validateMachineProfile,
  type MachineProfile,
} from "../machine/profile";
import { validateProject, validateTool } from "./validation";
const DB_NAME = "ale-pcb-studio",
  DB_VERSION = 1;
function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore("projects", { keyPath: "id" });
      db.createObjectStore("preferences");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("IndexedDB indisponible"));
    request.onblocked = () =>
      reject(
        new Error("Fermez les autres onglets ALE pour ouvrir la base locale"),
      );
  });
}
async function transact<T>(
  store: string,
  mode: IDBTransactionMode,
  action: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    let request: IDBRequest<T>;
    try { request = action(tx.objectStore(store)); }
    catch (error) { tx.abort(); db.close(); reject(error); return; }
    tx.oncomplete = () => {
      db.close();
      resolve(request.result);
    };
    tx.onerror = tx.onabort = () => {
      db.close();
      reject(
        tx.error ?? request.error ?? new Error("Échec de sauvegarde locale"),
      );
    };
  });
}
export async function saveProject(project: Project): Promise<void> {
  const snapshot = validateProject(project);
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(["projects", "preferences"], "readwrite");
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error ?? new Error("Sauvegarde locale interrompue")); };
    try {
      tx.objectStore("projects").put(snapshot);
      tx.objectStore("preferences").put(snapshot.tools, "tools");
    } catch (error) { tx.abort(); db.close(); reject(error); }
  });
}
export async function loadProject(id: string): Promise<Project> {
  const p = await transact("projects", "readonly", (s) => s.get(id));
  if (!p) throw new Error("Projet local introuvable");
  return validateProject(p);
}
export async function listProjects(): Promise<
  { id: string; name: string; updatedAt: string }[]
> {
  const all = await transact("projects", "readonly", (s) => s.getAll());
  return all
    .map((v) => ({ id: v.id, name: v.name, updatedAt: v.updatedAt }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
export async function deleteProject(id: string): Promise<void> {
  await transact("projects", "readwrite", (s) => s.delete(id));
}
export async function loadTools(): Promise<ToolProfile[] | null> {
  const v = await transact("preferences", "readonly", (s) => s.get("tools"));
  if (v === undefined) return null;
  if (!Array.isArray(v) || v.length > 100)
    throw new Error("Bibliothèque locale invalide");
  const stored = v.map(validateTool), merged = mergeWorkshopTools(stored).map(validateTool);
  if (JSON.stringify(merged) !== JSON.stringify(stored))
    await transact("preferences", "readwrite", (s) => s.put(merged, "tools"));
  return merged;
}
export async function saveTools(tools: ToolProfile[]): Promise<void> {
  if (tools.length > 100) throw new Error("Maximum 100 outils");
  await transact("preferences", "readwrite", (s) =>
    s.put(tools.map(validateTool), "tools"),
  );
}

export async function loadMachineProfiles(): Promise<MachineProfile[]> {
  const value = await transact("preferences", "readonly", (store) =>
    store.get("machine-profiles"),
  );
  if (value === undefined) return [cloneAleProfile(), cloneGenericProfile()];
  if (!Array.isArray(value) || !value.length || value.length > 20)
    throw new Error("Profils machine locaux invalides");
  const profiles = value.map(validateMachineProfile);
  if (!profiles.some((profile) => profile.id === "ale-cnc3018-real"))
    profiles.unshift(cloneAleProfile());
  if (!profiles.some((profile) => profile.id === "cnc3018-grbl11-generic"))
    profiles.push(cloneGenericProfile());
  return profiles;
}

export async function saveMachineProfiles(
  profiles: MachineProfile[],
): Promise<void> {
  if (!profiles.length || profiles.length > 20)
    throw new Error("Entre 1 et 20 profils machine requis");
  const values = profiles.map(validateMachineProfile);
  await transact("preferences", "readwrite", (store) =>
    store.put(values, "machine-profiles"),
  );
}
