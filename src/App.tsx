import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  applyToolProfile,
  createOperation,
  DEFAULT_PARAMS,
  isToolCompatibleWithOperation,
  mergeWorkshopTools,
  newProject,
  operationFingerprint,
  projectPhysicalFingerprint,
  seedTools,
  uid,
  type DisplayPrefs,
  type ImportIssue,
  type ImportResult,
  type Layer,
  type LayerGeometry,
  type LayerKind,
  type Machining,
  type ManufacturingPackage,
  type OperationKind,
  type Project,
  type ToolProfile,
  type WorkshopResult,
} from "./project/model";
import { invalidateHeightMap } from "./probe/height-map";
import { detectKind, detectKinds } from "./project/detection";
import {
  decodeProject,
  encodeProject,
} from "./project/validation";
import * as storage from "./project/storage";
import { simulationPosition } from "./project/simulation";
import {
  copperTransformLabel,
  outlineInWorkCoordinates,
  singleCopperSide,
  synchronizeOperationSides,
  type CopperTransform,
} from "./project/transforms";
import { WorkerClient } from "./workshop/worker-client";
import { BoardStage } from "./workshop/BoardStage";
import { Modal } from "./workshop/Modal";
import { ToolLibrary } from "./workshop/ToolLibrary";
import { kindLabel, t } from "./i18n/fr";
import { makeZip } from "./project/zip";
import { completeDrillingTools, prepareDrillingOperations, prepareManufacturingChain } from "./project/manufacturing-chain";
import {
  MachineWorkspace,
  type MachineProgramInput,
} from "./machine/MachineWorkspace";
import "./workshop.css";

type Message = {
  id: number;
  level: "info" | "warning" | "error";
  text: string;
};
type OperationSummary = {
  fingerprint: string;
  pathCount: number;
  estimatedSeconds: number;
  ready: boolean;
  error?: string;
};
type ExecutionState = "pending" | "completed" | "failed" | "interrupted";
type Dialog = "open" | "tools" | "settings" | null;
const textError = (e: unknown) => (e instanceof Error ? e.message : String(e));
function drillingOperation(project: Project, layerId: string) {
  const drills = project.operations.filter((operation) => operation.kind === "drill" && operation.layerId === layerId);
  return drills.find((operation) =>
    project.tools.some((tool) => tool.id === operation.toolId &&
      isToolCompatibleWithOperation(tool, "drill") &&
      Math.abs(tool.diameter - operation.params.targetDiameter) < 0.005)) ?? drills[0];
}
const machiningLabels: Record<keyof Machining, string> = {
  depth: "Profondeur de gravure",
  passes: "Nombre de passes",
  width: "Largeur d’isolation souhaitée",
  stepDown: "Profondeur maximale par passe",
  targetDiameter: "Diamètre Excellon",
  martyrPenetration: "Pénétration dans le martyr",
  peckDepth: "Profondeur par étape · 0 = direct",
  tabCount: "Nombre d’attaches",
  tabWidth: "Largeur des attaches",
  tabHeight: "Hauteur de matière des attaches",
  clearMargin: "Marge autour du cuivre",
  stepOver: "Écart entre passes",
  cutSide: "Contours à découper",
  feedXY: "Vitesse d’avance",
  feedZ: "Vitesse de plongée",
  spindle: "Vitesse de broche",
  safeZ: "Hauteur de sécurité",
};
function download(name: string, text: string, type = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type })),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const fileStem = (name: string) =>
  name.replace(/[^\p{L}\p{N}_-]/gu, "-").slice(0, 80) || "projet";
const cuttingDiameter = (
  tool: ToolProfile | undefined,
  operation: Project["operations"][number],
) => {
  if (!tool) return 1;
  if (tool.kind !== "vbit") return tool.diameter;
  return Math.min(
    tool.diameter,
    tool.tipDiameter +
      2 * operation.params.depth * Math.tan((tool.angle * Math.PI) / 360),
  );
};

export default function App() {
  const developerMode = new URLSearchParams(window.location.search).get("developer") === "1";
  const [project, setProject] = useState<Project>(() => newProject()),
    [geometry, setGeometry] = useState<LayerGeometry[]>([]);
  const current = useRef(project),
    library = useRef(seedTools()),
    revision = useRef(0),
    job = useRef(0),
    worker = useRef(new WorkerClient());
  const [hasSaved, setHasSaved] = useState(false),
    [dirty, setDirty] = useState(false),
    [busy, setBusy] = useState<
      "import" | "calculate" | "package" | null
    >(null);
  const [calculated, setCalculated] = useState<{
      fingerprint: string;
      value: WorkshopResult;
    } | null>(null),
    [issues, setIssues] = useState<ImportIssue[]>([]);
  const [messages, setMessages] = useState<Message[]>([]),
    [dialog, setDialog] = useState<Dialog>(null),
    [savedProjects, setSavedProjects] = useState<
      { id: string; name: string; updatedAt: string }[]
    >([]);
  const [progress, setProgress] = useState(0),
    [playing, setPlaying] = useState(false),
    [drop, setDrop] = useState(false);
  const [camEditEpoch, setCamEditEpoch] = useState(0);
  const [newOperationKind, setNewOperationKind] =
    useState<OperationKind>("isolation");
  const [machineOpen, setMachineOpen] = useState(false),
    [machineTechnical, setMachineTechnical] = useState(false),
    [machinePrograms, setMachinePrograms] = useState<MachineProgramInput[]>([]),
    [operationSummaries, setOperationSummaries] = useState<
      Record<string, OperationSummary>
    >({}),
    [executionStates, setExecutionStates] = useState<
      Record<string, ExecutionState>
    >({});
  const filesInput = useRef<HTMLInputElement>(null),
    projectInput = useRef<HTMLInputElement>(null),
    dragDepth = useRef(0);
  const op = project.operations.find((o) => o.id === project.selectedOperation),
    tool = project.tools.find((v) => v.id === op?.toolId);
  const fingerprint = op ? operationFingerprint(project, op) : "";
  const result =
    calculated?.fingerprint === fingerprint ? calculated.value : null;
  const notify = (text: string, level: Message["level"] = "info") =>
    setMessages((v) => [
      ...v.slice(-49),
      { id: Date.now() + Math.random(), level, text },
    ]);
  function stop() {
    job.current++;
    worker.current.cancel();
    setBusy(null);
    setPlaying(false);
  }
  function invalidate() {
    stop();
    setCalculated(null);
    setMachinePrograms([]);
    setProgress(0);
  }
  function replace(next: Project, changed = true) {
    current.current = next;
    setProject(next);
    revision.current++;
    if (changed) setDirty(true);
  }
  function edit(update: (p: Project) => Project, affectsCAM = true) {
    if (affectsCAM) {
      invalidate();
      setExecutionStates({});
      setCamEditEpoch((value) => value + 1);
    }
    let next = update(current.current);
    if (affectsCAM && next.autoLevel.map && projectPhysicalFingerprint(next) !== next.autoLevel.map.referenceFingerprint)
      next = { ...next, autoLevel: { map: invalidateHeightMap(next.autoLevel.map, "Projet, plaque ou paramètres d’usinage modifiés"), compensatedPrograms: [] } };
    replace(next);
  }
  function display(
    key: keyof DisplayPrefs,
    value: DisplayPrefs[keyof DisplayPrefs],
  ) {
    edit((p) => ({ ...p, display: { ...p.display, [key]: value } }), false);
  }
  useEffect(() => {
    let active = true;
    void storage
      .loadTools()
      .then(async (tools) => {
        if (!active) return;
        library.current = tools ?? seedTools();
        if (tools === null) await storage.saveTools(library.current);
        const next = completeDrillingTools({
          ...current.current,
          tools: revision.current === 0
            ? structuredClone(library.current)
            : mergeWorkshopTools(current.current.tools),
        });
        current.current = next;
        setProject(next);
        if (machineOpen) void preparePrograms(next, false, true);
      })
      .catch((e) => {
        if (active)
          notify(`Stockage local indisponible : ${textError(e)}`, "error");
      });
    return () => {
      active = false;
      worker.current.cancel();
    };
  }, []);
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);
  useEffect(() => {
    if (!playing || !result) return;
    let frame = 0,
      previous = performance.now();
    const tick = (now: number) => {
      const delta = Math.min(now - previous, 200) / 1000;
      previous = now;
      setProgress((p) =>
        Math.min(
          1,
          p +
            (delta * project.display.speed) /
              Math.max(1, result.estimatedSeconds),
        ),
      );
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, result, project.display.speed]);
  useEffect(() => {
    if (progress >= 1) setPlaying(false);
  }, [progress]);
  async function parse(
    next: Project,
    autoCalculate = false,
    restored = false,
    addOperations = true,
    preferredDrillLayerId?: string,
  ) {
    invalidate();
    const ticket = job.current;
    replace(next, !restored);
    setHasSaved(restored);
    setGeometry([]);
    setIssues([]);
    setBusy("import");
    try {
      const parsed = await worker.current.run<ImportResult>({
        type: "import",
        layers: next.layers,
      });
      if (ticket !== job.current) return;
      next = completeDrillingTools(next, parsed.geometry);
      let ops = next.operations.filter((operation) => operation.kind !== "cutout");
      for (const layer of parsed.layers)
        if (
          addOperations &&
          (layer.kind === "top" || layer.kind === "bottom") &&
          !ops.some((o) => o.layerId === layer.id) &&
          next.tools.length
        )
          ops.push(createOperation(layer, next.tools));
      if (addOperations)
        ops.push(...prepareDrillingOperations({ ...next, layers: parsed.layers, operations: ops }, parsed.geometry));
      ops = synchronizeOperationSides(parsed.layers, ops);
      const drillingLayer = preferredDrillLayerId ??
        (!parsed.layers.some((layer) => layer.visible && (layer.kind === "top" || layer.kind === "bottom"))
          ? parsed.layers.find((layer) => layer.visible && layer.kind === "drill")?.id
          : undefined);
      const preferredDrill = addOperations && drillingLayer
        ? drillingOperation({ ...next, operations: ops }, drillingLayer)
        : undefined;
      const ready = {
        ...current.current,
        layers: parsed.layers,
        tools: next.tools,
        operations: ops,
        selectedOperation: preferredDrill?.id ?? (ops.some((o) => o.id === next.selectedOperation)
          ? next.selectedOperation
          : (ops[0]?.id ?? "")),
      };
      replace(ready, !restored);
      if (restored) setDirty(false);
      setGeometry(parsed.geometry);
      setIssues(parsed.issues);
      setBusy(null);
      notify(
        `${parsed.geometry.length} fichier(s) lu(s), coordonnées source conservées.`,
        parsed.issues.length ? "warning" : "info",
      );
      parsed.issues.forEach((i) => notify(`${i.file} : ${i.message}`, "error"));
      if (machineOpen && addOperations)
        void preparePrograms(ready, false, true, parsed.geometry);
      else if ((autoCalculate || preferredDrill) && !parsed.issues.length && ready.selectedOperation)
        void calculate(ready);
    } catch (e) {
      if (ticket === job.current) {
        setBusy(null);
        setIssues([{ file: "Projet", message: textError(e) }]);
        notify(textError(e), "error");
      }
    }
  }
  async function importFiles(files: FileList | File[] | null) {
    if (!files?.length) return;
    if (files.length === 1 && /\.json$/i.test(files[0].name)) {
      void restoreFile(files[0]);
      return;
    }
    invalidate();
    const ticket = job.current;
    setBusy("import");
    try {
      const list = [...files];
      if (list.length > 24 || list.some((f) => f.size > 1_000_000))
        throw new Error("Maximum 24 fichiers, chacun limité à 1 Mo.");
      if (new Set(list.map((f) => f.name)).size !== list.length)
        throw new Error("Noms de fichiers dupliqués dans la sélection");
      const incoming = await Promise.all(
        list.map(async (f) => ({ name: f.name, text: await f.text() })),
      );
      if (ticket !== job.current) return;
      const next = [...current.current.layers];
      const incomingNames = new Set(incoming.map((file) => file.name));
      for (const f of incoming) {
        const old = next.find((l) => l.name === f.name);
        const layer: Layer = {
          ...f,
          id: old?.id ?? uid(),
          kind: detectKind(f),
          visible: old?.visible ?? true,
        };
        if (old) next.splice(next.indexOf(old), 1, layer);
        else next.push(layer);
      }
      if (next.length > 24) throw new Error("Maximum 24 couches par projet");
      const detected = detectKinds(next);
      for (let index = 0; index < next.length; index++) {
        const layer = next[index];
        if (incomingNames.has(layer.name) || layer.kind === "unknown")
          next[index] = {
            ...layer,
            kind: detected.get(layer.name) ?? layer.kind,
          };
      }
      const importedLayers = next.filter((layer) => incomingNames.has(layer.name));
      const preferredDrill = importedLayers.every((layer) => layer.kind === "drill") ? importedLayers[0] : undefined;
      await parse({ ...current.current, layers: next }, false, false, true, preferredDrill?.id);
    } catch (e) {
      if (ticket === job.current) {
        setBusy(null);
        notify(textError(e), "error");
      }
    }
  }
  async function loadDemo() {
    if (dirty && !window.confirm(t("confirmDiscard"))) return;
    invalidate();
    const ticket = job.current;
    setBusy("import");
    try {
      const names = [
        "demo-F_Cu.gbr",
        "demo-B_Cu.gbr",
        "demo-Edge_Cuts.gbr",
        "demo-PTH.drl",
      ];
      const layers = await Promise.all(
        names.map(async (name) => {
          const response = await fetch(
            `${import.meta.env.BASE_URL}fixtures/p1/${name}`,
          );
          if (!response.ok)
            throw new Error("Circuit de démonstration indisponible");
          const f = { name, text: await response.text() };
          return { ...f, id: uid(), kind: detectKind(f), visible: true };
        }),
      );
      if (ticket === job.current)
        await parse(
          {
            ...newProject(current.current.tools),
            name: "Carte de démonstration",
            layers,
          },
          true,
        );
    } catch (e) {
      if (ticket === job.current) {
        setBusy(null);
        notify(textError(e), "error");
      }
    }
  }
  async function loadCoupon() {
    if (dirty && !window.confirm(t("confirmDiscard"))) return;
    invalidate();
    const ticket = job.current;
    setBusy("import");
    try {
      const names = [
        "coupon-F_Cu.gbr",
        "coupon-B_Cu.gbr",
        "coupon-Edge_Cuts.gbr",
        "coupon-PTH.drl",
        "coupon-NPTH.drl",
        "coupon-job.gbrjob",
      ];
      const sources = await Promise.all(
        names.map(async (name) => {
          const response = await fetch(
            `${import.meta.env.BASE_URL}fixtures/p2/${name}`,
          );
          if (!response.ok) throw new Error("Coupon technique indisponible");
          return { name, text: await response.text() };
        }),
      );
      const kinds = detectKinds(sources),
        layers = sources.map((source) => ({
          ...source,
          id: uid(),
          kind: kinds.get(source.name) ?? detectKind(source),
          visible: true,
        }));
      if (ticket !== job.current) return;
      const next = newProject(current.current.tools);
      next.name = "Coupon asymétrique";
      next.layers = layers;
      next.manufacturing = {
        ...next.manufacturing,
        stockConfigured: true,
        stockWidth: 90,
        stockHeight: 70,
        stockThickness: 1.6,
        copperThickness: 0.035,
      };
      const top = layers.find((layer) => layer.kind === "top")!,
        drill = layers.find((layer) => layer.name === "coupon-PTH.drl")!,
        npth = layers.find((layer) => layer.name === "coupon-NPTH.drl")!;
      next.operations = [
        createOperation(top, next.tools, "isolation"),
        ...[0.8, 1, 1.2].map((diameter) =>
          createOperation(drill, next.tools, "drill", diameter),
        ),
        createOperation(npth, next.tools, "drill", 3.2),
      ];
      next.selectedOperation = next.operations[0].id;
      await parse(next, true, false, false);
    } catch (error) {
      if (ticket === job.current) {
        setBusy(null);
        notify(textError(error), "error");
      }
    }
  }
  async function calculate(p = current.current) {
    const selected = p.operations.find((o) => o.id === p.selectedOperation);
    if (!selected) return;
    if (!developerMode && selected.kind === "cutout") {
      notify("Edge.Cuts est une référence physique : aucune découpe n’est préparée.", "warning");
      return;
    }
    invalidate();
    const ticket = job.current,
      key = operationFingerprint(p, selected);
    setBusy("calculate");
    try {
      const value = await worker.current.run<WorkshopResult>({
        type: "calculate",
        project: p,
        operationId: selected.id,
      });
      if (ticket !== job.current) return;
      const pathCount =
        selected.kind === "drill"
          ? value.cam.board.drills.length
          : value.cam.analysis.segments.filter(
              (segment) =>
                !segment.rapid && Math.min(segment.from.z, segment.to.z) < 0,
            ).length;
      setCalculated({ fingerprint: key, value });
      setOperationSummaries((summaries) => ({
        ...summaries,
        [selected.id]: {
          fingerprint: key,
          pathCount,
          estimatedSeconds: value.estimatedSeconds,
          ready: value.cam.exportAllowed,
          error: value.cam.exportAllowed
            ? undefined
            : value.cam.warnings[0] ?? "Contrôle géométrique bloquant",
        },
      }));
      if (machineOpen) {
        const selectedTool = p.tools.find(
          (candidate) => candidate.id === selected.toolId,
        );
        const refreshedProgram: MachineProgramInput = {
          boardOutline: outlineInWorkCoordinates(p.layers, geometry, p.manufacturing, selected.side),
          operationId: selected.id,
          operationName: selected.name,
          name: value.programName,
          text: value.cam.gcode,
          toolDiameter: cuttingDiameter(selectedTool, selected),
          toolId: selected.toolId,
          toolName: selectedTool?.name ?? "Outil absent",
          toolKind: selectedTool?.kind,
          toolReference: selectedTool?.reference,
          toolAngle: selectedTool?.angle ?? 0,
          toolTipDiameter: selectedTool?.tipDiameter ?? 0,
          kind: selected.kind,
          cutSide: selected.params.cutSide,
          targetDiameter: selected.params.targetDiameter,
          pathCount,
          estimatedSeconds: value.estimatedSeconds,
          parameters: selected.params,
          blockedReason: value.cam.exportAllowed
            ? undefined
            : value.cam.warnings[0] ?? "Contrôle géométrique bloquant",
        };
        setMachinePrograms((programs) => {
          const index = programs.findIndex(
            (program) => program.operationId === selected.id,
          );
          if (index < 0) return [...programs, refreshedProgram];
          const next = [...programs];
          next[index] = refreshedProgram;
          return next;
        });
      }
      setBusy(null);
      notify(
        value.cam.exportAllowed
          ? "Parcours calculé : contrôles logiciels réussis."
          : "Parcours calculé avec erreurs : export bloqué.",
        value.cam.exportAllowed ? "info" : "error",
      );
    } catch (e) {
      if (ticket === job.current) {
        setBusy(null);
        const reason = textError(e);
        setOperationSummaries((summaries) => ({ ...summaries, [selected.id]: { fingerprint: key, ready: false, pathCount: 0, estimatedSeconds: 0, error: reason } }));
        if (machineOpen) setMachinePrograms((programs) => [...programs.filter((item) => item.operationId !== selected.id), {
          operationId: selected.id, operationName: selected.name, name: selected.name,
          text: "", kind: selected.kind, toolId: selected.toolId,
          toolName: p.tools.find((item) => item.id === selected.toolId)?.name,
          targetDiameter: selected.params.targetDiameter, blockedReason: reason,
        }]);
        notify(reason, "error");
      }
    }
  }
  function updateParams(key: keyof Machining, value: number) {
    edit((p) => ({
      ...p,
      operations: p.operations.map((o) =>
        o.id === p.selectedOperation
          ? { ...o, params: { ...o.params, [key]: value } }
          : o,
      ),
    }));
  }
  function selectTool(toolId: string) {
    const selectedTool = current.current.tools.find((candidate) => candidate.id === toolId);
    if (!selectedTool || !op || !isToolCompatibleWithOperation(selectedTool, op.kind)) return;
    edit((p) => ({
      ...p,
      operations: p.operations.map((operation) =>
        operation.id === op.id ? applyToolProfile(operation, selectedTool) : operation,
      ),
    }));
  }
  function updateTool(key: "angle" | "tipDiameter" | "diameter", value: number) {
    if (!tool) return;
    edit((p) => ({
      ...p,
      tools: p.tools.map((v) =>
        v.id === tool.id ? { ...v, [key]: value } : v,
      ),
    }));
  }
  function downloadProject() {
    const snapshot = { ...current.current, updatedAt: new Date().toISOString() };
    try {
      download(`${fileStem(snapshot.name)}.ale-pcb.json`, encodeProject(snapshot));
      replace(snapshot, false);
      setDirty(false);
      setHasSaved(true);
      notify(t("downloadProjectOk"));
    } catch (e) {
      notify(`Téléchargement du projet impossible : ${textError(e)}`, "error");
    }
  }
  async function openList() {
    setDialog("open");
    try {
      setSavedProjects(await storage.listProjects());
    } catch (e) {
      notify(textError(e), "error");
    }
  }
  const mayDiscard = () => !dirty || window.confirm(t("confirmDiscard"));
  async function openSaved(id: string) {
    if (!mayDiscard()) return;
    try {
      const stored = await storage.loadProject(id), p = { ...stored, tools: mergeWorkshopTools(stored.tools) };
      setDialog(null);
      await parse(p, false, true, false);
    } catch (e) {
      notify(textError(e), "error");
    }
  }
  async function restoreFile(file: File) {
    if (!mayDiscard()) return;
    try {
      if (file.size > 24_000_000) throw new Error("Projet supérieur à 24 Mo");
      const decoded = decodeProject(await file.text()), p = { ...decoded, tools: mergeWorkshopTools(decoded.tools) };
      setDialog(null);
      await parse(p, false, true, false);
      notify("Fichier projet ouvert.");
    } catch (e) {
      notify(`Projet refusé : ${textError(e)}`, "error");
    }
  }
  function makeNew() {
    if (!mayDiscard()) return;
    invalidate();
    replace(newProject(library.current), false);
    setGeometry([]);
    setIssues([]);
    setDirty(false);
    setHasSaved(false);
    setMessages([]);
  }
  function removeLayer(id: string) {
    const p = current.current,
      operations = p.operations.filter((o) => o.layerId !== id);
    void parse({
      ...p,
      layers: p.layers.filter((l) => l.id !== id),
      operations,
      selectedOperation: operations.some((o) => o.id === p.selectedOperation)
        ? p.selectedOperation
        : (operations[0]?.id ?? ""),
    });
  }
  function selectDrillFile(layerId: string) {
    const p = current.current;
    const existing = drillingOperation(p, layerId);
    const layers = p.layers.map((layer) => layer.id === layerId ? { ...layer, visible: true } : layer);
    if (existing) {
      edit((value) => ({ ...value, layers, selectedOperation: existing.id }), false);
      return;
    }
    const operations = synchronizeOperationSides(layers, [
      ...p.operations, ...prepareDrillingOperations(p, geometry, layerId),
    ]);
    const drill = drillingOperation({ ...p, operations }, layerId);
    if (!drill) {
      notify("Aucun diamètre de perçage exploitable dans ce fichier.", "warning");
      return;
    }
    edit((value) => ({ ...value, layers, operations, selectedOperation: drill.id }));
  }
  function setLayerVisibility(id: string, visible: boolean) {
    edit((p) => {
      const layers = p.layers.map((layer) => layer.id === id ? { ...layer, visible } : layer);
      const selected = p.operations.find((operation) => operation.id === p.selectedOperation);
      const selectedLayer = layers.find((layer) => layer.id === selected?.layerId);
      const visibleCopper = layers.some((layer) => layer.visible && (layer.kind === "top" || layer.kind === "bottom"));
      const visibleDrill = layers.find((layer) => layer.visible && layer.kind === "drill");
      const drill = !visibleCopper && !selectedLayer?.visible && visibleDrill
        ? drillingOperation(p, visibleDrill.id)
        : undefined;
      return { ...p, layers, selectedOperation: drill?.id ?? p.selectedOperation };
    }, false);
  }
  function addOperation(kind: OperationKind = newOperationKind) {
    const p = current.current,
      layer = p.layers.find((candidate) =>
        kind === "drill"
          ? candidate.kind === "drill"
          : kind === "cutout"
            ? candidate.kind === "outline"
            : candidate.kind === "top" || candidate.kind === "bottom",
      );
    if (!layer || !p.tools.length) {
      notify(
        kind === "drill"
          ? "Importez un fichier Excellon et créez les forets nécessaires."
          : kind === "cutout"
            ? "Importez Edge.Cuts en Gerber et créez une fraise cylindrique."
            : "Importez une couche cuivre et créez un outil.",
        "warning",
      );
      return;
    }
    if (kind === "drill") {
      selectDrillFile(layer.id);
      return;
    }
    const operation = createOperation(layer, p.tools, kind);
    const operations = synchronizeOperationSides(p.layers, [
      ...p.operations,
      operation,
    ]);
    edit((p) => ({
      ...p,
      operations,
      selectedOperation: operation.id,
    }));
  }
  async function exportManufacturingPackage() {
    stop();
    const ticket = job.current;
    setBusy("package");
    try {
      const bundle = await worker.current.run<ManufacturingPackage>({
        type: "package",
        project: developerMode ? current.current : {
          ...current.current,
          operations: current.current.operations.filter((operation) => operation.kind !== "cutout"),
        },
      });
      if (ticket !== job.current) return;
      const projectText = encodeProject(current.current),
        zip = makeZip([
          ...bundle.programs.map((program) => ({
            name: `gcode/${program.fileName}`,
            data: program.gcode,
          })),
          { name: "RAPPORT_CONTROLE.md", data: bundle.report },
          { name: "LISTE_OUTILS.csv", data: bundle.toolList },
          { name: "projet.ale-pcb.json", data: projectText },
        ]);
      downloadBlob(
        `${fileStem(current.current.name)}-fabrication.zip`,
        zip,
      );
      setBusy(null);
      setDialog(null);
      notify(
        `Fabrication exportée : ${bundle.programs.length} programme(s), rapport et outils.`,
      );
    } catch (error) {
      if (ticket === job.current) {
        setBusy(null);
        notify(textError(error), "error");
      }
    }
  }
  async function preparePrograms(
    preparedProject = current.current,
    openAfter = false,
    silent = false,
    projectGeometry = geometry,
  ) {
    stop();
    const ticket = job.current;
    setBusy("package");
    const programs: MachineProgramInput[] = [];
    const summaries: Record<string, OperationSummary> = {
      ...operationSummaries,
    };
    for (const operation of preparedProject.operations.filter((item) => developerMode || item.kind !== "cutout")) {
      const fingerprint = operationFingerprint(preparedProject, operation);
      const selectedTool = preparedProject.tools.find(
        (candidate) => candidate.id === operation.toolId,
      );
      try {
        const value = await worker.current.run<WorkshopResult>({
          type: "calculate",
          project: preparedProject,
          operationId: operation.id,
        });
        if (ticket !== job.current) return;
        const pathCount =
          operation.kind === "drill"
            ? value.cam.board.drills.length
            : value.cam.analysis.segments.filter(
                (segment) =>
                  !segment.rapid &&
                  Math.min(segment.from.z, segment.to.z) < 0,
              ).length;
        summaries[operation.id] = {
          fingerprint,
          pathCount,
          estimatedSeconds: value.estimatedSeconds,
          ready: value.cam.exportAllowed,
          error: value.cam.exportAllowed
            ? undefined
            : value.cam.warnings[0] ?? "Contrôle géométrique bloquant",
        };
        programs.push({
          boardOutline: outlineInWorkCoordinates(preparedProject.layers, projectGeometry, preparedProject.manufacturing, operation.side),
          operationId: operation.id,
          operationName: operation.name,
          name: value.programName,
          text: value.cam.gcode,
          toolDiameter: cuttingDiameter(selectedTool, operation),
          toolId: operation.toolId,
          toolName: selectedTool?.name ?? "Outil absent",
          toolKind: selectedTool?.kind,
          toolReference: selectedTool?.reference,
          toolAngle: selectedTool?.angle ?? 0,
          toolTipDiameter: selectedTool?.tipDiameter ?? 0,
          kind: operation.kind,
          cutSide: operation.params.cutSide,
          targetDiameter: operation.params.targetDiameter,
          pathCount,
          estimatedSeconds: value.estimatedSeconds,
          parameters: operation.params,
          blockedReason: value.cam.exportAllowed
            ? undefined
            : summaries[operation.id].error,
        });
      } catch (error) {
        const reason = textError(error);
        summaries[operation.id] = {
          fingerprint,
          pathCount: 0,
          estimatedSeconds: 0,
          ready: false,
          error: reason,
        };
        programs.push({
          operationId: operation.id,
          operationName: operation.name,
          name: operation.name,
          text: "",
          toolDiameter: cuttingDiameter(selectedTool, operation),
          toolId: operation.toolId,
          toolName: selectedTool?.name ?? "Outil absent",
          toolKind: selectedTool?.kind,
          toolReference: selectedTool?.reference,
          kind: operation.kind,
          cutSide: operation.params.cutSide,
          targetDiameter: operation.params.targetDiameter,
          pathCount: 0,
          estimatedSeconds: 0,
          parameters: operation.params,
          blockedReason: reason,
        });
      }
    }
    if (ticket !== job.current) return;
    setOperationSummaries(summaries);
    setMachinePrograms(programs);
    setBusy(null);
    if (openAfter) setMachineOpen(true);
    const ready = programs.filter((program) => !program.blockedReason).length;
    if (!silent)
      notify(
        `${ready}/${programs.length} opération(s) préparée(s) dans le référentiel commun.`,
        ready === programs.length ? "info" : "warning",
      );
  }
  async function prepareCompleteManufacturing() {
    const operations = prepareManufacturingChain(current.current, geometry);
    const next = {
      ...current.current,
      operations,
      selectedOperation:
        operations.find((operation) => operation.kind === "isolation")?.id ??
        operations[0]?.id ??
        "",
    };
    edit(() => next);
    setExecutionStates(
      Object.fromEntries(
        operations.map((operation) => [operation.id, "pending"]),
      ),
    );
    await preparePrograms(next, false);
  }
  async function openMachineWorkspace() {
    await preparePrograms(current.current, true);
  }
  function resize(
    event: React.PointerEvent<HTMLDivElement>,
    side: "leftWidth" | "rightWidth",
  ) {
    const start = event.clientX,
      value = current.current.display[side],
      target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const move = (e: PointerEvent) =>
      display(
        side,
        Math.max(
          side === "leftWidth" ? 220 : 260,
          Math.min(
            480,
            value + (e.clientX - start) * (side === "leftWidth" ? 1 : -1),
          ),
        ),
      );
    const end = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", end);
      target.removeEventListener("pointercancel", end);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", end);
    target.addEventListener("pointercancel", end);
  }
  const params = op?.params ?? DEFAULT_PARAMS,
    compatibleTools = op
      ? project.tools.filter((candidate) => isToolCompatibleWithOperation(candidate, op.kind))
      : [],
    diameter =
      tool?.kind === "vbit"
        ? tool.tipDiameter +
          2 * params.depth * Math.tan((tool.angle * Math.PI) / 360)
        : (tool?.diameter ?? 0);
  const unknown = project.layers.some((l) => l.kind === "unknown"),
    canCalculate =
      !!op &&
      !busy &&
      !issues.length &&
      !unknown &&
      geometry.length === project.layers.length;
  const canExport =
    !!result?.cam.exportAllowed && !busy && !issues.length && !unknown;
  const status = busy
    ? t("computing")
    : result
      ? result.cam.exportAllowed
        ? t("valid")
        : t("blocked")
      : project.layers.length
        ? t("stale")
        : t("none");
  const position = result ? simulationPosition(result, progress) : null;
  const diagnosticWarnings = geometry.flatMap((g) =>
    g.warnings.map(
      (w) => `${project.layers.find((l) => l.id === g.id)?.name} : ${w}`,
    ),
  );
  useEffect(() => {
    if (!camEditEpoch || !machineOpen) return;
    const timer = window.setTimeout(() => {
      const snapshot = current.current;
      const hasUnknownLayer = snapshot.layers.some((layer) => layer.kind === "unknown");
      const parsedLayerCount = snapshot.layers.filter((layer) => layer.kind !== "job").length;
      if (
        snapshot.operations.length &&
        !issues.length &&
        !hasUnknownLayer &&
        geometry.length >= parsedLayerCount
      )
        void preparePrograms(snapshot, false, true);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [camEditEpoch]);
  return (
    <main
      className="atelier"
      onDragEnter={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          dragDepth.current++;
          setDrop(true);
        }
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) e.preventDefault();
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (!dragDepth.current) setDrop(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        dragDepth.current = 0;
        setDrop(false);
        void importFiles(e.dataTransfer.files);
      }}
    >
      <header className="app-header">
        <div className="identity">
          <span className="ale-word">ALE</span>
          <div>
            <h1>PCB Studio</h1>
            <span>{t("workshop")}</span>
          </div>
        </div>
        <div className="project-title">
          <input
            aria-label={t("nameProject")}
            value={project.name}
            maxLength={200}
            onChange={(e) =>
              edit((p) => ({ ...p, name: e.target.value }), false)
            }
          />
          <span className={dirty ? "unsaved" : ""}>
            {dirty
              ? t("dirty")
              : hasSaved
                ? t("saved")
                : "Projet non enregistré"}
          </span>
        </div>
        <div className="mode-pill">
          <i />
          {machineOpen ? "CNC intégrée" : t("simulation")}
        </div>
      </header>
      <nav className="command-bar" aria-label="Actions du projet">
        <div>
          {(
            ["new", "open", "save", "import", "settings"] as const
          ).map((key) => (
            <button
              key={key}
              className={key === "save" ? "command-save" : ""}
              title={key === "save" ? "Télécharger un fichier .ale-pcb.json" : undefined}
              disabled={key === "save" && busy === "import"}
              onClick={() => {
                if (key === "new") makeNew();
                if (key === "open") void openList();
                if (key === "save") downloadProject();
                if (key === "import") filesInput.current?.click();
                if (key === "settings") setDialog("settings");
              }}
            >
              {key === "import" ? "Importer Gerber" : t(key)}
            </button>
          ))}
          {!machineOpen && (
            <button disabled={!!busy} onClick={() => void openMachineWorkspace()}>
              Connexion CNC
            </button>
          )}
        </div>
        <span>{t("localOnly")}</span>
      </nav>
      <input
        ref={filesInput}
        hidden
        type="file"
        multiple
        aria-label="Importer Gerber et Excellon"
        accept=".gbr,.ger,.gerber,.gtl,.gbl,.gko,.gm1,.drl,.xln,.exc,.gbrjob,.json"
        onChange={(e) => {
          void importFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={projectInput}
        hidden
        type="file"
        accept=".json"
        aria-label="Importer une sauvegarde ALE"
        onChange={(e) => {
          if (e.target.files?.[0]) void restoreFile(e.target.files[0]);
          e.target.value = "";
        }}
      />
      <div
        className="atelier-grid"
        style={
          {
            "--left-width": `${project.display.leftWidth}px`,
            "--right-width": `${project.display.rightWidth}px`,
          } as CSSProperties
        }
      >
        <aside className="project-panel">
          <div className="section-heading">
            <h2>{t("project")}</h2>
            <span>{project.layers.length} fichiers</span>
          </div>
          <h3>{t("files")}</h3>
          {!project.layers.length && (
            <p className="muted">Les fichiers importés apparaîtront ici.</p>
          )}
          <div className="layer-tree">
            {project.layers.map((layer) => (
              <div
                className={`layer-item ${layer.kind}`}
                key={layer.id}
                data-testid={`layer-${layer.name}`}
              >
                <div className="layer-row">
                  <input
                    type="checkbox"
                    aria-label={`Visibilité ${layer.name}`}
                    checked={layer.visible}
                    onChange={(e) => setLayerVisibility(layer.id, e.target.checked)}
                  />
                  <span className={`layer-dot ${layer.kind}`} />
                  <span title={layer.name}>{layer.name}</span>
                  <button
                    className="icon-button"
                    disabled={!!busy}
                    aria-label={`Supprimer ${layer.name}`}
                    onClick={() => removeLayer(layer.id)}
                  >
                    ×
                  </button>
                </div>
                <div className="layer-meta">
                  <select
                    aria-label={`Rôle ${layer.name}`}
                    value={layer.kind}
                    disabled={!!busy}
                    onChange={(e) =>
                      void parse({
                        ...current.current,
                        layers: current.current.layers.map((l) =>
                          l.id === layer.id
                            ? { ...l, kind: e.target.value as LayerKind }
                            : l,
                        ),
                      })
                    }
                  >
                    {(
                      [
                        "top",
                        "bottom",
                        "drill",
                        "outline",
                        "job",
                        "unknown",
                      ] as const
                    ).map((k) => (
                      <option value={k} key={k}>
                        {kindLabel(k)}
                      </option>
                    ))}
                  </select>
                  <span>
                    {geometry.find((g) => g.id === layer.id)?.units ?? "—"} → mm
                  </span>
                  {layer.kind === "drill" && <button disabled={!!busy} onClick={() => selectDrillFile(layer.id)}>
                    Percer ce fichier
                  </button>}
                </div>
                {issues
                  .filter((i) => i.file === layer.name)
                  .map((i, index) => (
                    <p className="error-inline" key={index}>
                      {i.message}
                    </p>
                  ))}
              </div>
            ))}
          </div>
          <div className="operation-heading">
            <h3>{t("operations")}</h3>
            <select
              aria-label="Type de nouvelle opération"
              value={newOperationKind}
              onChange={(event) =>
                setNewOperationKind(event.target.value as OperationKind)
              }
            >
              <option value="isolation">Isolation</option>
              <option value="clear">Dégagement cuivre</option>
              <option value="drill">Perçages par diamètre</option>
              {developerMode && <option value="cutout">Découpe (outil technique)</option>}
            </select>
            <button
              className="icon-button"
              aria-label={t("addOperation")}
              onClick={() => addOperation()}
            >
              ＋
            </button>
          </div>
          <button
            className="full-width manufacturing-chain-button"
            disabled={!!busy || !project.layers.some((layer) => layer.kind === "top" || layer.kind === "bottom")}
            onClick={() => void prepareCompleteManufacturing()}
          >
            Préparer la gravure et les perçages
          </button>
          <div className="operation-list">
            {project.operations.map((o, index) => {
              const selectedTool = project.tools.find(
                (candidate) => candidate.id === o.toolId,
              );
              const summary = operationSummaries[o.id];
              const currentSummary =
                summary?.fingerprint === operationFingerprint(project, o)
                  ? summary
                  : undefined;
              const execution = executionStates[o.id] ?? "pending";
              return (
              <div className={o.id === op?.id ? "selected" : ""} key={o.id}>
                <button
                  aria-label={`Sélectionner ${o.name}`}
                  aria-pressed={o.id === op?.id}
                  onClick={() =>
                    edit((p) => ({ ...p, selectedOperation: o.id }), false)
                  }
                >
                  <span>{String(index + 1).padStart(2, "0")}</span>
                  <strong>{o.name}</strong>
                  <small>
                    {selectedTool?.name ?? "Outil absent"} · {o.side}
                  </small>
                  <small>
                    {o.kind === "drill"
                      ? `Ø${o.params.targetDiameter.toFixed(3)} mm · profondeur ${o.params.depth.toFixed(2)} mm`
                      : `profondeur ${o.params.depth.toFixed(2)} mm · avance ${o.params.feedXY} mm/min`}
                  </small>
                  <small>
                    {currentSummary
                      ? `${currentSummary.pathCount} ${o.kind === "drill" ? "trou(s)" : "trajectoire(s)"} · ${Math.ceil(currentSummary.estimatedSeconds)} s · ${currentSummary.ready ? "prête" : "bloquée"}`
                      : "À calculer"}
                    {` · exécution ${execution === "completed" ? "terminée" : execution === "failed" ? "échouée" : execution === "interrupted" ? "interrompue" : "en attente"}`}
                  </small>
                </button>
                <button
                  className="icon-button"
                  aria-label={`Supprimer l’opération ${index + 1}`}
                  onClick={() =>
                    edit((p) => {
                      const operations = p.operations.filter(
                        (v) => v.id !== o.id,
                      );
                      return {
                        ...p,
                        operations,
                        selectedOperation:
                          p.selectedOperation === o.id
                            ? (operations[0]?.id ?? "")
                            : p.selectedOperation,
                      };
                    })
                  }
                >
                  ×
                </button>
              </div>
              );
            })}
          </div>
          <button className="full-width" onClick={() => setDialog("tools")}>
            {t("tools")}
          </button>
          {developerMode&&<details className="developer-tools">
            <summary>Outils techniques et exemples</summary>
          <div className="sample-card">
            <span>{t("samples")}</span>
            <p>Une carte, quatre couches alignées, des valeurs d’essai.</p>
            <button disabled={!!busy} onClick={() => void loadDemo()}>
              Charger la carte de démonstration
            </button>
            <p>
              Coupon KiCad asymétrique : deux faces, quatre diamètres et découpe
              intérieure/extérieure.
            </p>
            <button disabled={!!busy} onClick={() => void loadCoupon()}>
              Charger le coupon de fabrication
            </button>
          </div>
          <a className="lab-link" href="?mode=qualification">
            {t("lab")} ↗
          </a>
          {!machineOpen && <button
            className="full-width"
            onClick={() => {
              setMachineTechnical(true);
              void openMachineWorkspace();
            }}
          >
            Ouvrir le simulateur technique
          </button>}
          </details>}
        </aside>
        <div
          className="panel-resizer"
          role="separator"
          aria-label="Largeur du panneau projet"
          aria-orientation="vertical"
          aria-valuemin={220}
          aria-valuemax={480}
          aria-valuenow={project.display.leftWidth}
          tabIndex={0}
          onPointerDown={(e) => resize(e, "leftWidth")}
          onKeyDown={(e) => {
            if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
              e.preventDefault();
              display(
                "leftWidth",
                Math.max(
                  220,
                  Math.min(
                    480,
                    project.display.leftWidth +
                      (e.key === "ArrowRight" ? 10 : -10),
                  ),
                ),
              );
            }
          }}
        />
        <section className="center-panel">
          <div className="canvas-heading">
            <div>
              <span className="eyebrow">VUE DU CIRCUIT</span>
              <h2>{project.name || "Projet"}</h2>
            </div>
            <span
              role="status"
              aria-label="État du calcul"
              className={`calculation-state ${result && !canExport ? "danger" : ""}`}
            >
              {status}
            </span>
          </div>
          <BoardStage
            layers={project.layers}
            geometry={geometry}
            result={result}
            progress={progress}
            display={project.display}
            manufacturing={project.manufacturing}
            operation={op}
            setDisplay={display}
          />
          <section className="playback-panel">
            <div className="playback-title">
              <h3>Simulation du G-Code</h3>
              <span>
                {position
                  ? position.rapid
                    ? "Déplacement rapide"
                    : "Usinage simulé"
                  : "Aucun mouvement calculé"}
              </span>
            </div>
            <div className="playback-controls">
              <button
                className="primary"
                disabled={!result || !!busy}
                onClick={() => {
                  if (progress >= 1) setProgress(0);
                  setPlaying(!playing);
                }}
              >
                {playing ? t("pause") : t("play")}
              </button>
              <button
                disabled={!result}
                aria-label={t("reset")}
                onClick={() => {
                  setPlaying(false);
                  setProgress(0);
                }}
              >
                ↺
              </button>
              <input
                aria-label="Progression de simulation"
                type="range"
                min={0}
                max={1000}
                disabled={!result}
                value={progress * 1000}
                onChange={(e) => {
                  setPlaying(false);
                  setProgress(e.target.valueAsNumber / 1000);
                }}
              />
              <output data-testid="simulation-progress">
                {Math.round(progress * 100)} %
              </output>
              <label className="speed-select">
                {t("speed")}
                <select
                  aria-label={t("speed")}
                  value={project.display.speed}
                  onChange={(e) => display("speed", Number(e.target.value))}
                >
                  {[0.25, 0.5, 1, 2, 4, 8].map((v) => (
                    <option value={v} key={v}>
                      ×{v}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="position-readout" data-testid="tool-position">
              {(["x", "y", "z"] as const).map((axis) => (
                <span key={axis}>
                  {axis.toUpperCase()}{" "}
                  <b>{position?.[axis].toFixed(3) ?? "—"}</b>
                </span>
              ))}
              <small>
                mm · rapides estimés à 600 mm/min, sans accélération
              </small>
            </div>
          </section>
        </section>
        <div
          className="panel-resizer"
          role="separator"
          aria-label="Largeur du panneau paramètres"
          aria-orientation="vertical"
          aria-valuemin={260}
          aria-valuemax={480}
          aria-valuenow={project.display.rightWidth}
          tabIndex={0}
          onPointerDown={(e) => resize(e, "rightWidth")}
          onKeyDown={(e) => {
            if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
              e.preventDefault();
              display(
                "rightWidth",
                Math.max(
                  260,
                  Math.min(
                    480,
                    project.display.rightWidth +
                      (e.key === "ArrowLeft" ? 10 : -10),
                  ),
                ),
              );
            }
          }}
        />
        <aside className="parameters-panel">
          <div className="section-heading">
            <h2>
              {op?.kind === "drill"
                ? "Paramètres de perçage"
                : op?.kind === "cutout"
                  ? "Paramètres de découpe"
                  : op?.kind === "clear"
                    ? "Dégagement du cuivre"
                    : "Paramètres d’isolation"}
            </h2>
          </div>
          {op ? (
            <>
              <details className="secondary-parameters">
                <summary>Paramètres avancés</summary>
              <label className="field">
                {t("selectedOperation")}
                <select
                  aria-label={t("selectedOperation")}
                  value={op.id}
                  onChange={(e) =>
                    edit((p) => ({ ...p, selectedOperation: e.target.value }), false)
                  }
                >
                  {project.operations.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
              <section className="operation-tool-selector" aria-label="Outil de l’opération">
                <label className="field">
                  Outil d’usinage
                  <select
                    aria-label="Outil d’usinage"
                    value={tool?.id ?? ""}
                    onChange={(event) => selectTool(event.target.value)}
                  >
                    <optgroup label="Mes outils">
                      {compatibleTools
                        .filter((candidate) => candidate.category === "my-tools" || (!candidate.category && !candidate.example))
                        .map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name} · {candidate.reference ?? "sans référence"}</option>)}
                    </optgroup>
                    <optgroup label="Autres outils compatibles">
                      {compatibleTools
                        .filter((candidate) => candidate.category === "examples" || (!candidate.category && candidate.example))
                        .map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
                    </optgroup>
                  </select>
                </label>
                {tool && <div className="selected-tool-card" data-testid="selected-operation-tool">
                  <strong>{tool.name}</strong>
                  <span>Référence : <b>{tool.reference ?? "non renseignée"}</b></span>
                  <span>{tool.kind === "vbit" ? `Pointe V ${tool.angle}° · extrémité ${tool.tipDiameter} mm` : `${tool.kind === "drill" ? "Foret" : "Fraise"} · diamètre de coupe ${tool.diameter} mm`}</span>
                  <span>Avance {tool.feedXY} mm/min · plongée {tool.feedZ} mm/min{tool.presetDepth !== undefined ? ` · profondeur enregistrée ${tool.presetDepth} mm` : ""}</span>
                  <em>{tool.experimental ? "Paramètres expérimentaux et modifiables" : t("example")}</em>
                </div>}
                <button type="button" className="full-width" onClick={() => setDialog("tools")}>Ouvrir la bibliothèque d’outils</button>
              </section>
              <label className="field">
                Couche source
                <select
                  aria-label="Couche de l’opération"
                  value={op.layerId}
                  onChange={(e) => {
                    edit((p) => ({
                      ...p,
                      operations: synchronizeOperationSides(
                        p.layers,
                        p.operations.map((o) =>
                          o.id === op.id
                            ? { ...o, layerId: e.target.value }
                            : o,
                        ),
                      ),
                    }));
                  }}
                >
                  {project.layers
                    .filter((layer) =>
                      op.kind === "drill"
                        ? layer.kind === "drill"
                        : op.kind === "cutout"
                          ? layer.kind === "outline"
                          : layer.kind === "top" || layer.kind === "bottom",
                    )
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                </select>
              </label>
              <div className="field derived-field">
                <span>Face physique à usiner</span>
                <output aria-label="Face d’usinage">
                  {op.side === "bottom" ? "Dessous · B.Cu" : "Dessus · F.Cu"}
                </output>
                <small>
                  Déduite du rôle de la couche cuivre
                  {singleCopperSide(project.layers)
                    ? " et appliquée aux perçages et au contour"
                    : ""}
                  .
                </small>
              </div>
              {op.side === "bottom" && (
                <section className="transform-control">
                  <label className="field">
                    Transformation pour la fabrication
                    <select
                      aria-label="Transformation B.Cu"
                      value={project.manufacturing.bottomTransform}
                      onChange={(event) =>
                        edit((p) => ({
                          ...p,
                          manufacturing: {
                            ...p.manufacturing,
                            bottomTransform: event.target.value as CopperTransform,
                          },
                        }))
                      }
                    >
                      <option value="none">
                        Aucune transformation — fichier déjà orienté pour l’usinage
                      </option>
                      <option value="mirror-x">
                        Miroir horizontal — retournement gauche/droite (recommandé B.Cu standard)
                      </option>
                      <option value="mirror-y">
                        Miroir vertical — retournement haut/bas
                      </option>
                    </select>
                  </label>
                  <p className="effective-transform" data-testid="effective-transform">
                    Transformation effective : <strong>{copperTransformLabel(project.manufacturing.bottomTransform)}</strong>
                  </p>
                  {project.manufacturing.bottomTransform === "none" && (
                    <p className="recommendation">
                      Pour un Gerber B.Cu standard non préalablement inversé, utilisez le miroir horizontal.
                    </p>
                  )}
                </section>
              )}
              <fieldset disabled={busy === "import"}>
                <legend>Géométrie de l’outil</legend>
                <div className="paired-fields">
                  {(tool?.kind === "vbit" ? (["angle", "tipDiameter", "diameter"] as const) : (["diameter"] as const)).map((key) => (
                    <label className="field" key={key}>
                      {key === "diameter" ? "Diamètre de coupe" : t(key)}
                      <div className="number-field">
                        <input
                          aria-label={key === "diameter" ? "Diamètre de coupe de l’outil" : t(key)}
                          type="number"
                          step={key === "angle" ? 1 : 0.01}
                          value={
                            tool && !Number.isNaN(tool[key]) ? tool[key] : ""
                          }
                          onChange={(e) =>
                            updateTool(key, e.target.valueAsNumber)
                          }
                        />
                        <span>{key === "angle" ? "°" : "mm"}</span>
                      </div>
                    </label>
                  ))}
                </div>
                {op.kind === "isolation" && <div className="effective-diameter">
                  <span>Diamètre effectif théorique</span>
                  <strong data-testid="effective-diameter">
                    {Number.isFinite(diameter) ? diameter.toFixed(4) : "—"}{" "}
                    <small>mm</small>
                  </strong>
                  <code>D = d + 2h × tan(α / 2)</code>
                </div>}
              </fieldset>
              </details>
              <fieldset disabled={busy === "import"}>
                <legend>
                  {op.kind === "drill"
                    ? `Perçage Ø${params.targetDiameter.toFixed(3)} mm`
                    : op.kind === "cutout"
                      ? "Découpe compensée"
                      : op.kind === "clear"
                        ? "Dégagement"
                        : "Gravure"}
                </legend>
                {((
                  op.kind === "isolation"
                    ? [
                        "depth",
                        "passes",
                        "width",
                        "feedXY",
                        "feedZ",
                        "spindle",
                        "safeZ",
                      ]
                    : op.kind === "drill"
                      ? [
                          "targetDiameter",
                          "depth",
                          ...(project.manufacturing.stockThickness > 0 ? ["martyrPenetration"] : []),
                          "peckDepth",
                          "feedZ",
                          "spindle",
                          "safeZ",
                        ]
                      : op.kind === "cutout"
                        ? [
                            "depth",
                            "stepDown",
                            "tabCount",
                            "tabWidth",
                            "tabHeight",
                            "feedXY",
                            "feedZ",
                            "spindle",
                            "safeZ",
                          ]
                        : [
                            "depth",
                            "clearMargin",
                            "stepOver",
                            "feedXY",
                            "feedZ",
                            "spindle",
                            "safeZ",
                          ]
                ) as (keyof Machining)[]).map((key) => {
                  const label = key === "depth" && op.kind === "drill" ? "Profondeur de perçage" : machiningLabels[key];
                  return (
                  <label className="field compact-field" key={key}>
                    <span>
                      {label}
                    </span>
                    <div className="number-field">
                      <input
                        aria-label={label}
                        type="number"
                        step={
                          key === "passes" ||
                          key === "spindle" ||
                          key === "tabCount"
                            ? 1
                            : 0.01
                        }
                        readOnly={key === "targetDiameter"}
                        value={
                          typeof params[key] === "number" &&
                          !Number.isNaN(params[key])
                            ? params[key]
                            : ""
                        }
                        onChange={(e) => {
                          const value = e.target.valueAsNumber;
                          if (key === "martyrPenetration")
                            edit((p) => ({
                              ...p,
                              operations: p.operations.map((operation) =>
                                operation.id === p.selectedOperation
                                  ? {
                                      ...operation,
                                      params: {
                                        ...operation.params,
                                        martyrPenetration: value,
                                        depth:
                                          p.manufacturing.stockThickness +
                                          value,
                                      },
                                    }
                                  : operation,
                              ),
                            }));
                          else updateParams(key, value);
                        }}
                      />
                      <span>
                        {key === "spindle"
                          ? "tr/min"
                          : key === "feedXY" || key === "feedZ"
                            ? "mm/min"
                            : key === "passes" || key === "tabCount"
                              ? ""
                              : "mm"}
                      </span>
                    </div>
                  </label>
                );})}
              </fieldset>
              {op.kind === "cutout" && (
                <label className="field">
                  Contours à découper
                  <select
                    aria-label="Contours à découper"
                    value={params.cutSide}
                    onChange={(event) =>
                      edit((p) => ({
                        ...p,
                        operations: p.operations.map((operation) =>
                          operation.id === op.id
                            ? {
                                ...operation,
                                params: {
                                  ...operation.params,
                                  cutSide: event.target.value as
                                    | "all"
                                    | "inner"
                                    | "outer",
                                },
                              }
                            : operation,
                        ),
                      }))
                    }
                  >
                    <option value="all">Intérieurs puis extérieur</option>
                    <option value="inner">Intérieurs uniquement</option>
                    <option value="outer">Extérieur uniquement</option>
                  </select>
                </label>
              )}
              <p className="muted small">
                {op.kind === "drill"
                  ? "Un programme indépendant est produit pour ce diamètre. GRBL : G0/G1 explicites, sans G81/G83."
                  : op.kind === "cutout"
                    ? "Compensation du rayon, passes en profondeur et attaches uniquement sur le contour extérieur."
                    : op.kind === "clear"
                      ? "Dégagement concentrique optionnel hors de la marge de cuivre protégée."
                      : "Recouvrement 50 %. La largeur peut augmenter le nombre de passes, jusqu’à 4. Marge numérique : 0,015 mm."}
              </p>
              <button
                className="primary full-width"
                disabled={!canCalculate}
                onClick={() => void calculate()}
              >
                {t("calculate")}
              </button>
              {busy && (
                <button
                  className="full-width"
                  onClick={() => {
                    invalidate();
                    notify(
                      "Calcul annulé, aucun parcours exportable.",
                      "warning",
                    );
                  }}
                >
                  {t("cancel")}
                </button>
              )}
              <button
                className="full-width"
                disabled={!canExport}
                onClick={() => {
                  if (!result || !canExport) return;
                  download(
                    `${fileStem(project.name)}-${fileStem(op.name)}.nc`,
                    result.cam.gcode,
                    "text/plain",
                  );
                  notify("G-Code exporté.");
                }}
              >
                {t("exportCode")}
              </button>
            </>
          ) : (
            <div className="no-operation">
              <p>{t("noOperation")}</p>
              <button onClick={() => filesInput.current?.click()}>
                {t("import")}
              </button>
            </div>
          )}
        </aside>
      </div>
      {machineOpen && (
        <MachineWorkspace
          embedded={!machineTechnical}
          initialPrograms={machinePrograms}
          selectedOperationId={project.selectedOperation}
          onSelectOperation={(selectedOperation) => edit((value) => ({ ...value, selectedOperation }), false)}
          manufacturing={project.manufacturing}
          autoLevel={project.autoLevel}
          referenceFingerprint={projectPhysicalFingerprint(project)}
          initialExecutionStates={executionStates}
          onAutoLevelChange={(autoLevel) => edit((value) => ({ ...value, autoLevel }), false)}
          onProbeMarginChange={(probeMargin) => {
            if (current.current.manufacturing.probeMargin === probeMargin)
              return;
            edit((value) => ({
              ...value,
              manufacturing: { ...value.manufacturing, probeMargin },
            }));
          }}
          onResetPlacement={() => edit((value) => ({
            ...value,
            manufacturing: { ...value.manufacturing, placementX: 0, placementY: 0 },
          }))}
          onConfirmStock={() => {
            const next = {
              ...current.current,
              manufacturing: {
                ...current.current.manufacturing,
                stockConfigured: true,
              },
            };
            edit(() => next);
            void preparePrograms(next, false);
          }}
          onOpenSettings={() => setDialog("settings")}
          onExecutionChange={(operationId, state) =>
            setExecutionStates((values) => ({ ...values, [operationId]: state }))
          }
          onClose={() => {
            setMachineOpen(false);
            setMachineTechnical(false);
          }}
        />
      )}
      <section className="bottom-panel">
        <div className="section-heading">
          <h2>{t("messages")}</h2>
          <span>
            {result
              ? `${result.cam.analysis.segments.length} mouvements · ${result.cam.clearance.collisions} collision(s)`
              : "Aucun parcours calculé"}
          </span>
        </div>
        <div className="result-metrics">
          <div>
            <span>{t("length")}</span>
            <strong>
              {result ? result.length.toFixed(2) : "—"} <small>mm</small>
            </strong>
          </div>
          <div>
            <span>{t("estimate")}</span>
            <strong>
              {result
                ? `${Math.floor(result.estimatedSeconds / 60)} min ${Math.round(result.estimatedSeconds % 60)} s`
                : "—"}
            </strong>
          </div>
          <div>
            <span>{t("moves")}</span>
            <strong>{result?.cam.analysis.segments.length ?? "—"}</strong>
          </div>
          <div>
            <span>{t("collision")}</span>
            <strong
              className={result?.cam.clearance.collisions === 0 ? "good" : ""}
              data-testid="p1-collisions"
            >
              {result?.cam.clearance.collisions ?? "—"}
            </strong>
          </div>
          <div>
            <span>Passes / largeur théorique</span>
            <strong>
              {result
                ? `${result.passes} / ${result.isolationWidth.toFixed(3)} mm`
                : "—"}
            </strong>
          </div>
          <div>
            <span>Cuivre protégé retiré</span>
            <strong>
              {result ? result.removedArea.toFixed(6) : "—"} <small>mm²</small>
            </strong>
          </div>
        </div>
        {unknown && (
          <p role="alert" className="warning-box">
            Une couche est ambiguë. Attribuez son rôle dans l’arborescence ; les
            calculs et exports sont bloqués.
          </p>
        )}
        {issues.map((issue, i) => (
          <p role="alert" className="error" key={i}>
            {issue.file} : {issue.message}
          </p>
        ))}
        {result && !result.cam.exportAllowed && (
          <div role="alert" className="error">
            <strong>Export bloqué.</strong>
            {result.cam.problems.length > 0 && <p>
              {result.cam.problems.length} zone(s) inaccessible(s) ou
              espacement(s) insuffisant(s). Les repères rouges restent visibles
              sur le circuit.
            </p>}
            {result.cam.problems.slice(0, 20).map((p, i) => (
              <p key={i}>
                X {p.x.toFixed(3)} · Y {p.y.toFixed(3)} : espace{" "}
                {p.gap?.toFixed(4) ?? "—"} mm, requis{" "}
                {p.needed?.toFixed(4) ?? "—"} mm
              </p>
            ))}
            {result.cam.warnings.map((w, i) => (
              <p key={i}>Motif : {w}</p>
            ))}
          </div>
        )}
        <div
          className="message-log"
          role="log"
          aria-label="Historique des messages"
        >
          {messages.slice(-1).map((m) => (
            <p className={m.level} key={m.id}>
              <span>
                {m.level === "error"
                  ? "ERREUR"
                  : m.level === "warning"
                    ? "AVERT."
                    : "INFO"}
              </span>
              {m.text}
            </p>
          ))}
        </div>
        {diagnosticWarnings.length > 0 && (
          <details>
            <summary>
              Avertissements des couches ({diagnosticWarnings.length})
            </summary>
            {diagnosticWarnings.map((w, i) => (
              <p key={i}>{w}</p>
            ))}
          </details>
        )}
        {result && (
          <details>
            <summary>
              {t("inspect")} · {result.cam.analysis.lines} lignes
            </summary>
            <pre>{result.cam.gcode}</pre>
          </details>
        )}
        <footer>
          <span>{t("panHelp")}</span>
          <a
            href={`${import.meta.env.BASE_URL}licenses/THIRD_PARTY_NOTICES.txt`}
            target="_blank"
            rel="noreferrer"
          >
            {t("notices")}
          </a>
        </footer>
      </section>
      {dialog === "tools" && (
        <Modal title={t("tools")} close={() => setDialog(null)} wide>
          <ToolLibrary
            tools={project.tools}
            used={new Set(project.operations.map((o) => o.toolId))}
            onChange={async (tools) => {
              await storage.saveTools(tools);
              library.current = structuredClone(tools);
              edit((p) => completeDrillingTools({ ...p, tools }));
              notify("Bibliothèque enregistrée localement.");
            }}
          />
        </Modal>
      )}
      {dialog === "settings" && (
        <Modal
          title={t("settings")}
          close={() => {
            setDialog(null);
            if (machineOpen)
              void preparePrograms(current.current, false, true);
          }}
          wide
        >
          <h3>{t("preferences")}</h3>
          {(["grid", "paths", "rapids", "swept", "compare"] as const).map(
            (key) => (
              <label className="check-row" key={key}>
                <input
                  type="checkbox"
                  checked={project.display[key]}
                  onChange={(e) => display(key, e.target.checked)}
                />
                {t(key)}
              </label>
            ),
          )}
          <p>
            Langue : français. Thème sombre. Les préférences sont enregistrées
            avec le projet.
          </p>
          <button
            disabled={!!busy || !project.operations.length || !!issues.length}
            onClick={() => void exportManufacturingPackage()}
          >
            Exporter tous les programmes
          </button>
          <h3>Plaque brute et origine</h3>
          <label className="check-row">
            <input
              type="checkbox"
              checked={project.manufacturing.stockConfigured}
              onChange={(event) =>
                edit((p) => ({
                  ...p,
                  manufacturing: {
                    ...p.manufacturing,
                    stockConfigured: event.target.checked,
                  },
                }))
              }
            />
            Dimensions confirmées pour cette plaque
          </label>
          <div className="stock-grid">
            {(
              [
                ["stockWidth", "Largeur de plaque"],
                ["stockHeight", "Hauteur de plaque"],
                ["stockThickness", "Épaisseur de plaque"],
                ["copperThickness", "Épaisseur du cuivre"],
                ["stockOriginX", "Origine X"],
                ["stockOriginY", "Origine Y"],
                ["placementX", "Décalage PCB X"],
                ["placementY", "Décalage PCB Y"],
              ] as const
            ).map(([key, label]) => (
              <label className="field compact-field" key={key}>
                <span>{label}</span>
                <div className="number-field">
                  <input
                    aria-label={label}
                    type="number"
                    step={key === "copperThickness" ? 0.001 : 0.1}
                    value={project.manufacturing[key]}
                    onChange={(event) =>
                      edit((p) => ({
                        ...p,
                        manufacturing: {
                          ...p.manufacturing,
                          stockConfigured: true,
                          [key]: event.target.valueAsNumber,
                        },
                      }))
                    }
                  />
                  <span>mm</span>
                </div>
              </label>
            ))}
          </div>
          <label className="field">
            Transformation B.Cu
            <select
              aria-label="Transformation B.Cu dans les paramètres"
              value={project.manufacturing.bottomTransform}
              onChange={(event) =>
                edit((p) => ({
                  ...p,
                  manufacturing: {
                    ...p.manufacturing,
                    bottomTransform: event.target.value as CopperTransform,
                  },
                }))
              }
            >
              <option value="none">
                Aucune transformation — fichier déjà orienté pour l’usinage
              </option>
              <option value="mirror-x">
                Miroir horizontal — retournement gauche/droite
              </option>
              <option value="mirror-y">
                Miroir vertical — retournement haut/bas
              </option>
            </select>
          </label>
          {(["X", "Y"] as const).map((axis) => {
            const key = axis === "X" ? "mirrorAxisX" : "mirrorAxisY";
            return (
              <label className="field compact-field" key={axis}>
                <span>Axe {axis} du miroir — vide = centre du contour</span>
                <div className="number-field">
                  <input
                    aria-label={`Axe ${axis} du miroir`}
                    type="number"
                    step="0.1"
                    value={project.manufacturing[key] ?? ""}
                    placeholder="Automatique"
                    onChange={(event) =>
                      edit((p) => ({
                        ...p,
                        manufacturing: {
                          ...p.manufacturing,
                          [key]:
                            event.target.value === ""
                              ? null
                              : event.target.valueAsNumber,
                        },
                      }))
                    }
                  />
                  <span>mm</span>
                </div>
              </label>
            );
          })}
          <h3>Zones interdites · fixations</h3>
          {project.manufacturing.forbiddenZones.map((zone) => (
            <div className="forbidden-zone" key={zone.id}>
              <input
                aria-label={`Nom de la zone ${zone.name}`}
                value={zone.name}
                onChange={(event) =>
                  edit((p) => ({
                    ...p,
                    manufacturing: {
                      ...p.manufacturing,
                      forbiddenZones: p.manufacturing.forbiddenZones.map(
                        (candidate) =>
                          candidate.id === zone.id
                            ? { ...candidate, name: event.target.value }
                            : candidate,
                      ),
                    },
                  }))
                }
              />
              {(["x", "y", "width", "height"] as const).map((key) => (
                <label key={key}>
                  {key.toUpperCase()}
                  <input
                    aria-label={`${key} de la zone ${zone.name}`}
                    type="number"
                    step="0.1"
                    value={zone[key]}
                    onChange={(event) =>
                      edit((p) => ({
                        ...p,
                        manufacturing: {
                          ...p.manufacturing,
                          forbiddenZones:
                            p.manufacturing.forbiddenZones.map((candidate) =>
                              candidate.id === zone.id
                                ? {
                                    ...candidate,
                                    [key]: event.target.valueAsNumber,
                                  }
                                : candidate,
                            ),
                        },
                      }))
                    }
                  />
                </label>
              ))}
              <button
                aria-label={`Supprimer la zone ${zone.name}`}
                onClick={() =>
                  edit((p) => ({
                    ...p,
                    manufacturing: {
                      ...p.manufacturing,
                      forbiddenZones:
                        p.manufacturing.forbiddenZones.filter(
                          (candidate) => candidate.id !== zone.id,
                        ),
                    },
                  }))
                }
              >
                ×
              </button>
            </div>
          ))}
          <button
            onClick={() =>
              edit((p) => ({
                ...p,
                manufacturing: {
                  ...p.manufacturing,
                  stockConfigured: true,
                  forbiddenZones: [
                    ...p.manufacturing.forbiddenZones,
                    {
                      id: uid(),
                      name: `Fixation ${p.manufacturing.forbiddenZones.length + 1}`,
                      x: 0,
                      y: 0,
                      width: 10,
                      height: 10,
                    },
                  ],
                },
              }))
            }
          >
            Ajouter une zone interdite
          </button>
          <p className="notice">
            Les paramètres de fabrication sont enregistrés avec le projet.
            Le pilotage matériel reste soumis aux contrôles du panneau CNC.
            Z0 correspond au dessus du cuivre.
          </p>
          <button onClick={() => setDialog("tools")}>{t("tools")}</button>
        </Modal>
      )}
      {dialog === "open" && (
        <Modal title={t("open")} close={() => setDialog(null)}>
          <button
            className="full-width"
            onClick={() => projectInput.current?.click()}
          >
            {t("openBackup")}
          </button>
          <h3>{t("localProjects")}</h3>
          {!savedProjects.length && <p className="muted">{t("noProjects")}</p>}
          {savedProjects.map((p) => (
            <div className="saved-project" key={p.id}>
              <button onClick={() => void openSaved(p.id)}>
                <strong>{p.name}</strong>
                <small>{new Date(p.updatedAt).toLocaleString("fr-FR")}</small>
              </button>
              <button
                aria-label={`Supprimer le projet ${p.name}`}
                onClick={async () => {
                  if (
                    window.confirm(
                      `Supprimer définitivement « ${p.name} » de ce navigateur ?`,
                    )
                  ) {
                    try {
                      await storage.deleteProject(p.id);
                      setSavedProjects(await storage.listProjects());
                    } catch (e) {
                      notify(textError(e), "error");
                    }
                  }
                }}
              >
                ×
              </button>
            </div>
          ))}
        </Modal>
      )}
      {drop && (
        <div className="drop-overlay">
          <strong>Déposer les fichiers dans le projet</strong>
          <span>
            Gerber · Excellon · Gerber Job · Edge.Cuts Gerber · projet ALE
          </span>
        </div>
      )}
    </main>
  );
}
