import { useEffect, useMemo, useRef, useState } from "react";
import { analyzeGcodeProgram, type GcodeReport } from "../gcode/analyzer";
import {
  cloneGenericProfile,
  validateMachineProfile,
  type MachineProfile,
} from "./profile";
import type { ManufacturingSetup } from "../project/model";
import { loadMachineProfiles, saveMachineProfiles } from "../project/storage";
import { GrblSession, type GrblSnapshot } from "../grbl/session";
import { VirtualGrblTransport } from "../grbl/virtual";

export interface MachineProgramInput {
  name: string;
  text: string;
  toolDiameter?: number;
}

interface Props {
  initialPrograms: MachineProgramInput[];
  manufacturing: ManufacturingSetup;
  onClose: () => void;
}

const emptySnapshot: GrblSnapshot = {
  state: "Disconnected",
  connected: false,
  mpos: { x: 0, y: 0, z: 0 },
  wpos: { x: 0, y: 0, z: 0 },
  bufferUsed: 0,
  bufferSize: 128,
  completed: 0,
  total: 0,
  progress: 0,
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

export function MachineWorkspace({ initialPrograms, manufacturing, onClose }: Props) {
  const [programs, setPrograms] = useState(initialPrograms),
    [selected, setSelected] = useState(0),
    [profiles, setProfiles] = useState<MachineProfile[]>([cloneGenericProfile()]),
    [profile, setProfile] = useState<MachineProfile>(cloneGenericProfile()),
    [snapshot, setSnapshot] = useState(emptySnapshot),
    [stateIndex, setStateIndex] = useState(0),
    [playing, setPlaying] = useState(false),
    [speed, setSpeed] = useState(1),
    [sequence, setSequence] = useState(false),
    [toolDiameter, setToolDiameter] = useState(initialPrograms[0]?.toolDiameter ?? 1),
    [jogStep, setJogStep] = useState(1),
    [message, setMessage] = useState("");
  const transportRef = useRef<VirtualGrblTransport | null>(null),
    sessionRef = useRef<GrblSession | null>(null);
  const program = programs[selected];
  const report = useMemo(
    () =>
      program
        ? analyzeGcodeProgram(program.text, {
            policy: "external",
            machine: profile,
            stock: manufacturing,
            toolDiameter,
            safeZ: 0.5,
            arcTolerance: 0.02,
          })
        : null,
    [program, profile, manufacturing, toolDiameter],
  );

  useEffect(() => {
    loadMachineProfiles()
      .then((values) => {
        setProfiles(values);
        setProfile(values[0]);
      })
      .catch((error) => setMessage(error instanceof Error ? error.message : String(error)));
  }, []);

  useEffect(() => {
    const transport = new VirtualGrblTransport({ responseDelayMs: 12, fragmentSize: 9 }),
      session = new GrblSession(transport, profile),
      unsubscribe = session.subscribe(setSnapshot);
    transportRef.current = transport;
    sessionRef.current = session;
    return () => {
      unsubscribe();
      session.dispose();
      void transport.disconnect("Fermeture de l’espace Machine");
    };
  }, [profile.id, profile.rxBuffer]);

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
  }, [selected, program?.name]);

  const changeProfile = (key: keyof MachineProfile, value: string | number | boolean) =>
    setProfile((current) => ({ ...current, [key]: value, updatedAt: new Date().toISOString() }));
  const changeLimit = (
    axis: "limitsX" | "limitsY" | "limitsZ",
    edge: "min" | "max",
    value: number,
  ) =>
    setProfile((current) => ({
      ...current,
      [axis]: { ...current[axis], [edge]: value },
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

  return (
    <section className="machine-workspace">
      <header className="machine-header">
        <div>
          <span className="virtual-machine-badge">MACHINE VIRTUELLE</span>
          <h2>Qualification G-Code et contrôleur GRBL simulé</h2>
          <p>Aucun port série réel n’existe dans cette phase.</p>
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
          {!programs.length && <p className="muted">Importez un fichier externe ou calculez une opération dans l’atelier.</p>}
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
            <label><input type="checkbox" checked={sequence} onChange={(event)=>setSequence(event.target.checked)} /> Enchaîner les opérations</label>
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
            {program?.text.split(/\r?\n/).map((line,index)=><div className={active?.line===index+1?"active":""} key={index}><span>{index+1}</span><code>{line || " "}</code></div>)}
          </div>
          <p className="simulation-assumptions">Vue 2D : arcs segmentés à 0,02 mm de flèche cible ; matière retirée représentée par le diamètre nominal, sans faux-rond ni flexion. Temps : longueur/avance, rapides limités par le profil, sans modèle d’accélération. La vue 3D est différée car une représentation volumique non qualifiée serait trompeuse.</p>
        </div>

        <aside className="machine-controller">
          <div className="controller-title"><h3>Contrôleur GRBL</h3><span className={`controller-state ${snapshot.state.toLowerCase()}`}>{snapshot.state}</span></div>
          <p className="virtual-only">TRANSPORT VIRTUEL UNIQUEMENT</p>
          <div className="controller-actions">
            <button onClick={() => void run(() => sessionRef.current!.connect())} disabled={snapshot.connected}>Connecter</button>
            <button onClick={() => void run(() => sessionRef.current!.disconnect())} disabled={!snapshot.connected}>Déconnecter</button>
            <button onClick={() => void run(async()=>{if(!program||!report||report.errors.length)throw new Error("Programme absent ou bloqué");sessionRef.current!.load(program.text);await sessionRef.current!.start()})} disabled={!snapshot.connected || !report || !!report.errors.length}>Exécuter virtuellement</button>
            <button onClick={() => void run(() => sessionRef.current!.pause())}>Pause !</button>
            <button onClick={() => void run(() => sessionRef.current!.resume())}>Reprise ~</button>
            <button onClick={() => void run(() => sessionRef.current!.interrupt())}>Interrompre</button>
            <button onClick={() => void run(() => sessionRef.current!.reset())}>Reset virtuel</button>
          </div>
          <div className="controller-progress"><span>{snapshot.completed}/{snapshot.total} lignes</span><progress max={1} value={snapshot.progress} /><span>Buffer {snapshot.bufferUsed}/{snapshot.bufferSize} octets</span></div>
          <div className="coordinate-grid"><span>MPos X {snapshot.mpos.x.toFixed(3)}</span><span>Y {snapshot.mpos.y.toFixed(3)}</span><span>Z {snapshot.mpos.z.toFixed(3)}</span><span>WPos X {snapshot.wpos.x.toFixed(3)}</span><span>Y {snapshot.wpos.y.toFixed(3)}</span><span>Z {snapshot.wpos.z.toFixed(3)}</span></div>
          <div className="jog-panel">
            <h3>Déplacements simulés</h3>
            <label>Pas
              <select aria-label="Pas de déplacement simulé" value={jogStep} onChange={(event)=>setJogStep(Number(event.target.value))}>
                {[0.01,0.1,1,10].map(value=><option value={value} key={value}>{value} mm</option>)}
              </select>
            </label>
            {(["X","Y","Z"] as const).map(axis=><div key={axis}><span>{axis}</span><button onClick={()=>void run(()=>sessionRef.current!.jog(axis,-jogStep,100))}>−{jogStep}</button><button onClick={()=>void run(()=>sessionRef.current!.jog(axis,jogStep,100))}>+{jogStep}</button></div>)}
            <button onClick={()=>void run(()=>sessionRef.current!.setWorkZero(["X","Y","Z"]))}>Origine XYZ virtuelle</button>
          </div>
          <h3>Profil machine</h3>
          <select aria-label="Profil machine" value={profile.id} onChange={(event)=>{const value=profiles.find(item=>item.id===event.target.value);if(value)setProfile(value)}}>{profiles.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select>
          <p className="indicative-warning">Valeurs indicatives — courses réelles non mesurées.</p>
          <label>Nom du profil<input aria-label="Nom du profil machine" value={profile.name} onChange={(event)=>changeProfile("name",event.target.value)} /></label>
          <label>Firmware déclaré<input aria-label="Firmware déclaré" value={profile.firmware} onChange={(event)=>changeProfile("firmware",event.target.value)} /></label>
          <label>Configuration de l’origine<select aria-label="Configuration de l’origine" value={profile.origin} onChange={(event)=>changeProfile("origin",event.target.value as MachineProfile["origin"])}><option value="unknown">Inconnue</option><option value="front-left-top">Avant gauche · dessus</option><option value="front-right-top">Avant droite · dessus</option><option value="center-top">Centre · dessus</option></select></label>
          {(["travelX","travelY","travelZ","maxFeedXY","maxFeedZ","acceleration","maxSpindle","rxBuffer","baudRate"] as const).map(key=><label key={key}>{key}<input aria-label={`Profil ${key}`} type="number" value={profile[key]} onChange={(event)=>changeProfile(key,event.target.valueAsNumber)} /></label>)}
          {(["limitsX","limitsY","limitsZ"] as const).map((axis)=><div className="profile-limits" key={axis}><span>{axis}</span>{(["min","max"] as const).map(edge=><label key={edge}>{edge}<input aria-label={`${axis} ${edge}`} type="number" value={profile[axis][edge]} onChange={(event)=>changeLimit(axis,edge,event.target.valueAsNumber)} /></label>)}</div>)}
          <label><input type="checkbox" checked={profile.limitSwitches} onChange={(event)=>changeProfile("limitSwitches",event.target.checked)} /> Fins de course présentes</label>
          <label><input type="checkbox" checked={profile.zProbe} onChange={(event)=>changeProfile("zProbe",event.target.checked)} /> Sonde Z présente</label>
          <button onClick={()=>{const copy={...structuredClone(profile),id:`machine-${crypto.randomUUID()}`,name:`${profile.name} · copie`,updatedAt:new Date().toISOString()};setProfiles(current=>[...current,copy]);setProfile(copy)}}>Dupliquer le profil</button>
          <button onClick={()=>void run(async()=>{const valid=validateMachineProfile(profile),next=profiles.some(item=>item.id===valid.id)?profiles.map(item=>item.id===valid.id?valid:item):[...profiles,valid];await saveMachineProfiles(next);setProfiles(next);setMessage("Profil machine enregistré localement.")})}>Enregistrer le profil</button>
          <h3>Console virtuelle</h3>
          <div className="grbl-console" role="log" aria-label="Console GRBL virtuelle">{snapshot.log.map(entry=><div key={entry.id}><span>{entry.direction}</span> {entry.text}</div>)}</div>
          {message && <p className="machine-message" role="alert">{message}</p>}
          <p className="emergency-warning">Pause et interruption logicielles ne sont jamais un arrêt d’urgence physique.</p>
        </aside>
      </div>
    </section>
  );
}
