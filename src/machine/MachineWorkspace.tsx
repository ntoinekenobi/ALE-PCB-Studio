import { addReturnToWorkOrigin } from "../gcode/return-origin";
import { useEffect, useMemo, useRef, useState } from "react";
import { analyzeGcodeProgram, type GcodeReport } from "../gcode/analyzer";
import { addSpindleStabilization, createDryRunProgram } from "../gcode/dry-run";
import {
  cloneAleProfile,
  cloneGenericProfile,
  validateMachineProfile,
  type MachineProfile,
} from "./profile";
import type {
  AutoLevelProjectState,
  Machining,
  ManufacturingSetup,
  OperationKind,
  ToolProfile,
} from "../project/model";
import { loadMachineProfiles, saveMachineProfiles } from "../project/storage";
import { GrblSession, type GrblSnapshot } from "../grbl/session";
import { VirtualGrblTransport } from "../grbl/virtual";
import { WebSerialTransport, webSerialAvailable } from "../grbl/web-serial";
import type { GrblTransport } from "../grbl/transport";
import {
  diagnosticReportText,
  type GrblDiagnosticReport,
} from "../grbl/diagnostic";
import {
  repeatabilityStats,
  validateProbeSettings,
  type ProbeSettings,
} from "../probe/planning";
import { invalidateHeightMap } from "../probe/height-map";
import { AutoLevelPanel } from "./AutoLevelPanel";
import { useCncConfirmation, attachProbeConfirmation, removeProbeConfirmation, launchConfirmation, toolMountedConfirmation } from "./CncConfirmation";

export interface MachineProgramInput {
  boardOutline?: import("../cam/contracts").Point[][];
  operationId?: string;
  operationName?: string;
  name: string;
  text: string;
  toolDiameter?: number;
  toolId?: string;
  toolAngle?: number;
  toolTipDiameter?: number;
  kind?: OperationKind;
  toolName?: string;
  toolKind?: ToolProfile["kind"];
  toolReference?: string;
  cutSide?: Machining["cutSide"];
  targetDiameter?: number;
  pathCount?: number;
  estimatedSeconds?: number;
  parameters?: Machining;
  blockedReason?: string;
}

interface Props {
  embedded?: boolean;
  initialPrograms: MachineProgramInput[];
  selectedOperationId?: string;
  onSelectOperation?: (operationId: string) => void;
  manufacturing: ManufacturingSetup;
  autoLevel: AutoLevelProjectState;
  referenceFingerprint: string;
  onAutoLevelChange: (value: AutoLevelProjectState) => void;
  onProbeMarginChange?: (value: number) => void;
  onResetPlacement?: () => void;
  onConfirmStock?: () => void;
  onOpenSettings?: () => void;
  initialExecutionStates?: Record<
    string,
    "pending" | "completed" | "failed" | "interrupted"
  >;
  onExecutionChange?: (
    operationId: string,
    state: "pending" | "completed" | "failed" | "interrupted",
  ) => void;
  onClose: () => void;
}

const emptySnapshot: GrblSnapshot = {
  state: "Disconnected",
  connected: false,
  transportKind: "virtual",
  firmware: null,
  firmwareCompatible: false,
  mpos: { x: 0, y: 0, z: 0 },
  wpos: { x: 0, y: 0, z: 0 },
  probeActive: null,
  lastProbe: null,
  bufferUsed: 0,
  bufferSize: 128,
  bufferIndicative: true,
  positionConfirmed: false,
  workOriginReady: false,
  workXYReady: false,
  stoppingManufacturing: false,
  probeNeedsStop: false,
  programNeedsStop: false,
  realMotionArmed: false,
  commandInFlight: false,
  diagnosticCompleted: false,
  completed: 0,
  sent: 0,
  executedConfirmed: 0,
  total: 0,
  progress: 0,
  awaitingIdle: false,
  requiresReload: false,
  log: [],
};

function Preview({ report, stateIndex, diameter }: { report: GcodeReport; stateIndex: number; diameter: number }) {
  const width = Math.max(1, report.bounds.max.x - report.bounds.min.x),
    height = Math.max(1, report.bounds.max.y - report.bounds.min.y),
    pad = Math.max(width, height) * 0.05,
    state = report.states[stateIndex],
    zRange = Math.max(0.001, report.maxZ - report.minZ);
  return (
    <svg
      className="gcode-preview"
      viewBox={`${report.bounds.min.x - pad} ${-report.bounds.max.y - pad} ${width + pad * 2} ${height + pad * 2}`}
      aria-label="Simulation 2D issue du G-Code"
    >
      <rect
        x={report.bounds.min.x}
        y={-report.bounds.max.y}
        width={width}
        height={height}
        className="gcode-stock"
      />
      {report.segments.map((segment, index) => {
        const cut = Math.min(segment.from.z, segment.to.z) < 0,
          depth = (Math.max(segment.from.z, segment.to.z) - report.minZ) / zRange;
        return (
          <line
            key={index}
            x1={segment.from.x}
            y1={-segment.from.y}
            x2={segment.to.x}
            y2={-segment.to.y}
            className={segment.rapid ? "gcode-rapid" : "gcode-cut"}
            stroke={segment.rapid ? undefined : `hsl(${175 + depth * 55} 70% 62%)`}
            strokeWidth={cut ? Math.max(0.05, diameter) : Math.max(0.04, width / 700)}
            opacity={cut ? 0.62 : 0.9}
          />
        );
      })}
      {state && (
        <g transform={`translate(${state.position.x} ${-state.position.y})`}>
          <circle r={Math.max(width, height) / 80} className="gcode-tool" />
          <line y1={-Math.max(width, height) / 35} y2={Math.max(width, height) / 35} className="gcode-cross" />
          <line x1={-Math.max(width, height) / 35} x2={Math.max(width, height) / 35} className="gcode-cross" />
        </g>
      )}
    </svg>
  );
}

export function MachineWorkspace({
  embedded = false,
  initialPrograms,
  selectedOperationId,
  onSelectOperation,
  manufacturing,
  autoLevel,
  referenceFingerprint,
  onAutoLevelChange,
  onProbeMarginChange,
  onResetPlacement,
  onConfirmStock,
  onOpenSettings,
  initialExecutionStates = {},
  onExecutionChange,
  onClose,
}: Props) {
  const [programs, setPrograms] = useState(initialPrograms),
    [selected, setSelected] = useState(0),
    [profiles, setProfiles] = useState<MachineProfile[]>([cloneAleProfile(), cloneGenericProfile()]),
    [profile, setProfile] = useState<MachineProfile>(cloneAleProfile()),
    [machineMode, setMachineMode] = useState<"virtual" | "real">(embedded ? "real" : "virtual"),
    [baudRate, setBaudRate] = useState(115200),
    [snapshot, setSnapshot] = useState(emptySnapshot),
    [stateIndex, setStateIndex] = useState(0),
    [playing, setPlaying] = useState(false),
    [speed, setSpeed] = useState(1),
    [sequence, setSequence] = useState(false),
    [toolDiameter, setToolDiameter] = useState(initialPrograms[0]?.toolDiameter ?? 1),
    [jogStepPreset, setJogStepPreset] = useState("1"),
    [customJogStep, setCustomJogStep] = useState(0.5),
    [jogFeed, setJogFeed] = useState(100),
    [returnClearance, setReturnClearance] = useState(5),
    [diagnosticConfirmed, setDiagnosticConfirmed] = useState(false),
    [diagnostic, setDiagnostic] = useState<GrblDiagnosticReport | null>(null),
    [realSafetyConfirmed, setRealSafetyConfirmed] = useState(false),
    [spindleStopped, setSpindleStopped] = useState(false),
    [directCopperConfirmed, setDirectCopperConfirmed] = useState(false),
    [executionVariant, setExecutionVariant] = useState<"original" | "compensated">("original"),
    [dryRunOffset, setDryRunOffset] = useState(2),
    [pinsRemoved, setPinsRemoved] = useState(false),
    [physicalStopReady, setPhysicalStopReady] = useState(false),
    [spindleRotationAuthorized, setSpindleRotationAuthorized] = useState(false),
    [spindleRpm, setSpindleRpm] = useState(10000),
    [spindleStabilization, setSpindleStabilization] = useState(2),
    [toolChangeClearance, setToolChangeClearance] = useState(8),
    [toolChangePrepared, setToolChangePrepared] = useState(false),
    [toolChangedConfirmed, setToolChangedConfirmed] = useState(false),
    [lastPhysicalProgramId, setLastPhysicalProgramId] = useState<string | null>(null),
    [zReferenceToolId, setZReferenceToolId] = useState<string | null>(null),
    [xyReferencePreserved, setXyReferencePreserved] = useState(false),
    [plateStationary, setPlateStationary] = useState(false),
    [fixedReferenceConfirmed, setFixedReferenceConfirmed] = useState(false),
    [referenceZone, setReferenceZone] = useState({ x: 0, y: 0, radius: 2 }),
    [experimentalToolConfirmed, setExperimentalToolConfirmed] = useState(false),
    [executionStates, setExecutionStates] = useState<
      Record<string, "pending" | "completed" | "failed" | "interrupted">
    >(initialExecutionStates),
    [repeatCount, setRepeatCount] = useState(3),
    [probeMeasurements, setProbeMeasurements] = useState<number[]>([]),
    [probeSettings, setProbeSettings] = useState<ProbeSettings>({
      mode: "plate",
      plateThickness: 0.8,
      searchFeed: 50,
      maxTravel: 10,
      retractHeight: 2,
      doubleProbe: true,
      secondFeed: 10,
    }),
    [message, setMessage] = useState(""),
    [session, setSession] = useState<GrblSession | null>(null),
    [autoLevelEnabled, setAutoLevelEnabled] = useState(false),
    [autoLevelOpen, setAutoLevelOpen] = useState(false),
    [cncCollapsed, setCncCollapsed] = useState(false),
    [technicalOpen, setTechnicalOpen] = useState(false),
    [zeroedAxes, setZeroedAxes] = useState({ x: false, y: false }),
    [startedAt, setStartedAt] = useState<number | null>(null),
    [elapsedSeconds, setElapsedSeconds] = useState(0);
  const transportRef = useRef<GrblTransport | null>(null),
    launchSectionRef = useRef<HTMLElement>(null),
    sessionRef = useRef<GrblSession | null>(null),
    completedProgramRef = useRef<string | null>(null),
    activeRunKeyRef = useRef<string | null>(null),
    activeRunDryRef = useRef(false),
    physicalReferenceSeen = useRef(false);
  const program = embedded && selectedOperationId
    ? programs.find((candidate) => candidate.operationId === selectedOperationId)
    : programs[selected];
  const programKey = program?.operationId ?? program?.name ?? "";
  const { confirm: confirmCnc, dialog: cncDialog } = useCncConfirmation(JSON.stringify([
    programKey, program?.toolId, program?.text, referenceFingerprint,
    snapshot.connected, snapshot.realMotionArmed, probeSettings,
  ]));
  const completedBefore = programs
    .slice(0, selected)
    .filter(
      (candidate) =>
        executionStates[candidate.operationId ?? candidate.name] ===
        "completed",
    );
  const lastCompleted = lastPhysicalProgramId
    ? programs.find((candidate) => (candidate.operationId ?? candidate.name) === lastPhysicalProgramId)
    : completedBefore.at(-1);
  const toolChangeRequired =
    !!lastCompleted && lastCompleted.toolId !== program?.toolId;
  const compactDrilling = embedded && program?.kind === "drill";
  const toolChangePending = toolChangeRequired &&
    (!toolChangedConfirmed || (!compactDrilling && !toolChangePrepared));
  const nextDrilling = compactDrilling && executionStates[programKey] === "completed"
    ? programs.slice(programs.indexOf(program) + 1).find((candidate) =>
        candidate.kind === "drill" && candidate.operationId &&
        executionStates[candidate.operationId] !== "completed")
    : undefined;
  const requiresFixedReference = !!program && (toolChangeRequired || program.kind !== "isolation");
  const zReferenceReady = !!program?.toolId && zReferenceToolId === program.toolId;
  const outerCutReady =
    program?.kind !== "cutout" ||
    program.cutSide !== "outer" ||
    programs
      .slice(0, selected)
      .filter((candidate) => !candidate.blockedReason)
      .every(
        (candidate) =>
          executionStates[candidate.operationId ?? candidate.name] ===
          "completed",
      );
  const compensatedRecord = useMemo(() => {
    if (!program || !autoLevel.map || autoLevel.map.invalidatedReason ||
        autoLevel.map.referenceFingerprint !== referenceFingerprint) return undefined;
    return autoLevel.compensatedPrograms.find((item) =>
      item.name === program.name && item.toolId === (program.toolId ?? "unknown") &&
      item.mapId === autoLevel.map?.id && item.originalGcode === program.text && !item.analysisErrors.length);
  }, [autoLevel.compensatedPrograms, autoLevel.map, program, referenceFingerprint]);
  const sourceExecutionText = executionVariant === "compensated" ? compensatedRecord?.compensatedGcode : program?.text;
  const returnClearanceValid = Number.isFinite(returnClearance) && returnClearance >= 0.5 && returnClearance <= 50;
  const executionText = useMemo(() => sourceExecutionText && returnClearanceValid
    ? addReturnToWorkOrigin(sourceExecutionText, returnClearance) : sourceExecutionText,
    [sourceExecutionText, returnClearance, returnClearanceValid]);
  const authorizedDepth = program?.kind === "drill" || program?.kind === "cutout"
    ? program.parameters?.depth : undefined;
  const report = useMemo(
    () =>
      executionText
        ? analyzeGcodeProgram(executionText, {
            policy: "external",
            machine: profile,
            stock: manufacturing,
            authorizedDepth,
            toolDiameter,
            safeZ: 0.5,
            arcTolerance: 0.02,
          })
        : null,
    [executionText, profile, manufacturing, toolDiameter, authorizedDepth],
  );

  useEffect(() => {
    setPrograms(initialPrograms);
    if (selectedOperationId) {
      const index = initialPrograms.findIndex(
        (candidate) => candidate.operationId === selectedOperationId,
      );
      if (index >= 0) setSelected(index);
    }
  }, [initialPrograms, selectedOperationId]);

  useEffect(() => {
    if (!embedded || program?.kind !== "isolation") return;
    setExecutionVariant(
      autoLevelEnabled && compensatedRecord ? "compensated" : "original",
    );
  }, [embedded, autoLevelEnabled, compensatedRecord, program?.kind]);

  useEffect(() => {
    if (!startedAt || snapshot.state !== "Run") return;
    const update = () => setElapsedSeconds((Date.now() - startedAt) / 1000);
    update();
    const timer = window.setInterval(update, 500);
    return () => window.clearInterval(timer);
  }, [startedAt, snapshot.state]);

  useEffect(() => {
    loadMachineProfiles()
      .then((values) => {
        setProfiles(values);
        setProfile(values[0]);
      })
      .catch((error) => setMessage(error instanceof Error ? error.message : String(error)));
  }, []);

  useEffect(() => {
    const transport = machineMode === "virtual"
        ? new VirtualGrblTransport({ responseDelayMs: 12, fragmentSize: 9 })
        : new WebSerialTransport({ baudRate }),
      session = new GrblSession(transport, profile),
      unsubscribe = session.subscribe(setSnapshot);
    transportRef.current = transport;
    sessionRef.current = session;
    setSession(session);
    return () => {
      setSession(null);
      unsubscribe();
      session.dispose();
      void transport.disconnect("Fermeture de l’espace Machine");
    };
  }, [profile.id, profile.rxBuffer, machineMode, baudRate]);

  useEffect(() => { sessionRef.current?.updateProfile(profile) }, [profile]);

  useEffect(() => {
    if (!playing || !report?.states.length) return;
    const timer = window.setInterval(() => {
      setStateIndex((value) => {
        if (value < report.states.length - 1) return value + 1;
        if (sequence && selected < programs.length - 1) {
          setSelected((index) => index + 1);
          return 0;
        }
        setPlaying(false);
        return value;
      });
    }, Math.max(20, 180 / speed));
    return () => clearInterval(timer);
  }, [playing, report, speed, sequence, selected, programs.length]);

  useEffect(() => {
    setStateIndex(0);
    setPlaying(false);
    setToolDiameter(program?.toolDiameter ?? 1);
    setExecutionVariant("original");
    setToolChangePrepared(false);
    setToolChangedConfirmed(false);
    setExperimentalToolConfirmed(false);
  }, [selected, program?.name]);

  const markExecution = (
    key: string,
    state: "pending" | "completed" | "failed" | "interrupted",
  ) => {
    if (!key) return;
    setExecutionStates((values) => ({ ...values, [key]: state }));
    onExecutionChange?.(key, state);
  };

  useEffect(() => {
    const activeKey = activeRunKeyRef.current;
    if (!activeKey) return;
    if (
      snapshot.total > 0 &&
      snapshot.executedConfirmed === snapshot.total &&
      snapshot.state === "Idle" &&
      completedProgramRef.current !== activeKey
    ) {
      const dryRun = activeRunDryRef.current;
      completedProgramRef.current = activeKey;
      activeRunKeyRef.current = null;
      activeRunDryRef.current = false;
      markExecution(activeKey, dryRun ? "pending" : "completed");
      if (!dryRun) setLastPhysicalProgramId(activeKey);
      setMessage(
        dryRun
          ? "Parcours à vide terminé et état Idle confirmé. L’opération réelle reste en attente."
          : "Opération terminée : broche arrêtée, outil relevé et retour XY0 effectué. Vous pouvez changer d’outil sans modifier XY.",
      );
    } else if (["Alarm", "Error"].includes(snapshot.state)) {
      activeRunKeyRef.current = null;
      markExecution(activeKey, activeRunDryRef.current ? "pending" : "failed");
      activeRunDryRef.current = false;
    } else if (snapshot.state === "Interrupted") {
      activeRunKeyRef.current = null;
      markExecution(
        activeKey,
        activeRunDryRef.current ? "pending" : "interrupted",
      );
      activeRunDryRef.current = false;
    }
  }, [snapshot.state, snapshot.executedConfirmed, snapshot.total]);

  const changeProfile = (key: keyof MachineProfile, value: string | number | boolean | null) =>
    setProfile((current) => ({ ...current, [key]: value, updatedAt: new Date().toISOString() }));
  const changeLimit = (
    axis: "limitsX" | "limitsY" | "limitsZ",
    edge: "min" | "max",
    value: number,
  ) =>
    setProfile((current) => ({
      ...current,
      [axis]: current[axis] ? { ...current[axis], [edge]: value } : null,
      updatedAt: new Date().toISOString(),
    }));
  const run = async (action: () => Promise<void>) => {
    try { setMessage(""); await action(); }
    catch (error) { setMessage(error instanceof Error ? error.message : String(error)); }
  };
  const importGcode = async (files: FileList | null) => {
    if (!files?.length) return;
    const accepted: MachineProgramInput[] = [];
    for (const file of files) {
      if (!/\.(?:nc|gcode|tap|ngc)$/i.test(file.name)) {
        setMessage(`Extension non prise en charge : ${file.name}`);
        continue;
      }
      if (file.size > 5_000_000) {
        setMessage(`Fichier supérieur à 5 Mo : ${file.name}`);
        continue;
      }
      accepted.push({ name: file.name, text: await file.text(), toolDiameter: 1 });
    }
    if (accepted.length) {
      setPrograms((current) => [...current, ...accepted]);
      setSelected(programs.length);
      setMessage(`${accepted.length} fichier(s) importé(s) sans modification.`);
    }
  };
  const active = report?.states[stateIndex];
  const jogStep = jogStepPreset === "custom" ? customJogStep : Number(jogStepPreset);
  const realMode = machineMode === "real";
  const repeatability = probeMeasurements.length >= 2 ? repeatabilityStats(probeMeasurements) : null;
  const download = (name: string, content: string, type: string) => {
    const url = URL.createObjectURL(new Blob([content], { type })), anchor = document.createElement("a");
    anchor.href = url; anchor.download = name; anchor.click(); URL.revokeObjectURL(url);
  };
  const runDiagnostic = () => run(async () => {
    if (!diagnosticConfirmed) throw new Error("Confirmer explicitement le diagnostic en lecture seule");
    const result = await sessionRef.current!.runReadOnlyDiagnostic();
    setDiagnostic(result);
    setMessage("Diagnostic en lecture seule terminé. Aucune valeur EEPROM modifiée.");
  });
  const invalidatePhysicalMap = (reason: string) => {
    if (!autoLevel.map || autoLevel.map.invalidatedReason) return;
    onAutoLevelChange({
      map: invalidateHeightMap(autoLevel.map, reason),
      compensatedPrograms: [],
    });
  };
  const applyDiagnosticToProfile = () => {
    if (!diagnostic) return;
    const { maxRates, accelerations, spindle } = diagnostic.derived;
    setProfile((current) => ({
      ...current,
      firmware: diagnostic.firmware,
      baudRate,
      maxFeedXY: maxRates.x !== null && maxRates.y !== null ? Math.min(maxRates.x, maxRates.y) : null,
      maxFeedZ: maxRates.z,
      acceleration: [accelerations.x, accelerations.y, accelerations.z].every((value) => value !== null)
        ? Math.min(accelerations.x!, accelerations.y!, accelerations.z!) : null,
      maxSpindle: spindle.max,
      updatedAt: new Date().toISOString(),
    }));
    setMessage("Paramètres contrôleur copiés dans le profil sans convertir les courses configurées en limites physiques. Enregistrez le profil pour les persister.");
  };
  const runProbe = (
    count = 1,
    confirmations?: { spindleStopped: boolean; directCopper: boolean },
  ) => run(async () => {
    validateProbeSettings(probeSettings);
    if (
      realMode && !embedded &&
      requiresFixedReference
    ) {
      if (toolChangePending)
        throw new Error("Terminer le changement d’outil avant le palpage Z");
      if (!fixedReferenceConfirmed)
        throw new Error("Confirmer la zone fixe non gravée avant le nouveau palpage Z");
      if (!plateStationary || !xyReferencePreserved)
        throw new Error("Confirmer que la plaque et l’origine XY n’ont pas bougé");
      const position = await sessionRef.current!.readIdleWorkPosition();
      const distance = Math.hypot(position.x - referenceZone.x, position.y - referenceZone.y);
      if (distance > referenceZone.radius)
        throw new Error(
          `Placez l’outil dans la zone de référence fixe (écart ${distance.toFixed(2)} mm > rayon ${referenceZone.radius.toFixed(2)} mm)`,
        );
    }
    if (!await confirmCnc(attachProbeConfirmation(
      count > 1 ? "mesurer la répétabilité" : "palper Z", probeSettings.mode, program?.toolName,
    ))) return;
    setPinsRemoved(false);
    const values: number[] = [];
    for (let index = 0; index < count; index++) {
      const results = await sessionRef.current!.probeZ({
        ...probeSettings,
        spindleStoppedConfirmed:
          confirmations?.spindleStopped ?? spindleStopped,
        directCopperExperimentalConfirmed:
          confirmations?.directCopper ?? directCopperConfirmed,
      });
      const contact = results.at(-1);
      if (contact) values.push(contact.z - probeSettings.plateThickness);
    }
    setProbeMeasurements(values);
    setZReferenceToolId(program?.toolId ?? null);
    if (compactDrilling && toolChangeRequired) setToolChangedConfirmed(true);
    if (
      autoLevel.map &&
      (!plateStationary ||
        !xyReferencePreserved ||
        !fixedReferenceConfirmed ||
        autoLevel.map.referenceFingerprint !== referenceFingerprint)
    )
      invalidatePhysicalMap(
        "Nouveau Z non réconciliable : plaque, XY ou zone de référence incertains",
      );
    setMessage(
      `${values.length} mesure(s) de palpage terminée(s). Z renouvelé pour ${program?.toolName ?? "l’outil"}, XY conservé. Retirer les pinces avant la broche.`,
    );
    setPinsRemoved(await confirmCnc(removeProbeConfirmation));
  });
  const authorization = (dryRun: boolean, physicalOverride = false) => ({
    analysisPassed: !!report && report.errors.length === 0,
    operationKind: (program?.kind === "drill" || program?.kind === "cutout"
      ? program.kind
      : "isolation") as "isolation" | "drill" | "cutout",
    referencesConfirmed: snapshot.positionConfirmed && snapshot.realMotionArmed,
    xyReferencePreserved,
    zReferenceConfirmed:
      program?.kind === "isolation"
        ? autoLevelEnabled
          ? !!compensatedRecord
          : zReferenceToolId === program?.toolId
        : zReferenceToolId === program?.toolId,
    pinsRemovedConfirmed: pinsRemoved || physicalOverride,
    physicalStopReady: physicalStopReady || physicalOverride,
    dryRun,
    spindleRotationAuthorized:
      dryRun ? false : spindleRotationAuthorized || physicalOverride,
    experimentalTool:
      program?.kind === "drill" && program?.toolKind === "endmill",
    experimentalToolConfirmed: experimentalToolConfirmed || physicalOverride,
    outerCutLastConfirmed: outerCutReady,
  });
  const startRealProgram = (
    dryRun: boolean,
    physicalOverride = false,
    confirmationAlreadyGiven = false,
  ) => run(async () => {
    if (!program || !executionText || !report) throw new Error("Programme absent");
    if (!returnClearanceValid) throw new Error("Hauteur de retour invalide : choisir de 0,5 à 50 mm");
    if (program.blockedReason)
      throw new Error(`Opération non préparée : ${program.blockedReason}`);
    if (!["isolation", "drill", "cutout"].includes(program.kind ?? ""))
      throw new Error("Cette opération n’est pas autorisée en exécution réelle");
    if (program.kind !== "drill" && !manufacturing.stockConfigured)
      throw new Error("Déclarer la plaque brute et ses fixations avant l’exécution réelle");
    if (
      program.kind === "isolation" &&
      autoLevelEnabled &&
      (executionVariant !== "compensated" ||
        !compensatedRecord ||
        !autoLevel.map ||
        autoLevel.map.invalidatedReason)
    )
      throw new Error("Sélectionner un G-Code compensé lié à la carte Auto-Level valide");
    if (
      program.kind === "isolation" &&
      !autoLevelEnabled &&
      zReferenceToolId !== program.toolId
    )
      throw new Error("Effectuer le palpage Z avec l’outil sélectionné");
    if (program.kind !== "isolation" && executionVariant !== "original")
      throw new Error("Perçage et découpe utilisent leur G-Code original analysé");
    if (!xyReferencePreserved || !plateStationary)
      throw new Error("Confirmer la plaque immobile et l’origine XY conservée");
    if (
      program.kind !== "isolation" &&
      zReferenceToolId !== program.toolId
    )
      throw new Error("Définir le zéro Z avec l’outil sélectionné, manuellement ou par palpage");
    if (toolChangePending)
      throw new Error("Terminer et confirmer le changement manuel d’outil");
    if (
      program.kind === "drill" &&
      program.toolKind === "endmill" &&
      !experimentalToolConfirmed
    )
      throw new Error("Confirmer explicitement l’utilisation expérimentale de la fraise pour le perçage");
    if (!outerCutReady)
      throw new Error("La découpe extérieure doit rester la dernière opération");
    if (report.errors.length) throw new Error(`Analyse bloquante : ${report.errors[0].message}`);
    if (!pinsRemoved && !physicalOverride) throw new Error("Confirmer le retrait des pinces crocodiles");
    if (!physicalStopReady && !physicalOverride) throw new Error("Confirmer l’accès à la coupure physique");
    let text = executionText;
    if (dryRun) {
      text = createDryRunProgram(executionText, dryRunOffset, {
        policy: "external", machine: profile, stock: manufacturing, authorizedDepth, toolDiameter, safeZ: .5, arcTolerance: .02,
      }).gcode;
    } else {
      if (!spindleRotationAuthorized && !physicalOverride) throw new Error("Autorisation explicite de rotation de broche requise");
      text = addSpindleStabilization(executionText, spindleStabilization);
      const prepared = analyzeGcodeProgram(text, { policy: "external", machine: profile, stock: manufacturing, authorizedDepth, toolDiameter, safeZ: .5, arcTolerance: .02 });
      if (prepared.errors.length) throw new Error(`Programme avec stabilisation refusé : ${prepared.errors[0].message}`);
    }
    const operationLabel =
      program.kind === "drill"
        ? "perçage réel"
        : program.kind === "cutout"
          ? program.cutSide === "outer"
            ? "découpe extérieure réelle"
            : "découpe intérieure réelle"
          : "gravure réelle";
    const label = dryRun
      ? `parcours à vide ${program.operationName ?? program.name}, broche arrêtée, Z +${dryRunOffset} mm`
      : `${operationLabel} avec rotation de broche`;
    if (!confirmationAlreadyGiven && !await confirmCnc(launchConfirmation(label))) return;
    if (dryRun) await sessionRef.current!.stopSpindle();
    sessionRef.current!.load(text, authorization(dryRun, physicalOverride));
    activeRunKeyRef.current = programKey;
    activeRunDryRef.current = dryRun;
    completedProgramRef.current = null;
    markExecution(programKey, "pending");
    setStartedAt(Date.now());
    setElapsedSeconds(0);
    await sessionRef.current!.start();
    setMessage(
      dryRun
        ? "Parcours à vide lancé : M3/M4 neutralisés, Z relevé."
        : `${operationLabel} lancé. Surveillez la machine et la coupure physique.`,
    );
  });
  const prepareToolChange = () =>
    run(async () => {
      if (!lastCompleted)
        throw new Error("Attendre la fin effective de l’opération précédente à Idle");
      if (!await confirmCnc({
        title: "Préparer le changement d’outil",
        steps: ["Retirez la sonde et les pinces crocodiles, puis dégagez les câbles.",
          "La CNC va arrêter la broche et dégager Z. Attendez la fin du mouvement et l’arrêt physique de la broche avant de toucher à l’outil."],
        accept: "Sonde retirée — dégager Z",
      })) return;
      await sessionRef.current!.prepareToolChange(toolChangeClearance);
      setToolChangePrepared(true);
      setToolChangedConfirmed(false);
      setZReferenceToolId(null);
      setSpindleRotationAuthorized(false);
      setMessage(
        "Broche arrêtée et Z dégagé. Déplacez manuellement l’outil si nécessaire, sans redéfinir XY, puis confirmez le changement.",
      );
      if (await confirmCnc(toolMountedConfirmation(program?.toolName))) setToolChangedConfirmed(true);
    });

  const launchBlocker = (() => {
    if (!webSerialAvailable()) return "Utiliser un navigateur compatible Web Serial.";
    if (!program) return "Calculer les trajectoires.";
    if (program.blockedReason) return `Corriger l’opération : ${program.blockedReason}`;
    if (!report) return "Calculer les trajectoires.";
    if (report.errors.length) {
      const issue = report.errors[0];
      return `G-Code, ligne ${issue.line} : ${issue.message}.`;
    }
    if (program.kind !== "drill" && (
      manufacturing.stockWidth <= 0 ||
      manufacturing.stockHeight <= 0 ||
      manufacturing.stockThickness <= 0
    ))
      return "Renseigner les dimensions réelles de la plaque.";
    if (program.kind !== "drill" && !manufacturing.stockConfigured)
      return "Confirmer les dimensions de la plaque.";
    if (!snapshot.connected) return "Connecter la CNC.";
    if (snapshot.stoppingManufacturing) return "Attendre la fin de l’arrêt CNC.";
    if (!snapshot.realMotionArmed || !snapshot.positionConfirmed)
      return snapshot.state === "Idle" && !snapshot.programNeedsStop
        ? "Utiliser « Préparer la CNC »."
        : "Vérifier l’état de la CNC.";
    if (!xyReferencePreserved) return "Définir le zéro XY.";
    if (toolChangePending) return compactDrilling
      ? `Monter ${program.toolName ?? "le foret sélectionné"}, puis définir le zéro Z.`
      : "Terminer le changement d’outil.";
    if (
      program.kind === "isolation" &&
      autoLevelEnabled &&
      (!autoLevel.map || autoLevel.map.invalidatedReason || !compensatedRecord)
    )
      return "Effectuer l’Auto-Level et générer la compensation.";
    if (
      (!autoLevelEnabled || program.kind !== "isolation") &&
      zReferenceToolId !== program.toolId
    )
      return compactDrilling
        ? `Monter ${program.toolName ?? "le foret sélectionné"}, puis définir le zéro Z.`
        : "Définir le zéro Z.";
    if (
      program.kind === "drill" &&
      program.toolKind === "endmill" &&
      !experimentalToolConfirmed
    )
      return "Confirmer l’utilisation expérimentale de cette fraise.";
    if (!outerCutReady) return "Terminer les opérations précédentes.";
    return null;
  })();

  const prepareCompact = async (controller: GrblSession) => {
    await controller.waitForControllerReady();
    const result = await controller.runReadOnlyDiagnostic(4000);
    setDiagnostic(result);
    if (!result.raw["?"]?.some((line) => /^<Idle[|>]/.test(line))) {
      setMessage("GRBL doit être à l’arrêt (Idle) pour autoriser les déplacements.");
      return;
    }
    if (
      !window.confirm(
        "CNC connectée et diagnostic GRBL terminé. Confirmer que la zone est dégagée avant d’autoriser les déplacements.",
      )
    )
      return;
    controller.armRealMotion(true);
    setMessage("CNC prête. Définissez maintenant l’origine XY.");
  };

  const connectCompact = () =>
    run(async () => {
      const controller = sessionRef.current!;
      if (controller.snapshot().connected) {
        await controller.disconnect();
        return;
      }
      await controller.connect();
      await prepareCompact(controller);
    });

  const setCompactZero = (axes: ("X" | "Y" | "Z")[]) =>
    run(async () => {
      if (axes.includes("Z") && toolChangePending && !compactDrilling)
        throw new Error("Confirmer l’outil monté avant de définir son zéro Z");
      if (axes.includes("Z") && compactDrilling && toolChangePending &&
          !await confirmCnc(toolMountedConfirmation(program?.toolName, true))) return;
      await sessionRef.current!.setWorkZero(axes);
      if (axes.includes("X") || axes.includes("Y")) {
        setZeroedAxes((current) => {
          const next = {
            x: current.x || axes.includes("X"),
            y: current.y || axes.includes("Y"),
          };
          setXyReferencePreserved(next.x && next.y);
          return next;
        });
        setPlateStationary(true);
        invalidatePhysicalMap("Origine XY redéfinie");
      }
      if (axes.includes("Z")) {
        setZReferenceToolId(program?.toolId ?? null);
        if (compactDrilling && toolChangeRequired) setToolChangedConfirmed(true);
        if (autoLevel.map && !autoLevel.map.invalidatedReason)
          invalidatePhysicalMap("Zéro Z redéfini manuellement");
        setMessage("Zéro Z enregistré.");
      }
    });

  const restoreCompactXY = () => run(async () => {
    const input = window.prompt(
      "Confirmez que la broche est à l’arrêt et que la pointe est à la verticale d’un point connu. " +
      "Saisissez les coordonnées X et Y précédentes de ce point, en mm, séparées par un espace. " +
      "Cette action ne déplace aucun axe.",
    );
    if (input === null) return;
    const values = input.trim().split(/\s+/);
    if (values.length !== 2 || values.some((value) => !/^[+-]?\d+(?:[.,]\d{1,3})?$/.test(value)))
      throw new Error("Saisir deux coordonnées en mm séparées par un espace.");
    const [x, y] = values.map((value) => Number(value.replace(",", ".")));
    await sessionRef.current!.setKnownWorkXY(x, y);
    setZeroedAxes({ x: true, y: true });
    setXyReferencePreserved(true);
    setPlateStationary(true);
    invalidatePhysicalMap("Repère XY recalé");
    setMessage(`Repère rétabli à X ${x.toFixed(3)} et Y ${y.toFixed(3)} mm, sans mouvement. Z inchangé.`);
  });

  const launchCompact = async (dryRun: boolean) => {
    if (launchBlocker) {
      setMessage(launchBlocker);
      return;
    }
    const action = dryRun ? "le parcours à vide" : "l’usinage réel";
    if (!await confirmCnc(launchConfirmation(action))) return;
    void startRealProgram(dryRun, true, true);
  };

  const stopCompact = () => run(async () => {
    const controller = sessionRef.current!;
    const current = controller.snapshot();
    const activeKey = activeRunKeyRef.current;
    if (current.probeNeedsStop) {
      setMessage("Arrêt du palpage et vérification du repère…");
      const restored = await controller.cancelHeightMapping();
      setMessage(restored
        ? "Palpage arrêté. Repère conservé et vérifié ; déplacements et retour XY0 disponibles."
        : "Palpage arrêté. Le contrôleur n’a pas permis de confirmer le repère.");
      return;
    }
    if (!current.programNeedsStop) {
      if (current.state === "Idle") {
        await controller.stopSpindle();
        setMessage("Broche commandée à l’arrêt.");
      }
      else await controller.interrupt();
      return;
    }
    const dryRun = activeRunDryRef.current;
    activeRunKeyRef.current = null;
    activeRunDryRef.current = false;
    if (activeKey) markExecution(activeKey, dryRun ? "pending" : "interrupted");
    setMessage("Arrêt de la CNC en cours…");
    const restored = await controller.stopManufacturing();
    setMessage(restored
      ? "Programme arrêté, broche commandée à l’arrêt. Retour XY0 disponible dans Déplacements. « Lancer » repart du début dans cet onglet."
      : "Programme arrêté, broche commandée à l’arrêt. Repère non confirmé. Utilise « Préparer la CNC » pour retrouver les commandes dans cet onglet.");
  });

  const runPerimeterCheck = () =>
    run(async () => {
      if (!program || !report) throw new Error("Calculer les trajectoires avant la vérification du périmètre");
      if (!snapshot.realMotionArmed || !xyReferencePreserved)
        throw new Error("Connecter la CNC et définir le zéro XY");
      if (!window.confirm("Vérifier rapidement le périmètre, broche arrêtée et outil dégagé ?")) return;
      const safe = Math.max(program.parameters?.safeZ ?? 2, 1),
        { min, max } = report.bounds,
        perimeter = [
          "G17 G21 G90 G94",
          "M5",
          `G0 Z${safe.toFixed(3)}`,
          `G0 X${min.x.toFixed(3)} Y${min.y.toFixed(3)}`,
          `G0 X${max.x.toFixed(3)} Y${min.y.toFixed(3)}`,
          `G0 X${max.x.toFixed(3)} Y${max.y.toFixed(3)}`,
          `G0 X${min.x.toFixed(3)} Y${max.y.toFixed(3)}`,
          `G0 X${min.x.toFixed(3)} Y${min.y.toFixed(3)}`,
          "M30",
        ].join("\n");
      sessionRef.current!.load(perimeter, {
        ...authorization(true, true),
        analysisPassed: true,
        zReferenceConfirmed: true,
      });
      await sessionRef.current!.start();
      setMessage("Vérification rapide du périmètre lancée, broche arrêtée.");
    });

  useEffect(() => {
    if (
      realMode &&
      snapshot.connected &&
      snapshot.positionConfirmed &&
      snapshot.realMotionArmed
    )
      physicalReferenceSeen.current = true;
    if (
      realMode &&
      physicalReferenceSeen.current &&
      (!snapshot.stoppingManufacturing || !snapshot.connected) &&
      (!snapshot.connected || !snapshot.positionConfirmed)
    ) {
      setXyReferencePreserved(false);
      setZReferenceToolId(null);
      if (autoLevel.map && !autoLevel.map.invalidatedReason)
        invalidatePhysicalMap(
          "Références devenues incertaines après erreur, interruption ou déconnexion",
        );
    }
  }, [
    realMode,
    snapshot.connected,
    snapshot.positionConfirmed,
    snapshot.state,
    snapshot.stoppingManufacturing,
  ]);

  if (embedded) {
    const autoLevelState = autoLevel.map?.invalidatedReason
        ? "Invalide"
        : compensatedRecord
          ? "Terminé"
          : autoLevel.map
            ? "Mesuré · compensation à générer"
            : "Non effectué",
      operationLabel =
        !program ? "OPÉRATION NON PRÉPARÉE" : program.kind === "drill"
          ? "PERÇAGE"
          : program?.kind === "cutout"
            ? "DÉCOUPE"
            : "GRAVURE",
      remaining = Math.max(
        0,
        (program?.estimatedSeconds ?? 0) - elapsedSeconds,
      );
    return (
      <section className={`integrated-cnc${cncCollapsed ? " cnc-collapsed" : ""}`} aria-label="Pilotage CNC intégré">
        {cncDialog}
        <header className="integrated-cnc-header">
          <div>
            <span className={`cnc-dot ${snapshot.connected ? "connected" : ""}`} />
            <strong>CNC {snapshot.connected ? snapshot.state : "déconnectée"}</strong>
            <small>{snapshot.firmware ?? "GRBL non identifié"}</small>
            {cncCollapsed && snapshot.connected && snapshot.total > 0 && (
              <small>{snapshot.completed}/{snapshot.total} lignes acceptées</small>
            )}
          </div>
          <div className="integrated-cnc-header-actions">
            {cncCollapsed && snapshot.connected && (snapshot.programNeedsStop || snapshot.probeNeedsStop || snapshot.state === "Run" || snapshot.state === "Hold") && (
              <button className="danger-action" disabled={snapshot.stoppingManufacturing} onClick={() => void stopCompact()}>Arrêter</button>
            )}
            {snapshot.connected && snapshot.state === "Idle" && !snapshot.realMotionArmed &&
              !snapshot.programNeedsStop && !snapshot.stoppingManufacturing && (
                <button disabled={snapshot.commandInFlight} onClick={() => void run(() => prepareCompact(sessionRef.current!))}>
                  Préparer la CNC
                </button>
              )}
            <button onClick={() => void connectCompact()} disabled={snapshot.commandInFlight || (!snapshot.connected && !webSerialAvailable())}>
              {snapshot.connected ? "Déconnecter" : "Connecter la CNC"}
            </button>
            <button aria-expanded={!cncCollapsed} onClick={() => setCncCollapsed((value) => !value)}
              aria-label={cncCollapsed ? "Déplier le panneau CNC" : "Replier le panneau CNC"}>
              {cncCollapsed ? "Déplier" : "Replier"}
            </button>
          </div>
        </header>

        <div className="integrated-cnc-grid">
          <section className="cnc-coordinates" aria-label="Coordonnées CNC">
            <h3>Position outil</h3>
            {(["x", "y", "z"] as const).map((axis) => (
              <output key={axis}><span>{axis.toUpperCase()}</span><b>{snapshot.wpos[axis].toFixed(3)}</b><small>mm</small></output>
            ))}
            <label>Pas
              <select aria-label="Pas CNC intégré" value={jogStepPreset} onChange={(event)=>setJogStepPreset(event.target.value)}>
                {[0.01,0.1,1,10].map(value=><option key={value} value={String(value)}>{value} mm</option>)}
              </select>
            </label>
            <label>Vitesse
              <input aria-label="Vitesse CNC intégrée" type="number" min="1" max="10000" value={jogFeed} onChange={(event)=>setJogFeed(event.target.valueAsNumber)}/>
            </label>
          </section>

          <section className="cnc-jog" aria-label="Déplacements CNC">
            <h3>Déplacements</h3>
            {(["X","Y","Z"] as const).map((axis)=><div key={axis}>
              <button disabled={!snapshot.realMotionArmed||snapshot.commandInFlight} onClick={()=>void run(()=>sessionRef.current!.jog(axis,-jogStep,jogFeed))}>{axis}−</button>
              <button disabled={!snapshot.realMotionArmed||snapshot.commandInFlight} onClick={()=>void run(()=>sessionRef.current!.jog(axis,jogStep,jogFeed))}>{axis}+</button>
            </div>)}
            <div className="cnc-zero-buttons">
              <button disabled={!snapshot.realMotionArmed||snapshot.state!=="Idle"||snapshot.commandInFlight} onClick={()=>void setCompactZero(["X"])}>Zéro X</button>
              <button disabled={!snapshot.realMotionArmed||snapshot.state!=="Idle"||snapshot.commandInFlight} onClick={()=>void setCompactZero(["Y"])}>Zéro Y</button>
              <button disabled={!snapshot.realMotionArmed||snapshot.state!=="Idle"||snapshot.commandInFlight} onClick={()=>void setCompactZero(["X","Y"])}>Zéro XY</button>
              <button disabled={!snapshot.realMotionArmed||snapshot.state!=="Idle"||snapshot.commandInFlight||(toolChangePending&&!compactDrilling)} onClick={()=>void setCompactZero(["Z"])}>Zéro Z</button>
            </div>
            <div className="cnc-zero-buttons">
              <button
                disabled={!snapshot.realMotionArmed || !snapshot.positionConfirmed || !snapshot.workXYReady || !xyReferencePreserved ||
                  snapshot.state !== "Idle" || snapshot.commandInFlight || snapshot.programNeedsStop}
                onClick={() => void run(async () => {
                  const clearance = snapshot.workOriginReady ? returnClearance : "current";
                  const message = clearance === "current"
                    ? "Retour XY0 à la hauteur actuelle. Confirmez que la broche est arrêtée et que tout le trajet XY est dégagé."
                    : `Retour à XY0, broche arrêtée. Vérifie que le trajet est libre à Z ${clearance} mm.`;
                  if (!window.confirm(message)) return;
                  await sessionRef.current!.returnToWorkOrigin(clearance);
                  setMessage("Retour XY0 terminé, origines conservées.");
                })}
              >
                Retour XY0
              </button>
              {snapshot.workOriginReady
                ? <label>Z de retour (mm)
                    <input type="number" min="0.5" max="50" step="0.5" value={returnClearance}
                      onChange={(event) => setReturnClearance(event.target.valueAsNumber)} />
                  </label>
                : snapshot.workXYReady && <small>À la hauteur actuelle</small>}

            </div>
            {snapshot.connected && !xyReferencePreserved && (
              <button disabled={!snapshot.realMotionArmed || snapshot.state !== "Idle" || snapshot.commandInFlight || snapshot.programNeedsStop}
                onClick={() => void restoreCompactXY()}>
                Recaler XY sur un point connu
              </button>
            )}
            {snapshot.state === "Hold" && <small>Retour XY0 indisponible pendant la pause du programme.</small>}
          </section>

          <section className="cnc-preparation" aria-label="Préparation CNC">
            <h3>Préparation</h3>
            {toolChangePending && <fieldset className="compact-tool-prep">
              <legend>Changement d’outil</legend>
              <label>Dégagement Z en mm
                <input type="number" min="1" max="50" step=".5" value={toolChangeClearance}
                  onChange={(event) => setToolChangeClearance(event.target.valueAsNumber)} />
              </label>
              <button disabled={!snapshot.realMotionArmed || snapshot.state !== "Idle" || snapshot.commandInFlight}
                onClick={() => void prepareToolChange()}>Préparer le changement d’outil</button>
              {!compactDrilling && <label><input type="checkbox" checked={toolChangedConfirmed} disabled={!toolChangePrepared}
                onChange={(event) => {
                  setToolChangedConfirmed(event.target.checked);
                  setZReferenceToolId(null);
                }} /> Nouvel outil monté et serré, XY conservé</label>}
            </fieldset>}
            <label>Palpage Z
              <select aria-label="Mode de palpage intégré" value={probeSettings.mode} onChange={(event)=>setProbeSettings(current=>({...current,mode:event.target.value as ProbeSettings["mode"],plateThickness:event.target.value==="direct-copper"?0:profile.probePlateThickness??0.8}))}>
                <option value="direct-copper">Cuivre direct</option>
                <option value="plate">Plaque 0,80 mm</option>
              </select>
            </label>
            <button disabled={!snapshot.realMotionArmed || snapshot.state !== "Idle" || snapshot.commandInFlight ||
              (toolChangePending && !compactDrilling) || !program?.toolId}
              onClick={()=>void runProbe(1,{spindleStopped:true,directCopper:true})}>Palper Z</button>
            {program?.kind === "isolation" && <>
              <label><input type="checkbox" aria-label="Utiliser la compensation Auto-Level" checked={autoLevelEnabled} disabled={snapshot.commandInFlight || snapshot.state === "Run"} onChange={(event) => setAutoLevelEnabled(event.target.checked)} /> Utiliser la compensation Auto-Level (facultatif)</label>
              <button className={autoLevelState==="Terminé"?"ready":""} disabled={!snapshot.realMotionArmed || toolChangePending}
                onClick={()=>{setAutoLevelEnabled(true);setAutoLevelOpen(value=>!value)}}>Auto-Level · {autoLevelState}</button>
            </>}
            <button disabled={!snapshot.connected||snapshot.state!=="Idle"} onClick={()=>void run(()=>sessionRef.current!.stopSpindle())}>Arrêter la broche</button>
            {program && program.kind !== "drill" && (!manufacturing.stockConfigured||manufacturing.stockWidth<=0||manufacturing.stockHeight<=0||manufacturing.stockThickness<=0)&&<div className="stock-confirmation">
              {manufacturing.stockWidth>0&&manufacturing.stockHeight>0&&manufacturing.stockThickness>0?<>
                <strong>Plaque {manufacturing.stockWidth} × {manufacturing.stockHeight} × {manufacturing.stockThickness} mm</strong>
                <span>Confirmez les dimensions physiques avant les mouvements.</span>
                <button onClick={()=>{
                  if(window.confirm(`Confirmer une plaque de ${manufacturing.stockWidth} × ${manufacturing.stockHeight} × ${manufacturing.stockThickness} mm, correctement fixée ?`)) onConfirmStock?.();
                }}>Confirmer la plaque</button>
              </>:<>
                <strong>Dimensions de plaque non renseignées</strong>
                <span>Aucune dimension n’est déduite du Gerber. Indiquez la plaque réellement montée.</span>
              </>}
              <button onClick={onOpenSettings}>{manufacturing.stockWidth>0?"Modifier les dimensions":"Renseigner les dimensions"}</button>
            </div>}
          </section>

          <section ref={launchSectionRef} tabIndex={-1} className="cnc-run" aria-label="Lancement de la fabrication">
            <div className="cnc-operation-summary">
              <span>{operationLabel}</span>
              <strong>{program?.operationName ?? "Aucune opération préparée"}</strong>
              <small>{program?.toolName ?? "Choisir un outil"}{program?.toolReference?` · ${program.toolReference}`:""}</small>
              {program?.kind === "drill" && report && report.minZ < 0 && <small>Profondeur programmée : {(-report.minZ).toLocaleString("fr-FR")} mm sous Z0</small>}
              {program?.kind==="isolation" && executionVariant==="compensated" && compensatedRecord && !autoLevel.map?.invalidatedReason && <small>Programme sélectionné · G-Code compensé Auto-Level</small>}
            </div>
            {program?.kind==="drill"&&program.toolKind==="endmill"&&<label className="experimental-confirmation"><input type="checkbox" checked={experimentalToolConfirmed} onChange={(event)=>setExperimentalToolConfirmed(event.target.checked)}/> Utilisation expérimentale de cette fraise confirmée</label>}
            {snapshot.total>0&&<div className="compact-progress">
              <progress max={1} value={snapshot.progress}/>
              <span>{Math.round(snapshot.progress*100)} % · écoulé {Math.round(elapsedSeconds)} s · restant estimé {Math.round(remaining)} s</span>
              <span>Broche : {active?.spindle ?? (snapshot.state==="Run"?"programme":"arrêtée")}</span>
            </div>}
            <button className="launch-primary" disabled={!!launchBlocker||snapshot.state!=="Idle"||snapshot.commandInFlight} onClick={()=>launchCompact(false)}>{!program ? "Aucune opération sélectionnée" : `LANCER ${operationLabel === "GRAVURE" ? "LA GRAVURE" : operationLabel === "PERÇAGE" ? "LE PERÇAGE" : "LA DÉCOUPE"}`}</button>
            {launchBlocker ? <p className="launch-blocker">À faire : {launchBlocker}</p> : snapshot.state!=="Idle" && <p className="launch-blocker">État CNC : {snapshot.state} · lancement disponible à l’arrêt.</p>}
            {nextDrilling?.operationId && onSelectOperation && snapshot.state === "Idle" && <button
              onClick={() => onSelectOperation(nextDrilling.operationId!)}>
              Perçage suivant · Ø{nextDrilling.targetDiameter?.toLocaleString("fr-FR")} mm
            </button>}
            <div className="compact-run-actions">
              <button disabled={!report||!snapshot.realMotionArmed||!xyReferencePreserved||snapshot.state!=="Idle"} onClick={()=>void runPerimeterCheck()}>Vérifier le périmètre</button>
              <button disabled={!!launchBlocker||snapshot.state!=="Idle"||snapshot.commandInFlight} onClick={()=>launchCompact(true)}>Parcours à vide complet</button>
              <button disabled={snapshot.state!=="Run"} onClick={()=>void run(()=>sessionRef.current!.pause())}>Pause</button>
              <button disabled={snapshot.state!=="Hold"||snapshot.requiresReload} onClick={()=>void run(()=>sessionRef.current!.resume())}>Reprendre</button>
              <button className="danger-action" disabled={!snapshot.connected || snapshot.stoppingManufacturing} onClick={()=>void stopCompact()}>Arrêter</button>
            </div>
          </section>
        </div>

        {message&&<p className="integrated-message" role="alert">{message}</p>}
        {autoLevelOpen&&session&&program?.kind==="isolation"&&!toolChangePending&&<AutoLevelPanel session={session} snapshot={snapshot} zReferenceReady={zReferenceReady} program={program} manufacturing={manufacturing} autoLevel={autoLevel} referenceFingerprint={referenceFingerprint} onChange={onAutoLevelChange} onProbeMarginChange={onProbeMarginChange} onResetPlacement={onResetPlacement} onMessage={setMessage} returnAfterMapping onShowLaunch={()=>{
          launchSectionRef.current?.scrollIntoView({ block: "center" });
          launchSectionRef.current?.focus({ preventScroll: true });
        }}/>}
        <details className="technical-panel" open={technicalOpen} onToggle={(event)=>setTechnicalOpen(event.currentTarget.open)}>
          <summary>Informations techniques</summary>
          <p>Programme : {program?.name??"—"} · analyse {report?.errors.length??0} erreur(s) · {report?.warnings.length??0} avertissement(s)</p>
          <p>Firmware : {diagnostic?.firmware??snapshot.firmware??"—"}</p>
          <div className="grbl-console" role="log" aria-label="Console GRBL technique">{snapshot.log.map(entry=><div key={entry.id}><span>{entry.direction}</span> {entry.text}</div>)}</div>
        </details>
      </section>
    );
  }

  return (
    <section className="machine-workspace">
      {cncDialog}
      <header className="machine-header">
        <div>
          <span className={realMode ? "real-machine-badge" : "virtual-machine-badge"}>{realMode ? "MACHINE RÉELLE · FABRICATION PCB COMPLÈTE" : "MACHINE VIRTUELLE"}</span>
          <h2>{realMode ? "Diagnostic CNC 3018 · pilotage et cartographie" : "Simulation, qualification G-Code et Auto-Level"}</h2>
          <p>{realMode ? "Isolation, perçage et découpe dans un référentiel XY commun, avec changement d’outil manuel protégé." : "Simulation complète sans port série ni mouvement physique."}</p>
        </div>
        <button onClick={onClose}>Retour à l’atelier</button>
      </header>

      <div className="machine-columns">
        <aside className="machine-programs">
          <h3>Programmes G-Code</h3>
          <label className="machine-file-button">
            Importer .nc / .gcode / .tap / .ngc
            <input type="file" multiple accept=".nc,.gcode,.tap,.ngc" onChange={(event) => void importGcode(event.target.files)} />
          </label>
          <select aria-label="Programme G-Code analysé" value={selected} onChange={(event) => setSelected(Number(event.target.value))}>
            {programs.map((item, index) => <option value={index} key={`${item.name}-${index}`}>{item.name}</option>)}
          </select>
          <div className="manufacturing-program-list" aria-label="Ordre de fabrication">
            {programs.map((item, index) => {
              const key = item.operationId ?? item.name;
              const state = executionStates[key] ?? "pending";
              return <button
                type="button"
                className={index===selected?"selected":""}
                aria-pressed={index===selected}
                onClick={()=>setSelected(index)}
                key={`${key}-${index}`}
              >
                <span>{String(index+1).padStart(2,"0")}</span>
                <strong>{item.operationName??item.name}</strong>
                <small>{item.toolName??"Outil absent"}{item.toolReference?` · ${item.toolReference}`:""}</small>
                <small>{item.pathCount??0} {item.kind==="drill"?"trou(s)":"trajectoire(s)"} · {Math.ceil(item.estimatedSeconds??0)} s</small>
                <em className={item.blockedReason?"blocked":state}>{item.blockedReason?"BLOQUÉE":state==="completed"?"TERMINÉE":state==="failed"?"ÉCHEC":state==="interrupted"?"INTERROMPUE":"PRÊTE"}</em>
              </button>;
            })}
          </div>
          {!programs.length && <p className="muted">Importez un fichier externe ou calculez une opération dans l’atelier.</p>}
          {program && <label>Version à simuler et exécuter<select aria-label="Version du G-Code" value={executionVariant} onChange={(event)=>setExecutionVariant(event.target.value as typeof executionVariant)}><option value="original">Original</option><option value="compensated" disabled={!compensatedRecord||program.kind==="drill"||program.kind==="cutout"}>Compensé Auto-Level{compensatedRecord?"":" · indisponible"}</option></select></label>}
          {executionVariant==="compensated"&&<p className={compensatedRecord?"safe":"warning"}>{compensatedRecord?"Carte et programme compensé associés":"Générez d’abord le G-Code compensé dans Auto-Level"}</p>}
          {program?.blockedReason&&<p className="danger">Préparation bloquée : {program.blockedReason}</p>}
          <label>Diamètre simulé de l’outil
            <span className="input-wrap"><input aria-label="Diamètre simulé de l’outil" type="number" min="0.01" max="10" step="0.01" value={toolDiameter} onChange={(event) => setToolDiameter(event.target.valueAsNumber)} /><span>mm</span></span>
          </label>
          {report && <div className={`analysis-summary ${report.errors.length ? "danger" : "safe"}`}>
            <strong>{report.errors.length ? "Programme bloqué" : "Analyse compatible"}</strong>
            <span>{report.errors.length} erreur(s) · {report.warnings.length} avertissement(s)</span>
            <span>{report.segments.length} segment(s) · Z min {report.minZ.toFixed(3)} mm</span>
            <span>Temps estimé {Math.round(report.estimatedSeconds)} s</span>
          </div>}
          <div className="diagnostics-list">
            {report?.diagnostics.map((diagnostic, index) => (
              <p className={diagnostic.severity} key={`${diagnostic.line}-${diagnostic.code}-${index}`}>
                L{diagnostic.line || "—"} · {diagnostic.code} — {diagnostic.message}
              </p>
            ))}
          </div>
        </aside>

        <div className="machine-simulation">
          <div className="machine-toolbar">
            <button disabled={!report} onClick={() => setPlaying((value) => !value)}>{playing ? "Pause" : "Lire"}</button>
            <button disabled={!report} onClick={() => { setPlaying(false); setStateIndex(0); }}>Réinitialiser</button>
            <label>Vitesse <select aria-label="Vitesse de simulation G-Code" value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>{[0.5,1,2,4,8].map((value)=><option key={value} value={value}>×{value}</option>)}</select></label>
            <label><input type="checkbox" checked={sequence} disabled={realMode} onChange={(event)=>setSequence(event.target.checked)} /> Enchaîner uniquement la simulation</label>
          </div>
          {report ? <Preview report={report} stateIndex={stateIndex} diameter={toolDiameter} /> : <div className="machine-empty">Aucun G-Code chargé</div>}
          <input aria-label="Ligne active du G-Code" type="range" min={0} max={Math.max(0,(report?.states.length??1)-1)} value={Math.min(stateIndex,Math.max(0,(report?.states.length??1)-1))} disabled={!report} onChange={(event)=>{setPlaying(false);setStateIndex(event.target.valueAsNumber)}} />
          <div className="machine-position">
            <span>Ligne <b>{active?.line ?? "—"}</b></span>
            <span>X <b>{active?.position.x.toFixed(3) ?? "—"}</b></span>
            <span>Y <b>{active?.position.y.toFixed(3) ?? "—"}</b></span>
            <span>Z <b>{active?.position.z.toFixed(3) ?? "—"}</b></span>
            <span>Broche <b>{active ? `${active.spindle} · S${active.spindleSpeed}` : "—"}</b></span>
          </div>
          <div className="gcode-lines" role="log" aria-label="Lignes du G-Code">
            {executionText?.split(/\r?\n/).map((line,index)=><div className={active?.line===index+1?"active":""} key={index}><span>{index+1}</span><code>{line || " "}</code></div>)}
          </div>
          <p className="simulation-assumptions">Vue 2D : arcs segmentés à 0,02 mm de flèche cible ; matière retirée représentée par le diamètre nominal, sans faux-rond ni flexion. Temps : longueur/avance, rapides limités par le profil, sans modèle d’accélération. La vue 3D est différée car une représentation volumique non qualifiée serait trompeuse.</p>
        </div>

        <aside className="machine-controller">
          <div className="controller-title"><h3>Contrôleur GRBL</h3><span className={`controller-state ${snapshot.state.toLowerCase()}`}>{snapshot.state}</span></div>
          <label>Mode machine<select aria-label="Mode machine" value={machineMode} disabled={snapshot.connected} onChange={(event)=>setMachineMode(event.target.value as "virtual"|"real")}><option value="virtual">Machine virtuelle</option><option value="real">Machine réelle · Web Serial</option></select></label>
          {realMode && <label>Débit série<input aria-label="Débit série USB" type="number" min="1200" max="2000000" value={baudRate} disabled={snapshot.connected} onChange={(event)=>setBaudRate(event.target.valueAsNumber)} /></label>}
          <p className={realMode ? "real-only" : "virtual-only"}>{realMode ? (webSerialAvailable() ? "WEB SERIAL DISPONIBLE · EXÉCUTION SOUS CONFIRMATIONS" : "WEB SERIAL INDISPONIBLE DANS CE NAVIGATEUR") : "TRANSPORT VIRTUEL · AUCUN MATÉRIEL"}</p>
          <div className="controller-actions">
            <button onClick={() => void run(() => sessionRef.current!.connect())} disabled={snapshot.connected || (realMode&&!webSerialAvailable())}>{realMode ? "Connecter USB" : "Connecter le simulateur"}</button>
            <button onClick={() => void run(() => sessionRef.current!.disconnect())} disabled={!snapshot.connected}>Déconnecter</button>
            {!realMode && <button onClick={() => void run(async()=>{if(!program||!report||report.errors.length)throw new Error("Programme absent ou bloqué");sessionRef.current!.load(executionText!);await sessionRef.current!.start()})} disabled={!snapshot.connected || !report || !!report.errors.length}>Exécuter virtuellement</button>}
            <button onClick={() => void run(() => sessionRef.current!.pause())} disabled={snapshot.state!=="Run"}>Pause logicielle !</button>
            <button onClick={() => void run(() => sessionRef.current!.resume())} disabled={snapshot.state!=="Hold"||snapshot.requiresReload}>Reprise ~</button>
            <button onClick={() => void run(() => sessionRef.current!.interrupt())} disabled={!snapshot.connected}>Interrompre logiciellement</button>
            <button onClick={() => {if(window.confirm("Envoyer le reset logiciel Ctrl-X ? Les références seront invalidées."))void run(()=>sessionRef.current!.reset())}} disabled={!snapshot.connected}>Reset logiciel…</button>
          </div>
          <div className="controller-progress"><span>Envoyées {snapshot.sent}/{snapshot.total} · acceptées {snapshot.completed}/{snapshot.total}</span><progress max={1} value={snapshot.progress} /><span>{snapshot.awaitingIdle?"Toutes acceptées · exécution physique en attente de Idle":snapshot.executedConfirmed===snapshot.total&&snapshot.total?"Exécution complète confirmée à Idle":`Buffer ${snapshot.bufferIndicative ? "indicatif " : ""}${snapshot.bufferUsed}/${snapshot.bufferSize} octets`}</span></div>
          {realMode && <section className="diagnostic-panel"><h3>Diagnostic initial</h3><label><input type="checkbox" checked={diagnosticConfirmed} onChange={(event)=>setDiagnosticConfirmed(event.target.checked)} /> J’autorise uniquement $I, $$, $G, $#, $N et ?</label><button disabled={!snapshot.connected||!diagnosticConfirmed||snapshot.commandInFlight} onClick={()=>void runDiagnostic()}>Lire le diagnostic</button>{diagnostic&&<>
            <p>Firmware : <b>{diagnostic.firmware??"non identifié"}</b></p>
            <p>Pas/mm : X {diagnostic.derived.stepsPerMm.x??"?"} · Y {diagnostic.derived.stepsPerMm.y??"?"} · Z {diagnostic.derived.stepsPerMm.z??"?"}</p>
            <p>Vitesses max : X {diagnostic.derived.maxRates.x??"?"} · Y {diagnostic.derived.maxRates.y??"?"} · Z {diagnostic.derived.maxRates.z??"?"} mm/min</p>
            <p>Accélérations : X {diagnostic.derived.accelerations.x??"?"} · Y {diagnostic.derived.accelerations.y??"?"} · Z {diagnostic.derived.accelerations.z??"?"} mm/s²</p>
            <p>Courses configurées : X {diagnostic.derived.configuredTravel.x??"?"} · Y {diagnostic.derived.configuredTravel.y??"?"} · Z {diagnostic.derived.configuredTravel.z??"?"} mm — non vérifiées physiquement</p>
            <p>Broche configurée : {diagnostic.derived.spindle.min??"?"}–{diagnostic.derived.spindle.max??"?"} · limites soft {String(diagnostic.derived.softLimits??"?")} · hard {String(diagnostic.derived.hardLimits??"?")} · homing {String(diagnostic.derived.homing??"?")} · PROBE inversée {String(diagnostic.derived.probePinInverted??"?")}</p>
            <button onClick={applyDiagnosticToProfile}>Copier les paramètres contrôleur dans le profil</button>
            <button onClick={()=>download("ale-grbl-diagnostic.json",JSON.stringify(diagnostic,null,2),"application/json")}>Exporter JSON</button><button onClick={()=>download("ale-grbl-diagnostic.txt",diagnosticReportText(diagnostic),"text/plain")}>Exporter texte</button>
          </>}</section>}
          <div className="coordinate-grid"><span>MPos X {snapshot.mpos.x.toFixed(3)}</span><span>Y {snapshot.mpos.y.toFixed(3)}</span><span>Z {snapshot.mpos.z.toFixed(3)}</span><span>WPos X {snapshot.wpos.x.toFixed(3)}</span><span>Y {snapshot.wpos.y.toFixed(3)}</span><span>Z {snapshot.wpos.z.toFixed(3)}</span></div>
          <p className={snapshot.positionConfirmed?"position-confirmed":"position-uncertain"}>{snapshot.positionConfirmed?"Espace et références confirmés pour cette session":"Position non fiable — aucun homing, références invalides après connexion ou reset"}</p>
          {realMode && <div className="arming-panel"><label><input type="checkbox" checked={realSafetyConfirmed} onChange={(event)=>setRealSafetyConfirmed(event.target.checked)} /> Broche arrêtée, zone libre, main sur la coupure physique</label>{snapshot.realMotionArmed?<button onClick={()=>sessionRef.current!.disarmRealMotion()}>Désarmer les mouvements</button>:<button disabled={!snapshot.connected||!diagnostic||!realSafetyConfirmed||snapshot.commandInFlight} onClick={()=>void run(async()=>sessionRef.current!.armRealMotion(realSafetyConfirmed))}>Armer les mouvements réels</button>}<strong>{snapshot.realMotionArmed?"MOUVEMENTS RÉELS ARMÉS":"MOUVEMENTS RÉELS BLOQUÉS"}</strong></div>}
          {realMode&&<section className="p6-run-panel" aria-label="Exécution réelle de fabrication">
            <h3>Fabrication réelle · opération {selected + 1}/{programs.length}</h3>
            <p><strong>{program?.operationName ?? program?.name ?? "Aucune opération"}</strong> · {program?.toolName ?? "outil absent"}{program?.toolReference ? ` · ${program.toolReference}` : ""}</p>
            <p>{program?.pathCount ?? 0} {program?.kind === "drill" ? "trou(s)" : "trajectoire(s)"} · durée estimée {Math.ceil(program?.estimatedSeconds ?? 0)} s. Chaque opération est lancée séparément.</p>
            <label><input type="checkbox" checked={plateStationary} onChange={event=>setPlateStationary(event.target.checked)}/> La plaque est restée fixée, sans déplacement</label>
            <label><input type="checkbox" checked={xyReferencePreserved} onChange={event=>setXyReferencePreserved(event.target.checked)}/> L’origine XY commune est conservée</label>
            <label><input type="checkbox" checked={pinsRemoved} onChange={event=>setPinsRemoved(event.target.checked)}/> Toutes les pinces crocodiles sont retirées</label>
            <label><input type="checkbox" checked={physicalStopReady} onChange={event=>setPhysicalStopReady(event.target.checked)}/> Coupure physique immédiatement accessible</label>
            <label><input type="checkbox" checked={spindleRotationAuthorized} onChange={event=>setSpindleRotationAuthorized(event.target.checked)}/> J’autorise explicitement la rotation de la broche</label>
            <fieldset className="fixed-reference-zone">
              <legend>Zone fixe de référence Z, protégée et non gravée</legend>
              <label>X<input aria-label="Référence Z X" type="number" step=".1" value={referenceZone.x} onChange={event=>setReferenceZone(value=>({...value,x:event.target.valueAsNumber}))}/></label>
              <label>Y<input aria-label="Référence Z Y" type="number" step=".1" value={referenceZone.y} onChange={event=>setReferenceZone(value=>({...value,y:event.target.valueAsNumber}))}/></label>
              <label>Rayon<input aria-label="Rayon de la référence Z" type="number" min=".5" max="20" step=".5" value={referenceZone.radius} onChange={event=>setReferenceZone(value=>({...value,radius:event.target.valueAsNumber}))}/></label>
              <label><input type="checkbox" checked={fixedReferenceConfirmed} onChange={event=>setFixedReferenceConfirmed(event.target.checked)}/> Cette zone reste conductrice, accessible et hors usinage</label>
            </fieldset>
            {toolChangeRequired&&<div className="tool-change-panel">
              <strong>Changement manuel d’outil requis</strong>
              <p>La plaque et XY restent intacts. Seule la référence Z doit être renouvelée.</p>
              <label>Dégagement sûr Z<input aria-label="Dégagement changement d’outil" type="number" min="1" max="50" step=".5" value={toolChangeClearance} onChange={event=>setToolChangeClearance(event.target.valueAsNumber)}/></label>
              <button disabled={!snapshot.realMotionArmed||snapshot.state!=="Idle"||!lastCompleted} onClick={()=>void prepareToolChange()}>Préparer le changement d’outil</button>
              <label><input type="checkbox" checked={toolChangedConfirmed} disabled={!toolChangePrepared} onChange={event=>setToolChangedConfirmed(event.target.checked)}/> Nouvel outil monté et pince serrée, sans redéfinir XY</label>
            </div>}
            <p className={zReferenceReady?"safe":"warning"}>{zReferenceReady?"Référence Z confirmée pour cet outil":"Définir le zéro Z pour cet outil, manuellement ou par palpage"}</p>
            {program?.kind==="drill"&&program.toolKind==="endmill"&&<label className="experimental-confirmation"><input type="checkbox" checked={experimentalToolConfirmed} onChange={event=>setExperimentalToolConfirmed(event.target.checked)}/> J’autorise expérimentalement cette fraise coupe au centre pour les trous de diamètre exactement compatible ; ce n’est pas un foret PCB</label>}
            {program?.kind==="cutout"&&program.cutSide==="outer"&&<p className={outerCutReady?"safe":"danger"}>{outerCutReady?"Les opérations précédentes sont terminées : découpe extérieure déverrouillée.":"Découpe extérieure bloquée jusqu’à la fin de toutes les opérations précédentes."}</p>}
            <label>Consigne broche S<input aria-label="Consigne broche" type="number" min="1" max="100000" value={spindleRpm} onChange={event=>setSpindleRpm(event.target.valueAsNumber)}/></label>
            <label>Stabilisation avant usinage<input aria-label="Stabilisation broche" type="number" min="0" max="30" step=".5" value={spindleStabilization} onChange={event=>setSpindleStabilization(event.target.valueAsNumber)}/><span>s</span></label>
            <div className="spindle-actions"><button disabled={!snapshot.realMotionArmed||!pinsRemoved||!physicalStopReady||snapshot.state!=="Idle"} onClick={()=>void run(async()=>{if(await confirmCnc(launchConfirmation("la broche")))await sessionRef.current!.startSpindle(spindleRpm,pinsRemoved,physicalStopReady)})}>Démarrer la broche M3</button><button disabled={!snapshot.connected||snapshot.state!=="Idle"} onClick={()=>void run(()=>sessionRef.current!.stopSpindle())}>Arrêter la broche M5</button></div>
            <label>Dégagement parcours à vide<input aria-label="Dégagement parcours à vide" type="number" min=".5" max="20" step=".5" value={dryRunOffset} onChange={event=>setDryRunOffset(event.target.valueAsNumber)}/></label>
            <button disabled={!snapshot.realMotionArmed||snapshot.state!=="Idle"||!report||!!report.errors.length||!!program?.blockedReason||!plateStationary||!xyReferencePreserved||!pinsRemoved||!physicalStopReady||(program?.kind==="isolation"&&autoLevelEnabled&&!compensatedRecord)||((program?.kind!=="isolation"||!autoLevelEnabled)&&zReferenceToolId!==program?.toolId)||(toolChangeRequired&&(!toolChangePrepared||!toolChangedConfirmed))||(program?.kind==="drill"&&program.toolKind==="endmill"&&!experimentalToolConfirmed)||!outerCutReady} onClick={()=>void startRealProgram(true)}>Lancer le parcours à vide</button>
            <button className="danger-action" disabled={!snapshot.realMotionArmed||snapshot.state!=="Idle"||!report||!!report.errors.length||!!program?.blockedReason||!plateStationary||!xyReferencePreserved||!pinsRemoved||!physicalStopReady||!spindleRotationAuthorized||(program?.kind==="isolation"&&autoLevelEnabled&&!compensatedRecord)||((program?.kind!=="isolation"||!autoLevelEnabled)&&zReferenceToolId!==program?.toolId)||(toolChangeRequired&&(!toolChangePrepared||!toolChangedConfirmed))||(program?.kind==="drill"&&program.toolKind==="endmill"&&!experimentalToolConfirmed)||!outerCutReady} onClick={()=>void startRealProgram(false)}>Lancer {program?.kind==="drill"?"le perçage":program?.kind==="cutout"?program.cutSide==="outer"?"la découpe extérieure":"la découpe intérieure":"la gravure"} réelle</button>
            <button disabled={selected>=programs.length-1||executionStates[programKey]!=="completed"} onClick={()=>setSelected(index=>Math.min(programs.length-1,index+1))}>Passer à l’opération suivante</button>
            <p className="emergency-warning">La pause conserve généralement la broche en rotation. Une interruption logicielle n’est pas un arrêt d’urgence.</p>
          </section>}
          <div className="jog-panel">
            <h3>{realMode ? "Déplacements manuels réels" : "Déplacements simulés"}</h3>
            <label>Pas
              <select aria-label="Pas de déplacement" value={jogStepPreset} onChange={(event)=>setJogStepPreset(event.target.value)}>
                {[0.01,0.1,1,10].map(value=><option value={String(value)} key={value}>{value} mm</option>)}
                <option value="custom">Personnalisé</option>
              </select>
            </label>
            {jogStepPreset==="custom"&&<label>Pas personnalisé<input aria-label="Pas personnalisé" type="number" min="0.001" max="100" step="0.001" value={customJogStep} onChange={(event)=>setCustomJogStep(event.target.valueAsNumber)} /></label>}
            <label>Vitesse de jog<input aria-label="Vitesse de déplacement" type="number" min="1" max="10000" value={jogFeed} onChange={(event)=>setJogFeed(event.target.valueAsNumber)} /></label>
            {(["X","Y","Z"] as const).map(axis=><div key={axis}><span>{axis}</span><button disabled={snapshot.commandInFlight||(realMode&&!snapshot.realMotionArmed)} onClick={()=>void run(()=>sessionRef.current!.jog(axis,-jogStep,jogFeed))}>−{jogStep}</button><button disabled={snapshot.commandInFlight||(realMode&&!snapshot.realMotionArmed)} onClick={()=>void run(()=>sessionRef.current!.jog(axis,jogStep,jogFeed))}>+{jogStep}</button></div>)}
            <button disabled={!snapshot.connected} onClick={()=>void run(()=>sessionRef.current!.cancelJog())}>Annuler le jog</button>
            <div className="zero-actions">{(["X","Y","Z"] as const).map(axis=><button disabled={snapshot.commandInFlight||(realMode&&!snapshot.realMotionArmed)||(axis==="Z"&&toolChangePending)} key={axis} onClick={()=>void setCompactZero([axis])}>Zéro {axis}</button>)}<button disabled={snapshot.commandInFlight||(realMode&&!snapshot.realMotionArmed)} onClick={()=>void setCompactZero(["X","Y"])}>Zéro XY</button></div>
            {!realMode&&<button onClick={()=>void run(async()=>sessionRef.current!.confirmPosition())}>Confirmer position et espace virtuels</button>}
            <label>Dégagement retour origine<input aria-label="Dégagement retour origine" type="number" min="0.1" max="100" value={returnClearance} onChange={(event)=>setReturnClearance(event.target.valueAsNumber)} /></label>
            <button disabled={realMode} onClick={()=>void run(()=>sessionRef.current!.returnToWorkOrigin(returnClearance))}>{realMode?"Retour XY0 automatique en fin de travail":"Retour XY0 après dégagement Z"}</button>
          </div>
          <h3>Profil machine</h3>
          <select aria-label="Profil machine" value={profile.id} onChange={(event)=>{const value=profiles.find(item=>item.id===event.target.value);if(value)setProfile(value)}}>{profiles.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select>
          <p className="indicative-warning">Les champs vides sont non confirmés. Aucune valeur commerciale 3018 n’est utilisée comme mesure réelle.</p>
          <label>Nom du profil<input aria-label="Nom du profil machine" value={profile.name} onChange={(event)=>changeProfile("name",event.target.value)} /></label>
          <label>Firmware déclaré<input aria-label="Firmware déclaré" placeholder="Inconnu — relever avec $I" value={profile.firmware??""} onChange={(event)=>changeProfile("firmware",event.target.value||null)} /></label>
          <label>Configuration de l’origine<select aria-label="Configuration de l’origine" value={profile.origin} onChange={(event)=>changeProfile("origin",event.target.value as MachineProfile["origin"])}><option value="unknown">Inconnue</option><option value="manual-xy">XY manuels · sans homing</option><option value="front-left-top">Avant gauche · dessus</option><option value="front-right-top">Avant droite · dessus</option><option value="center-top">Centre · dessus</option></select></label>
          {(["travelX","travelY","travelZ","maxFeedXY","maxFeedZ","acceleration","maxSpindle","rxBuffer","baudRate"] as const).map(key=><label key={key}>{key}<input aria-label={`Profil ${key}`} placeholder="Inconnu" type="number" value={profile[key]??""} onChange={(event)=>changeProfile(key,event.currentTarget.value===""?null:event.currentTarget.valueAsNumber)} /></label>)}
          {(["limitsX","limitsY","limitsZ"] as const).map((axis)=>profile[axis]?<div className="profile-limits" key={axis}><span>{axis}</span>{(["min","max"] as const).map(edge=><label key={edge}>{edge}<input aria-label={`${axis} ${edge}`} type="number" value={profile[axis]![edge]} onChange={(event)=>changeLimit(axis,edge,event.target.valueAsNumber)} /></label>)}</div>:<div className="profile-limits unknown-limits" key={axis}><span>{axis}</span><em>Inconnues — diagnostic requis</em></div>)}
          <label><input type="checkbox" checked={profile.limitSwitches} onChange={(event)=>changeProfile("limitSwitches",event.target.checked)} /> Fins de course présentes</label>
          <label><input type="checkbox" checked={profile.zProbe} onChange={(event)=>changeProfile("zProbe",event.target.checked)} /> Sonde Z présente</label>
          <label>Homing<select aria-label="Disponibilité du homing" value={profile.homingAvailable===null?"unknown":String(profile.homingAvailable)} onChange={(event)=>changeProfile("homingAvailable",event.target.value==="unknown"?null:event.target.value==="true")}><option value="unknown">Non confirmé</option><option value="false">Indisponible</option><option value="true">Disponible</option></select></label>
          <label>Épaisseur plaque de palpage<input aria-label="Épaisseur plaque de palpage" type="number" min="0" max="20" step="0.01" value={profile.probePlateThickness??""} onChange={(event)=>changeProfile("probePlateThickness",event.currentTarget.value===""?null:event.currentTarget.valueAsNumber)} /></label>
          <button onClick={()=>{const copy={...structuredClone(profile),id:`machine-${crypto.randomUUID()}`,name:`${profile.name} · copie`,updatedAt:new Date().toISOString()};setProfiles(current=>[...current,copy]);setProfile(copy)}}>Dupliquer le profil</button>
          <button onClick={()=>void run(async()=>{const valid=validateMachineProfile(profile),next=profiles.some(item=>item.id===valid.id)?profiles.map(item=>item.id===valid.id?valid:item):[...profiles,valid];await saveMachineProfiles(next);setProfiles(next);setMessage("Profil machine enregistré localement.")})}>Enregistrer le profil</button>
          <section className="probe-preparation" aria-label="Préparation du palpage">
            <h3>{realMode?"Palpage Z simple":"Palpage · préparation synthétique"}</h3>
            <p className={realMode?"real-only":"virtual-only"}>{realMode?"G38.2 APRÈS ARMEMENT ET CONFIRMATIONS · BROCHE INTERDITE":"AUCUN G38.2 · AUCUN MOUVEMENT RÉEL"}</p>
            <label>Mode<select aria-label="Mode de palpage préparé" value={probeSettings.mode} onChange={(event)=>setProbeSettings(current=>({...current,mode:event.target.value as ProbeSettings["mode"],plateThickness:event.target.value==="direct-copper"?0:profile.probePlateThickness??0.8}))}><option value="plate">Plaque métallique</option><option value="direct-copper">Cuivre direct · à qualifier</option></select></label>
            <label>Épaisseur de contact<input aria-label="Épaisseur de contact" type="number" min="0" max="20" step="0.01" value={probeSettings.plateThickness} disabled={probeSettings.mode==="direct-copper"} onChange={(event)=>setProbeSettings(current=>({...current,plateThickness:event.target.valueAsNumber}))} /></label>
            <label>Vitesse de recherche<input aria-label="Vitesse de recherche de palpage" type="number" value={probeSettings.searchFeed} onChange={(event)=>setProbeSettings(current=>({...current,searchFeed:event.target.valueAsNumber}))} /></label>
            <label>Distance maximale<input aria-label="Distance maximale de palpage" type="number" value={probeSettings.maxTravel} onChange={(event)=>setProbeSettings(current=>({...current,maxTravel:event.target.valueAsNumber}))} /></label>
            <label>Hauteur de dégagement<input aria-label="Hauteur de dégagement de palpage" type="number" value={probeSettings.retractHeight} onChange={(event)=>setProbeSettings(current=>({...current,retractHeight:event.target.valueAsNumber}))} /></label>
            <label><input type="checkbox" checked={probeSettings.doubleProbe} onChange={(event)=>setProbeSettings(current=>({...current,doubleProbe:event.target.checked}))} /> Double palpage préparé</label>
            <label>Vitesse second palpage<input aria-label="Vitesse du second palpage" type="number" value={probeSettings.secondFeed} onChange={(event)=>setProbeSettings(current=>({...current,secondFeed:event.target.valueAsNumber}))} /></label>
            {!realMode&&<button onClick={()=>void run(async()=>{validateProbeSettings(probeSettings);setMessage("Paramètres de palpage synthétiques cohérents. Sonde non testée matériellement.")})}>Valider les paramètres synthétiques</button>}
            {realMode&&<>
              <label><input type="checkbox" checked={spindleStopped} onChange={(event)=>setSpindleStopped(event.target.checked)} /> Je confirme que la broche est arrêtée et débranchée si possible</label>
              {probeSettings.mode==="direct-copper"&&<label><input type="checkbox" checked={directCopperConfirmed} onChange={(event)=>setDirectCopperConfirmed(event.target.checked)} /> J’accepte le mode cuivre direct expérimental</label>}
              <button disabled={!snapshot.connected||snapshot.commandInFlight} onClick={()=>void run(async()=>{const active=await sessionRef.current!.testProbeContact();setMessage(active?"Entrée PROBE ACTIVE — relâcher le contact avant tout palpage.":"Entrée PROBE inactive. Touchez plaque et outil pour vérifier l’état actif, puis relâchez.")})}>Lire l’état PROBE</button>
              <button disabled={!snapshot.realMotionArmed||!spindleStopped||snapshot.commandInFlight} onClick={()=>void runProbe(1)}>Lancer un palpage confirmé</button>
              <label>Mesures répétées<input aria-label="Nombre de mesures répétées" type="number" min="2" max="20" value={repeatCount} onChange={(event)=>setRepeatCount(event.target.valueAsNumber)} /></label>
              <button disabled={!snapshot.realMotionArmed||!spindleStopped||snapshot.commandInFlight} onClick={()=>void runProbe(repeatCount)}>Mesurer la répétabilité au même point</button>
              {repeatability&&<div className="repeatability-results"><span>Mesures : {probeMeasurements.map(value=>value.toFixed(4)).join(" · ")} mm</span><span>Min {repeatability.min.toFixed(4)} · max {repeatability.max.toFixed(4)}</span><span>Moyenne {repeatability.mean.toFixed(4)} · σ {repeatability.standardDeviation.toFixed(4)}</span><span>Écart maximal {repeatability.maxSpread.toFixed(4)} mm</span></div>}
              <p className="emergency-warning">Après le palpage : retirer obligatoirement les deux pinces crocodiles avant toute future utilisation de la broche.</p>
            </>}
            <div className="probe-statuses"><span>Entrée PROBE : {snapshot.probeActive===null?"non lue":snapshot.probeActive?"ACTIVE":"inactive"}</span><span>Cuivre direct : disponible</span><span>Palpage simple et répétabilité directement accessibles</span></div>
          </section>
          <h3>Console {realMode?"GRBL réelle":"virtuelle"}</h3>
          <div className="grbl-console" role="log" aria-label={realMode?"Console GRBL réelle":"Console GRBL virtuelle"}>{snapshot.log.map(entry=><div key={entry.id}><span>{entry.direction}</span> {entry.text}</div>)}</div>
          {message && <p className="machine-message" role="alert">{message}</p>}
          <p className="emergency-warning">Pause et interruption logicielles ne sont jamais un arrêt d’urgence physique.</p>
        </aside>
      </div>
      <AutoLevelPanel
        session={session}
        snapshot={snapshot}
        zReferenceReady={zReferenceReady}
        program={program}
        manufacturing={manufacturing}
        autoLevel={autoLevel}
        referenceFingerprint={referenceFingerprint}
        onChange={onAutoLevelChange}
        onProbeMarginChange={onProbeMarginChange}
        onResetPlacement={onResetPlacement}
        onMessage={setMessage}
      />
    </section>
  );
}
