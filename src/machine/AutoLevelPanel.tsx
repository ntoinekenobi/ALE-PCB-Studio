import { useCncConfirmation, attachProbeConfirmation, removeProbeConfirmation } from "./CncConfirmation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { GrblSession, GrblSnapshot, HeightMapMeasurement } from "../grbl/session";
import { analyzeGcodeProgram } from "../gcode/analyzer";
import type { Segment } from "../cam/contracts";
import { compensateGcodeWithHeightMap, type CompensationResult } from "../probe/compensation";
import { heightMapStats, invalidateHeightMap, type HeightMap } from "../probe/height-map";
import { type ProbeSettings } from "../probe/planning";
import { planMachiningProbeGrid, probeMoveBlocker, probeTravelBlocker } from "../probe/workspace";
import type { AutoLevelProjectState, ManufacturingSetup } from "../project/model";
import type { MachineProgramInput } from "./MachineWorkspace";

interface Props {
  session: GrblSession | null;
  snapshot: GrblSnapshot;
  program: MachineProgramInput | undefined;
  manufacturing: ManufacturingSetup;
  autoLevel: AutoLevelProjectState;
  referenceFingerprint: string;
  onChange: (value: AutoLevelProjectState) => void;
  onProbeMarginChange?: (value: number) => void;
  onResetPlacement?: () => void;
  onMessage: (text: string) => void;
  onShowLaunch?: () => void;
  returnAfterMapping?: boolean;
  zReferenceReady?: boolean;
}

const download = (name: string, text: string) => {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" })), anchor = document.createElement("a");
  anchor.href = url; anchor.download = name; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
};
const key = (x: number, y: number) => `${x.toFixed(6)}:${y.toFixed(6)}`;
const readableDuration = (seconds: number) => {
  if(seconds < 60)return `environ ${Math.max(1,Math.ceil(seconds))} s`;
  const minutes=Math.ceil(seconds/60);
  return minutes < 60 ? `environ ${minutes} min` : `environ ${Math.floor(minutes/60)} h ${minutes%60} min`;
};

function Map2D({ map, segments, selected, onSelect }: { map: HeightMap; segments: Segment[]; selected: string | null; onSelect: (point: {x:number;y:number}) => void }) {
  const minX = map.x[0], maxX = map.x.at(-1)!, minY = map.y[0], maxY = map.y.at(-1)!, width = Math.max(1, maxX-minX), height = Math.max(1,maxY-minY);
  const stats = heightMapStats(map), span = Math.max(0.0001, stats.spread ?? 0.0001), reference = map.referenceZ ?? 0;
  return <svg className="height-map-2d" viewBox={`${minX-1} ${-maxY-1} ${width+2} ${height+2}`} aria-label="Carte de hauteur 2D">
    <rect x={minX} y={-maxY} width={width} height={height} />
    <g className="auto-level-toolpaths">{segments.map((segment,index)=><line key={index} x1={segment.from.x} y1={-segment.from.y} x2={segment.to.x} y2={-segment.to.y}/>)}</g>
    {map.points.map((point,index) => {
      const normalized = point.valid && point.z !== null ? (point.z-reference-(stats.min??0))/span : 0;
      return <circle key={index} cx={point.x} cy={-point.y} r={Math.max(width,height)/70+0.12}
        className={`${point.valid?"valid":"invalid"} ${selected===key(point.x,point.y)?"selected":""}`}
        fill={point.valid?`hsl(${220-normalized*220} 75% 58%)`:undefined}
        onClick={()=>onSelect(point)}><title>{`X ${point.x.toFixed(3)} Y ${point.y.toFixed(3)} Z ${point.z?.toFixed(5)??"invalide"}`}</title></circle>
    })}
  </svg>;
}

function Map3D({ map, amplification }: { map: HeightMap; amplification: number }) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number } | null>(null);
  const valid = map.points.filter((point)=>point.valid&&point.z!==null), reference=map.referenceZ??valid[0]?.z??0;
  if (!valid.length) return <div className="height-map-empty">Aucun point valide</div>;
  const minX=map.x[0],minY=map.y[0],scale=8, project=(point:{x:number;y:number;z:number|null})=>{
    const x=(point.x-minX)*scale,y=(point.y-minY)*scale,z=((point.z??reference)-reference)*amplification*100;
    return {x:30+x-y*.45,y:170-y*.45-z};
  };
  const projected = valid.map(project);
  const minPX = Math.min(...projected.map((point) => point.x));
  const maxPX = Math.max(...projected.map((point) => point.x));
  const minPY = Math.min(...projected.map((point) => point.y));
  const maxPY = Math.max(...projected.map((point) => point.y));
  const fit = Math.min(330 / Math.max(1, maxPX - minPX), 170 / Math.max(1, maxPY - minPY));
  const centerX = (minPX + maxPX) / 2, centerY = (minPY + maxPY) / 2;
  const width=map.x.length, lines:string[]=[];
  for(let iy=0;iy<map.y.length;iy++) for(let ix=0;ix<map.x.length-1;ix++){
    const a=map.points[iy*width+ix],b=map.points[iy*width+ix+1]; if(a.valid&&b.valid){const p=project(a),q=project(b);lines.push(`${p.x},${p.y} ${q.x},${q.y}`)}
  }
  for(let ix=0;ix<map.x.length;ix++) for(let iy=0;iy<map.y.length-1;iy++){
    const a=map.points[iy*width+ix],b=map.points[(iy+1)*width+ix]; if(a.valid&&b.valid){const p=project(a),q=project(b);lines.push(`${p.x},${p.y} ${q.x},${q.y}`)}
  }
  return <>
    <div className="height-map-tools">
      <button aria-label="Zoom arrière de la carte 3D" onClick={() => setZoom((value) => Math.max(1, value / 1.5))}>−</button>
      <button aria-label="Zoom avant de la carte 3D" onClick={() => setZoom((value) => Math.min(8, value * 1.5))}>+</button>
      <button onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}>Ajuster la vue 3D</button>
    </div>
    <svg className="height-map-3d" viewBox="0 0 360 200" aria-label="Surface de hauteur 3D amplifiée"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, y: event.clientY };
      }}
      onPointerMove={(event) => {
        if (!drag.current) return;
        const viewport = event.currentTarget.getBoundingClientRect();
        const scale = Math.min(viewport.width / 360, viewport.height / 200);
        const dx = (event.clientX - drag.current.x) / scale;
        const dy = (event.clientY - drag.current.y) / scale;
        drag.current = { x: event.clientX, y: event.clientY };
        setPan((position) => ({ x: position.x + dx, y: position.y + dy }));
      }}
      onLostPointerCapture={() => { drag.current = null; }}>
      <g transform={`translate(${180 + pan.x} ${100 + pan.y}) scale(${fit * zoom}) translate(${-centerX} ${-centerY})`}>
        {lines.map((points,index)=><polyline key={index} points={points}/>) }
        {valid.map((point,index)=>{const p=projected[index];return <circle key={index} cx={p.x} cy={p.y} r={2 / (fit * zoom)}><title>{point.z!.toFixed(5)} mm</title></circle>})}
      </g>
    </svg>
  </>;
}

export function AutoLevelPanel({ session, snapshot, program, manufacturing, autoLevel, referenceFingerprint, onChange, onProbeMarginChange, onResetPlacement, onMessage, onShowLaunch, returnAfterMapping, zReferenceReady = false }: Props) {
  const margin=manufacturing.probeMargin;
  const [spacing,setSpacing]=useState(10), [segmentLength,setSegmentLength]=useState(.25),
    [settings,setSettings]=useState<ProbeSettings>({mode:"direct-copper",plateThickness:0,searchFeed:50,maxTravel:5,retractHeight:2,doubleProbe:false,secondFeed:10}),
    [referenceKey,setReferenceKey]=useState<string|null>(null),
    [progress,setProgress]=useState({completed:0,total:0,running:false}),
    [live,setLive]=useState<HeightMapMeasurement[]>([]), [selectedPoint,setSelectedPoint]=useState<string|null>(null),
    [amplification,setAmplification]=useState(10), [compensation,setCompensation]=useState<CompensationResult|null>(null),
    [error,setError]=useState(""), [pendingLaunch,setPendingLaunch]=useState(false);
  const [exportStatus, setExportStatus] = useState("");
  const { confirm: confirmCnc, dialog: cncDialog } = useCncConfirmation(JSON.stringify([
    program?.name, program?.toolId, program?.text, referenceFingerprint,
    snapshot.connected, snapshot.realMotionArmed, settings, spacing,
  ]));
  const initialMapChecked=useRef(false);
  const physicalReferenceSeen=useRef(false);
  useEffect(()=>{
    if(initialMapChecked.current)return;
    initialMapChecked.current=true;
    if(autoLevel.map&&!autoLevel.map.invalidatedReason)
      onChange({...autoLevel,map:invalidateHeightMap(autoLevel.map,"Nouvelle session : références physiques à requalifier"),compensatedPrograms:[]});
  },[autoLevel,onChange]);
  useEffect(()=>{
    if(snapshot.realMotionArmed&&snapshot.positionConfirmed)physicalReferenceSeen.current=true;
    if(
      physicalReferenceSeen.current&&autoLevel.map&&!autoLevel.map.invalidatedReason&&
      (!snapshot.stoppingManufacturing||!snapshot.connected)&&
      (!snapshot.connected||!snapshot.positionConfirmed||["Alarm","Error","Interrupted","Disconnected"].includes(snapshot.state))
    ) onChange({...autoLevel,map:invalidateHeightMap(autoLevel.map,"Référence physique perdue, désarmée ou incertaine"),compensatedPrograms:[]});
  },[snapshot.connected,snapshot.positionConfirmed,snapshot.realMotionArmed,snapshot.state,snapshot.stoppingManufacturing,autoLevel,onChange]);
  const cutSegments=useMemo(()=>program?analyzeGcodeProgram(program.text,{policy:"external"}).segments.filter(segment=>!segment.rapid&&Math.min(segment.from.z,segment.to.z)<0):[],[program]);
  const planning=useMemo(()=>{
    try { return {plan:planMachiningProbeGrid(cutSegments,manufacturing,spacing,settings,program?.boardOutline,(program?.toolDiameter??0)/2),error:""}; }
    catch(caught) { return {plan:null,error:caught instanceof Error?caught.message:String(caught)}; }
  },[cutSegments,manufacturing,spacing,settings,program]);
  const plan=planning.plan, area=plan?.area;
  const programFitsArea=!!plan&&!plan.blockedCount;
  const map=autoLevel.map, stats=map?heightMapStats(map):null;
  const readyRecord = program && map && !map.invalidatedReason &&
    map.referenceFingerprint === referenceFingerprint
    ? autoLevel.compensatedPrograms.find((item) =>
        item.mapId === map.id && item.name === program.name &&
        item.toolId === (program.toolId ?? "unknown") &&
        item.originalGcode === program.text && item.analysisErrors.length === 0)
    : undefined;
  const exportProgram = (name: string, text: string, label: string) => {
    download(name, text);
    setExportStatus(`Téléchargement demandé · ${label}, ${new Date().toLocaleTimeString("fr-FR")}`);
  };
  const updateMargin=(value:number)=>{
    if(autoLevel.map&&!autoLevel.map.invalidatedReason)onChange({map:invalidateHeightMap(autoLevel.map,"Marge de cartographie modifiée"),compensatedPrograms:[]});
    onProbeMarginChange?.(value);
  };
  const currentReferenceKey=JSON.stringify({settings,toolId:program?.toolId});
  const referenceReady=(referenceKey===currentReferenceKey||zReferenceReady)&&snapshot.connected&&snapshot.realMotionArmed&&snapshot.positionConfirmed&&snapshot.workOriginReady;
  const travelHeight=Math.max(program?.parameters?.safeZ??5,settings.retractHeight);
  const mappingRequest={...settings,travelHeight,spindleStoppedConfirmed:true,directCopperExperimentalConfirmed:true};
  const referenceBlocker=!session?"CNC non connectée":!snapshot.connected?"CNC non connectée":!snapshot.realMotionArmed?"Mouvements CNC non disponibles":null;
  useEffect(()=>{
    if(!snapshot.connected||(!snapshot.stoppingManufacturing&&(!snapshot.realMotionArmed||["Alarm","Error","Interrupted","Disconnected"].includes(snapshot.state))))
      setReferenceKey(null);
  },[snapshot.connected,snapshot.realMotionArmed,snapshot.state,snapshot.stoppingManufacturing]);
  const prepareReference=async()=>{
    try{
      setError("");
      if(!session)throw new Error("Session GRBL absente");
      if(!snapshot.connected)throw new Error("Connecter la CNC avant le palpage Z0");
      if(!snapshot.realMotionArmed)throw new Error("Armer les mouvements réels avant le palpage Z0");
      await session.probeZ({...settings,spindleStoppedConfirmed:true,directCopperExperimentalConfirmed:true});
      setReferenceKey(currentReferenceKey);
      if(autoLevel.map)onChange({map:invalidateHeightMap(autoLevel.map,"Nouveau palpage Z0 : ancienne carte invalidée"),compensatedPrograms:[]});
      onMessage("Z0 mesuré. Cartographie en cours.");
      return true;
    }catch(caught){setReferenceKey(null);setError(caught instanceof Error?caught.message:String(caught));return false}
  };
  const buildMap=(measurements:HeightMapMeasurement[],reason:string|null):HeightMap=>{
    if(!plan)throw new Error("Plan de palpage invalide");const measured=new Map(measurements.map(item=>[key(item.x,item.y),item.surfaceWorkZ]));
    const points=plan.points.map(point=>{const z=measured.get(key(point.x,point.y));return{x:point.x,y:point.y,z:z??null,valid:z!==undefined&&point.blockedBy===null}});
    return {id:crypto.randomUUID(),source:"real-probe",x:plan.x,y:plan.y,points,referenceFingerprint,toolId:program?.toolId??"unknown",createdAt:new Date().toISOString(),invalidatedReason:reason,mode:settings.mode,plateThickness:settings.plateThickness,referenceZ:0,spacing};
  };
  const createCompensation=(targetMap:HeightMap)=>{
    if(!program)return null;
    const result=compensateGcodeWithHeightMap(program.text,targetMap,{maxSegmentLength:segmentLength,toolDiameter:program.toolDiameter??1,toolAngle:program.toolAngle??0,toolTipDiameter:program.toolTipDiameter??0,stock:manufacturing});
    const record={name:program.name,toolId:program.toolId??"unknown",originalGcode:program.text,compensatedGcode:result.compensated,mapId:targetMap.id,createdAt:new Date().toISOString(),segmentLength,analysisErrors:result.compensatedAnalysis.errors.map(item=>item.message)};
    return {result,record};
  };
  const startMap=async(referenceVerified=referenceReady)=>{
    setError("");setCompensation(null);setLive([]);
    if(!session){setError("Session GRBL absente");return}
    if(!plan){setError("Plan de cartographie absent ou invalide");return}
    if(!program){setPendingLaunch(true);return}
    if(!programFitsArea){setError(plan?.points.find(point=>point.blockedBy)?.blockedBy??"Zone de palpage hors des limites accessibles");return}
    if(plan.blockedCount){setError("La grille contient des points dans une zone interdite ; ajuster la zone ou les fixations");return}
    if(!snapshot.realMotionArmed){setError("Armer les mouvements réels avant la cartographie");return}
    const measured:HeightMapMeasurement[]=[];setProgress({completed:0,total:plan.measurableCount,running:true});
    try{
      const result=await session.mapSurface(plan.points.map(point=>({x:point.x,y:point.y})),mappingRequest,referenceVerified,(completed,total,measurement)=>{measured.push(measurement);setLive([...measured]);setProgress({completed,total,running:true})});
      const next=buildMap(result,null);
      const others=autoLevel.compensatedPrograms.filter(item=>item.name!==program?.name);
      let returnStatus = "";
      if (returnAfterMapping) {
        try {
          const last=plan.points.at(-1)!, corner={x:0,y:last.y};
          const blocker=probeTravelBlocker(last,corner,manufacturing,(program.toolDiameter??0)/2)??
            probeTravelBlocker(corner,{x:0,y:0},manufacturing,(program.toolDiameter??0)/2);
          if(blocker)throw new Error(blocker);
          await session.returnToWorkOrigin(travelHeight);
          returnStatus = " Retour XY0 effectué.";
        } catch (caught) {
          const detail = caught instanceof Error ? caught.message : String(caught);
          returnStatus = ` Retour XY0 non effectué : ${detail}.`;
        }
      }
      setProgress({completed:result.length,total:result.length,running:false});
      const afterReturn = session.snapshot();
      if (!afterReturn.connected || !afterReturn.positionConfirmed || !afterReturn.realMotionArmed) {
        const reason = "Références devenues incertaines après la cartographie";
        onChange({map:invalidateHeightMap(next,reason),compensatedPrograms:[]});
        setError(`${reason}.${returnStatus}`);
        return;
      }
      try{
        const generated=createCompensation(next);
        setCompensation(generated?.result??null);
        onChange({map:next,compensatedPrograms:generated?[...others,generated.record]:others});
        onMessage(`Auto-Level terminé : ${result.length} points mesurés et G-Code compensé prêt.${returnStatus} Retirer les pinces crocodiles.`)
      }catch(caught){
        const message=caught instanceof Error?caught.message:String(caught);
        onChange({map:next,compensatedPrograms:others});
        setError(`Carte de hauteur valide (${result.length} points), mais compensation impossible : ${message}`);
        onMessage(`Cartographie terminée et conservée. Corriger la trajectoire avant de recalculer la compensation.${returnStatus}`);
      }
      await confirmCnc(removeProbeConfirmation);
    }catch(caught){const message=caught instanceof Error?caught.message:String(caught);setReferenceKey(null);setError(message);setProgress(value=>({...value,running:false}));if(measured.length){const partial=buildMap(measured,`Cartographie incomplète : ${message}`);onChange({map:partial,compensatedPrograms:[]})}}
  };
  const runAutoLevel=async()=>{
    setError("");
    if(referenceBlocker){setError(referenceBlocker);return}
    if(!program){setPendingLaunch(true);return}
    if(!plan){setError(planning.error);return}
    if(!programFitsArea){setError(plan?.points.find(point=>point.blockedBy)?.blockedBy??"Zone de palpage hors des limites accessibles");return}
    const approachBlocker=probeTravelBlocker(snapshot.wpos,plan.points[0],manufacturing,(program.toolDiameter??0)/2);
    if(approachBlocker){setError(`Accès à la grille après dégagement Z : ${approachBlocker}.`);return}
    if(!referenceReady){
      const initialBlocker=probeMoveBlocker(snapshot.wpos,snapshot.wpos,manufacturing,program.boardOutline,(program.toolDiameter??0)/2);
      if(initialBlocker){setError("Le Z0 de cet outil doit être établi avant le déplacement vers la grille. Aucun palpage ne sera effectué sur la bordure.");return}
    }
    if (!await confirmCnc(attachProbeConfirmation("lancer l’Auto-Level", settings.mode, program.toolName))) return;
    if(referenceReady){await startMap(true);return}
    if(await prepareReference())await startMap(true);
  };
  useEffect(()=>{
    if(!pendingLaunch||!program)return;
    setPendingLaunch(false);
    void runAutoLevel();
  },[pendingLaunch,program]);
  const remeasure=async()=>{
    if(!map||map.invalidatedReason||map.referenceFingerprint!==referenceFingerprint||!selectedPoint||!session)return;const point=map.points.find(item=>key(item.x,item.y)===selectedPoint);if(!point)return;
    try{setError("");const blocker=probeMoveBlocker(point,point,manufacturing,program?.boardOutline,(program?.toolDiameter??0)/2)??probeTravelBlocker(snapshot.wpos,point,manufacturing,(program?.toolDiameter??0)/2);if(blocker)throw new Error(blocker);if(!await confirmCnc(attachProbeConfirmation("remesurer le point",settings.mode,program?.toolName)))return;const [measurement]=await session.mapSurface([{x:point.x,y:point.y}],mappingRequest,referenceReady);const points=map.points.map(item=>key(item.x,item.y)===selectedPoint?{...item,z:measurement.surfaceWorkZ,valid:true}:item),allValid=points.every(item=>item.valid&&item.z!==null),next={...map,points,referenceZ:map.referenceZ??measurement.surfaceWorkZ,invalidatedReason:allValid?null:map.invalidatedReason},generated=createCompensation(next),others=autoLevel.compensatedPrograms.filter(item=>item.name!==program?.name);setCompensation(generated?.result??null);onChange({map:next,compensatedPrograms:generated?[...others,generated.record]:others});onMessage("Point remesuré et compensation mise à jour.");await confirmCnc(removeProbeConfirmation) }catch(caught){setReferenceKey(null);setError(caught instanceof Error?caught.message:String(caught))}
  };
  const compensate=()=>{
    try{setError("");if(!map||!program)throw new Error("Carte ou programme absent");if(map.referenceFingerprint!==referenceFingerprint)throw new Error("Carte issue d’un autre état du projet");if(map.toolId!==(program.toolId??"unknown"))throw new Error("La référence outil ne correspond pas au programme sélectionné");const result=compensateGcodeWithHeightMap(program.text,map,{maxSegmentLength:segmentLength,toolDiameter:program.toolDiameter??1,toolAngle:program.toolAngle??0,toolTipDiameter:program.toolTipDiameter??0,stock:manufacturing});setCompensation(result);const record={name:program.name,toolId:program.toolId??"unknown",originalGcode:program.text,compensatedGcode:result.compensated,mapId:map.id,createdAt:new Date().toISOString(),segmentLength,analysisErrors:result.compensatedAnalysis.errors.map(item=>item.message)},others=autoLevel.compensatedPrograms.filter(item=>item.name!==program.name);onChange({map,compensatedPrograms:[...others,record]});onMessage("G-Code compensé vérifié sans erreur.") }catch(caught){setError(caught instanceof Error?caught.message:String(caught))}
  };
  return <section className="auto-level-panel" aria-label="Auto-Level">
    {cncDialog}
    <header><div><span>AUTO-LEVEL</span><h2>Mesurer la surface du cuivre</h2><p>Mesure facultative de la zone à graver, à l’écart des bords et des fixations.</p></div>{progress.running&&<strong>{progress.completed}/{progress.total}</strong>}</header>
    {(!program||pendingLaunch)&&<p className="safe" role="status">Préparation automatique des trajectoires… l’Auto-Level démarrera dès qu’elles seront prêtes.</p>}
    <div className="auto-level-grid">
      <div className="auto-level-controls">
        <h3>Mesure</h3>
        <label>Marge réservée aux fixations<input aria-label="Marge intérieure de cartographie" type="number" min="0" max="50" step="0.5" value={margin} onChange={event=>Number.isFinite(event.target.valueAsNumber)&&updateMargin(event.target.valueAsNumber)}/><small>Cette marge exclut les bords et les fixations du palpage et de l’usinage. Elle ne déplace pas le zéro XY.</small></label>
        {(Math.abs(manufacturing.placementX)>1e-9||Math.abs(manufacturing.placementY)>1e-9)&&<div className="placement-warning"><strong>Le Gerber est actuellement décalé de X{manufacturing.placementX.toFixed(3)} / Y{manufacturing.placementY.toFixed(3)} mm.</strong><button onClick={onResetPlacement}>Remettre le Gerber à ses coordonnées d’origine</button></div>}
        <label>Écart entre les points<input aria-label="Espacement de cartographie" type="number" min="2" max="50" step="0.5" value={spacing} onChange={event=>setSpacing(event.target.valueAsNumber)}/><small>Plus l’écart est grand, plus la mesure est rapide.</small></label>
        <div className="spacing-presets" aria-label="Raccourcis d’espacement">{[5,10,15].map(value=><button key={value} className={spacing===value?"selected":""} onClick={()=>setSpacing(value)}>{value} mm</button>)}</div>
        <p className="grid-summary">{plan?`${plan.x.length} × ${plan.y.length} = ${plan.measurableCount} points · ${readableDuration(plan.estimatedSeconds)}`:planning.error}</p>
        {area&&<p className="work-area">Zone CNC mesurée : {area.minX.toFixed(1)} à {area.maxX.toFixed(1)} mm en X · {area.minY.toFixed(1)} à {area.maxY.toFixed(1)} mm en Y</p>}
        {plan&&!programFitsArea&&<p className="warning">La gravure empiète sur la marge réservée aux fixations. Cette zone ne doit pas être palpée.</p>}
        <label>Mode<select aria-label="Mode Auto-Level" value={settings.mode} onChange={event=>setSettings(value=>({...value,mode:event.target.value as ProbeSettings["mode"],plateThickness:event.target.value==="direct-copper"?0:.8}))}><option value="direct-copper">Cuivre direct</option><option value="plate">Plaque acier</option></select></label>
        <details className="auto-level-advanced"><summary>Réglages avancés</summary>
          <label>Épaisseur<input aria-label="Épaisseur Auto-Level" type="number" step=".01" disabled={settings.mode==="direct-copper"} value={settings.plateThickness} onChange={event=>setSettings(value=>({...value,plateThickness:event.target.valueAsNumber}))}/></label>
          <label>Vitesse<input aria-label="Vitesse Auto-Level" type="number" value={settings.searchFeed} onChange={event=>setSettings(value=>({...value,searchFeed:event.target.valueAsNumber}))}/></label>
          <label>Dégagement<input aria-label="Dégagement Auto-Level" type="number" value={settings.retractHeight} onChange={event=>setSettings(value=>({...value,retractHeight:event.target.valueAsNumber}))}/></label>
          <label>Recherche max<input aria-label="Recherche maximale Auto-Level" type="number" value={settings.maxTravel} onChange={event=>setSettings(value=>({...value,maxTravel:event.target.valueAsNumber}))}/></label>
        </details>
        {referenceBlocker&&<p className="warning">{referenceBlocker}</p>}
        <button className="auto-level-primary" disabled={progress.running||snapshot.commandInFlight||snapshot.probeNeedsStop||snapshot.stoppingManufacturing} onClick={()=>void runAutoLevel()}>Lancer l’Auto-Level</button>
        {returnAfterMapping && <small>Départ vers la grille et retour XY0 à la hauteur de sécurité. Les points palpés restent hors des bordures et des fixations.</small>}
        <div className="map-actions"><button disabled={!snapshot.connected||snapshot.stoppingManufacturing||!snapshot.probeNeedsStop} onClick={()=>void (async()=>{
          try {
            const restored=await session?.cancelHeightMapping();
            onMessage(restored?"Palpage arrêté. Repère conservé et vérifié ; retour XY0 disponible.":"Palpage arrêté, repère non confirmé.");
          } catch(caught) { setError(caught instanceof Error?caught.message:String(caught)); }
        })()}>Arrêter</button><button disabled={!selectedPoint||!referenceReady||progress.running||!!map?.invalidatedReason} onClick={()=>void remeasure()}>Remesurer le point</button></div>
        <progress max={Math.max(1,progress.total)} value={progress.completed}/>
      </div>
      <div className="auto-level-visuals">
        <h3>Prévisualisation et mesures</h3>
        {map?<Map2D map={map} segments={cutSegments} selected={selectedPoint} onSelect={point=>setSelectedPoint(key(point.x,point.y))}/>:plan?<Map2D map={buildMap(live,null)} segments={cutSegments} selected={selectedPoint} onSelect={point=>setSelectedPoint(key(point.x,point.y))}/>:<div className="height-map-empty">Aucune grille</div>}
        {map&&<><label>Amplification Z 3D<input aria-label="Amplification Z" type="range" min="1" max="100" value={amplification} onChange={event=>setAmplification(event.target.valueAsNumber)}/><span>×{amplification}</span></label><Map3D map={map} amplification={amplification}/></>}
        {stats&&<div className="height-stats"><span>Valides {stats.count} · invalides {stats.invalid}</span><span>Min relatif {stats.min?.toFixed(5)??"—"} mm</span><span>Max relatif {stats.max?.toFixed(5)??"—"} mm</span><span>Écart de hauteur mesuré {stats.spread?.toFixed(5)??"—"} mm</span>{map?.invalidatedReason&&<strong>Mesures conservées · compensation indisponible. {map.invalidatedReason}.</strong>}<button disabled={!!map?.invalidatedReason} onClick={()=>map&&onChange({map:invalidateHeightMap(map,"Plaque ou références déclarées modifiées"),compensatedPrograms:[]})}>Invalider la carte</button></div>}
      </div>
      <div className="compensation-panel">
        <h3>Programme compensé</h3>
        <p role="status">{readyRecord
          ? `G-Code compensé prêt · calculé à ${new Date(readyRecord.createdAt).toLocaleTimeString("fr-FR")}`
          : "La compensation est calculée automatiquement après la mesure."}</p>
        {onShowLaunch && <button onClick={onShowLaunch}>Voir le lancement de la gravure</button>}
        <label>Segmentation maximale<input aria-label="Segmentation Auto-Level" type="number" min=".05" max="5" step=".05" value={segmentLength} onChange={event=>setSegmentLength(event.target.valueAsNumber)}/></label>
        <button disabled={!map||!!map.invalidatedReason||!program} onClick={compensate}>Recalculer la compensation</button>
        {readyRecord && <div className="compensation-results">
          {compensation?.compensated === readyRecord.compensatedGcode && <>
            <span>{compensation.generatedSegments} segments</span>
            <span>Correction {compensation.minCorrection.toFixed(5)} à {compensation.maxCorrection.toFixed(5)} mm</span>
            <span>Diamètre V effectif théorique {compensation.effectiveVBitDiameter?.toFixed(4)??"n/a"} mm</span>
          </>}
          <button onClick={()=>exportProgram(`${readyRecord.name}-ORIGINAL.nc`,readyRecord.originalGcode,"original")}>Exporter original</button>
          <button onClick={()=>exportProgram(`${readyRecord.name}-COMPENSE.nc`,readyRecord.compensatedGcode,"compensé")}>Exporter compensé</button>
          {exportStatus && <p role="status">{exportStatus}</p>}
        </div>}
      </div>
    </div>
    {error&&<p className="auto-level-error" role="alert">{error}</p>}
    <p className="emergency-warning">Retirez les pinces crocodiles avant de lancer la broche.</p>
  </section>;
}
