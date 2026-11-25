import { useEffect, useMemo, useRef, useState } from "react";
import type { GrblSession, GrblSnapshot, HeightMapMeasurement } from "../grbl/session";
import { analyzeGcodeProgram } from "../gcode/analyzer";
import { compensateGcodeWithHeightMap, type CompensationResult } from "../probe/compensation";
import { heightMapStats, invalidateHeightMap, type HeightMap } from "../probe/height-map";
import { planProbeGrid, type ProbeArea, type ProbeSettings } from "../probe/planning";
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
  onMessage: (text: string) => void;
}

const download = (name: string, text: string) => {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" })), anchor = document.createElement("a");
  anchor.href = url; anchor.download = name; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
};
const key = (x: number, y: number) => `${x.toFixed(6)}:${y.toFixed(6)}`;

function Map2D({ map, selected, onSelect }: { map: HeightMap; selected: string | null; onSelect: (point: {x:number;y:number}) => void }) {
  const minX = map.x[0], maxX = map.x.at(-1)!, minY = map.y[0], maxY = map.y.at(-1)!, width = Math.max(1, maxX-minX), height = Math.max(1,maxY-minY);
  const stats = heightMapStats(map), span = Math.max(0.0001, stats.spread ?? 0.0001), reference = map.referenceZ ?? 0;
  return <svg className="height-map-2d" viewBox={`${minX-1} ${-maxY-1} ${width+2} ${height+2}`} aria-label="Carte de hauteur 2D">
    <rect x={minX} y={-maxY} width={width} height={height} />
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
  const valid = map.points.filter((point)=>point.valid&&point.z!==null), reference=map.referenceZ??valid[0]?.z??0;
  if (!valid.length) return <div className="height-map-empty">Aucun point valide</div>;
  const minX=map.x[0],minY=map.y[0],scale=8, project=(point:{x:number;y:number;z:number|null})=>{
    const x=(point.x-minX)*scale,y=(point.y-minY)*scale,z=((point.z??reference)-reference)*amplification*100;
    return {x:30+x-y*.45,y:170-y*.45-z};
  };
  const width=map.x.length, lines:string[]=[];
  for(let iy=0;iy<map.y.length;iy++) for(let ix=0;ix<map.x.length-1;ix++){
    const a=map.points[iy*width+ix],b=map.points[iy*width+ix+1]; if(a.valid&&b.valid){const p=project(a),q=project(b);lines.push(`${p.x},${p.y} ${q.x},${q.y}`)}
  }
  for(let ix=0;ix<map.x.length;ix++) for(let iy=0;iy<map.y.length-1;iy++){
    const a=map.points[iy*width+ix],b=map.points[(iy+1)*width+ix]; if(a.valid&&b.valid){const p=project(a),q=project(b);lines.push(`${p.x},${p.y} ${q.x},${q.y}`)}
  }
  return <svg className="height-map-3d" viewBox="0 0 360 200" aria-label="Surface de hauteur 3D amplifiée">
    {lines.map((points,index)=><polyline key={index} points={points}/>) }
    {valid.map((point,index)=>{const p=project(point);return <circle key={index} cx={p.x} cy={p.y} r="2.5"><title>{point.z!.toFixed(5)} mm</title></circle>})}
  </svg>;
}

export function AutoLevelPanel({ session, snapshot, program, manufacturing, autoLevel, referenceFingerprint, onChange, onMessage }: Props) {
  const [areaMode,setAreaMode]=useState<"automatic"|"manual">("manual"),
    [manualArea,setManualArea]=useState<ProbeArea>({minX:0,maxX:20,minY:0,maxY:20}),
    [spacing,setSpacing]=useState(5), [segmentLength,setSegmentLength]=useState(.25),
    [settings,setSettings]=useState<ProbeSettings>({mode:"direct-copper",plateThickness:0,searchFeed:50,maxTravel:5,retractHeight:2,doubleProbe:false,secondFeed:10}),
    [spindleStopped,setSpindleStopped]=useState(false), [directConfirmed,setDirectConfirmed]=useState(true),
    [referenceKey,setReferenceKey]=useState<string|null>(null),
    [progress,setProgress]=useState({completed:0,total:0,running:false}),
    [live,setLive]=useState<HeightMapMeasurement[]>([]), [selectedPoint,setSelectedPoint]=useState<string|null>(null),
    [amplification,setAmplification]=useState(10), [compensation,setCompensation]=useState<CompensationResult|null>(null),
    [error,setError]=useState("");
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
      (!snapshot.connected||!snapshot.positionConfirmed||["Alarm","Error","Interrupted","Disconnected"].includes(snapshot.state))
    ) onChange({...autoLevel,map:invalidateHeightMap(autoLevel.map,"Référence physique perdue, désarmée ou incertaine"),compensatedPrograms:[]});
  },[snapshot.connected,snapshot.positionConfirmed,snapshot.realMotionArmed,snapshot.state,autoLevel,onChange]);
  const automaticArea=useMemo<ProbeArea|null>(()=>{
    if(!program)return null; const report=analyzeGcodeProgram(program.text,{policy:"external"});
    if(!report.segments.length)return null;
    return {minX:report.bounds.min.x,maxX:report.bounds.max.x,minY:report.bounds.min.y,maxY:report.bounds.max.y};
  },[program]);
  const area=areaMode==="automatic"?(automaticArea??manualArea):manualArea;
  const plan=useMemo(()=>{try{return planProbeGrid(area,spacing,manufacturing.forbiddenZones,settings)}catch{return null}},[area,spacing,manufacturing.forbiddenZones,settings]);
  const map=autoLevel.map, stats=map?heightMapStats(map):null;
  const areaWithinStock=!manufacturing.stockConfigured||(
    area.minX>=manufacturing.stockOriginX&&area.maxX<=manufacturing.stockOriginX+manufacturing.stockWidth&&
    area.minY>=manufacturing.stockOriginY&&area.maxY<=manufacturing.stockOriginY+manufacturing.stockHeight
  );
  const currentReferenceKey=JSON.stringify(settings);
  const referenceReady=referenceKey===currentReferenceKey&&snapshot.connected&&snapshot.realMotionArmed&&snapshot.positionConfirmed;
  const referenceBlocker=!session?"Session GRBL absente":!snapshot.connected?"Connecter la CNC avant le palpage Z0":!snapshot.realMotionArmed?"Réarmer les mouvements réels après le diagnostic ou l’erreur précédente":!spindleStopped?"Cocher « Broche arrêtée et zone libre »":null;
  useEffect(()=>{if(!snapshot.connected||!snapshot.realMotionArmed||["Alarm","Error","Interrupted","Disconnected"].includes(snapshot.state))setReferenceKey(null)},[snapshot.connected,snapshot.realMotionArmed,snapshot.state]);
  const prepareReference=async()=>{
    try{
      setError("");
      if(!session)throw new Error("Session GRBL absente");
      if(!snapshot.connected)throw new Error("Connecter la CNC avant le palpage Z0");
      if(!snapshot.realMotionArmed)throw new Error("Armer les mouvements réels avant le palpage Z0");
      if(!spindleStopped)throw new Error("Confirmer que la broche est arrêtée et que la zone est libre");
      await session.probeZ({...settings,spindleStoppedConfirmed:spindleStopped,directCopperExperimentalConfirmed:directConfirmed});
      setReferenceKey(currentReferenceKey);
      if(autoLevel.map)onChange({map:invalidateHeightMap(autoLevel.map,"Nouveau palpage Z0 : ancienne carte invalidée"),compensatedPrograms:[]});
      onMessage("Palpage Z0 contrôlé réussi. La cartographie peut être lancée sans contact manuel.");
    }catch(caught){setReferenceKey(null);setError(caught instanceof Error?caught.message:String(caught))}
  };
  const buildMap=(measurements:HeightMapMeasurement[],reason:string|null):HeightMap=>{
    if(!plan)throw new Error("Plan de palpage invalide");const measured=new Map(measurements.map(item=>[key(item.x,item.y),item.surfaceWorkZ]));
    const points=plan.points.map(point=>{const z=measured.get(key(point.x,point.y));return{x:point.x,y:point.y,z:z??null,valid:z!==undefined&&point.blockedBy===null}}),
      first=points.find(point=>point.valid&&point.z!==null)?.z;
    return {id:crypto.randomUUID(),source:"real-probe",x:plan.x,y:plan.y,points,referenceFingerprint,toolId:program?.toolId??"unknown",createdAt:new Date().toISOString(),invalidatedReason:reason,mode:settings.mode,plateThickness:settings.plateThickness,referenceZ:first??0,spacing};
  };
  const startMap=async()=>{
    setError("");setCompensation(null);setLive([]);
    if(!session){setError("Session GRBL absente");return}
    if(!plan){setError("Plan de cartographie absent ou invalide");return}
    if(areaMode==="automatic"&&!program){setError("Un programme G-Code est requis uniquement pour calculer la zone automatique");return}
    if(!areaWithinStock){setError("La zone de cartographie dépasse la plaque brute déclarée");return}
    if(plan.blockedCount){setError("La grille contient des points dans une zone interdite ; ajuster la zone ou les fixations");return}
    if(!snapshot.realMotionArmed){setError("Armer les mouvements réels avant la cartographie");return}
    const measured:HeightMapMeasurement[]=[];setProgress({completed:0,total:plan.measurableCount,running:true});
    try{
      const result=await session.mapSurface(plan.points.map(point=>({x:point.x,y:point.y})),{...settings,spindleStoppedConfirmed:spindleStopped,directCopperExperimentalConfirmed:directConfirmed},referenceReady,(completed,total,measurement)=>{measured.push(measurement);setLive([...measured]);setProgress({completed,total,running:true})});
      const next=buildMap(result,null);onChange({map:next,compensatedPrograms:[]});setProgress({completed:result.length,total:result.length,running:false});onMessage(`Carte réelle enregistrée : ${result.length} points. Retirer les pinces crocodiles.`)
    }catch(caught){const message=caught instanceof Error?caught.message:String(caught);setReferenceKey(null);setError(message);setProgress(value=>({...value,running:false}));if(measured.length){const partial=buildMap(measured,`Cartographie incomplète : ${message}`);onChange({map:partial,compensatedPrograms:[]})}}
  };
  const remeasure=async()=>{
    if(!map||!selectedPoint||!session)return;const point=map.points.find(item=>key(item.x,item.y)===selectedPoint);if(!point)return;
    try{setError("");const [measurement]=await session.mapSurface([{x:point.x,y:point.y}],{...settings,spindleStoppedConfirmed:spindleStopped,directCopperExperimentalConfirmed:directConfirmed},referenceReady);const points=map.points.map(item=>key(item.x,item.y)===selectedPoint?{...item,z:measurement.surfaceWorkZ,valid:true}:item),allValid=points.every(item=>item.valid&&item.z!==null);onChange({map:{...map,points,referenceZ:map.referenceZ??measurement.surfaceWorkZ,invalidatedReason:allValid?null:map.invalidatedReason},compensatedPrograms:[]});onMessage("Point remesuré et carte mise à jour.") }catch(caught){setReferenceKey(null);setError(caught instanceof Error?caught.message:String(caught))}
  };
  const compensate=()=>{
    try{setError("");if(!map||!program)throw new Error("Carte ou programme absent");if(map.referenceFingerprint!==referenceFingerprint)throw new Error("Carte issue d’un autre état du projet");if(map.toolId!==(program.toolId??"unknown"))throw new Error("La référence outil ne correspond pas au programme sélectionné");const result=compensateGcodeWithHeightMap(program.text,map,{maxSegmentLength:segmentLength,toolDiameter:program.toolDiameter??1,toolAngle:program.toolAngle??0,toolTipDiameter:program.toolTipDiameter??0,stock:manufacturing});setCompensation(result);const record={name:program.name,toolId:program.toolId??"unknown",originalGcode:program.text,compensatedGcode:result.compensated,mapId:map.id,createdAt:new Date().toISOString(),segmentLength,analysisErrors:result.compensatedAnalysis.errors.map(item=>item.message)},others=autoLevel.compensatedPrograms.filter(item=>item.name!==program.name);onChange({map,compensatedPrograms:[...others,record]});onMessage("G-Code compensé relu sans erreur par l’analyseur indépendant P3.") }catch(caught){setError(caught instanceof Error?caught.message:String(caught))}
  };
  return <section className="auto-level-panel" aria-label="Auto-Level P5">
    <header><div><span>AUTO-LEVEL · P5</span><h2>Cartographie réelle du cuivre</h2><p>Palpage direct prioritaire · aucune broche · aucun programme d’usinage exécuté</p></div>{progress.running&&<strong>{progress.completed}/{progress.total}</strong>}</header>
    <div className="auto-level-grid">
      <div className="auto-level-controls">
        <h3>Zone et grille</h3>
        <label>Zone<select aria-label="Zone de cartographie" value={areaMode} onChange={event=>setAreaMode(event.target.value as typeof areaMode)}><option value="automatic">Automatique · programme PCB</option><option value="manual">Rectangle manuel</option></select></label>
        <button onClick={()=>{setAreaMode("manual");setManualArea({minX:0,maxX:20,minY:0,maxY:20});setSpacing(5)}}>Test 20 × 20 mm · 25 points</button>
        {areaMode==="automatic"&&!program&&<p className="warning">Chargez un programme pour la zone automatique, ou utilisez le rectangle manuel.</p>}
        {areaMode==="manual"&&<div className="area-fields">{(["minX","maxX","minY","maxY"] as const).map(field=><label key={field}>{field}<input aria-label={`Zone ${field}`} type="number" step="0.1" value={manualArea[field]} onChange={event=>setManualArea(value=>({...value,[field]:event.target.valueAsNumber}))}/></label>)}</div>}
        <label>Espacement<select aria-label="Espacement de cartographie" value={spacing} onChange={event=>setSpacing(Number(event.target.value))}>{[2.5,5,10].map(value=><option key={value} value={value}>{value} mm</option>)}</select></label>
        <p>{plan?`${plan.points.length} points · durée estimée ${Math.ceil(plan.estimatedSeconds)} s · ${plan.blockedCount} bloqué(s)`:"Plan invalide"}</p>
        {!areaWithinStock&&<p className="warning">Zone hors de la plaque brute déclarée</p>}
        <h3>Palpage</h3>
        <label>Mode<select aria-label="Mode Auto-Level" value={settings.mode} onChange={event=>setSettings(value=>({...value,mode:event.target.value as ProbeSettings["mode"],plateThickness:event.target.value==="direct-copper"?0:.8}))}><option value="direct-copper">Cuivre direct · validé</option><option value="plate">Plaque acier</option></select></label>
        <label>Épaisseur<input aria-label="Épaisseur Auto-Level" type="number" step=".01" disabled={settings.mode==="direct-copper"} value={settings.plateThickness} onChange={event=>setSettings(value=>({...value,plateThickness:event.target.valueAsNumber}))}/></label>
        <label>Vitesse<input aria-label="Vitesse Auto-Level" type="number" value={settings.searchFeed} onChange={event=>setSettings(value=>({...value,searchFeed:event.target.valueAsNumber}))}/></label>
        <label>Dégagement<input aria-label="Dégagement Auto-Level" type="number" value={settings.retractHeight} onChange={event=>setSettings(value=>({...value,retractHeight:event.target.valueAsNumber}))}/></label>
        <label>Recherche max<input aria-label="Recherche maximale Auto-Level" type="number" value={settings.maxTravel} onChange={event=>setSettings(value=>({...value,maxTravel:event.target.valueAsNumber}))}/></label>
        <label><input type="checkbox" checked={spindleStopped} onChange={event=>setSpindleStopped(event.target.checked)}/> Broche arrêtée et zone libre</label>
        <h3>Référence électrique et Z0</h3>
        <p>Placez la pointe au-dessus du cuivre, à moins de la distance de recherche. Le logiciel vérifie l’entrée, descend au contact, remonte puis définit Z0.</p>
        {referenceBlocker&&<p className="warning">Prérequis manquant · {referenceBlocker}</p>}
        <button disabled={progress.running} onClick={()=>void prepareReference()}>Palper et définir Z0</button>
        <p className={referenceReady?"safe":"warning"}>{referenceReady?"Z0 contrôlé · cartographie autorisée":"Palpage Z0 contrôlé requis avant la cartographie"}</p>
        <div className="map-actions"><button disabled={!session||!snapshot.connected||!snapshot.realMotionArmed||!plan||!areaWithinStock||(areaMode==="automatic"&&!program)||!referenceReady||!spindleStopped||progress.running} onClick={()=>void startMap()}>Lancer la cartographie</button><button disabled={!progress.running} onClick={()=>void session?.cancelHeightMapping()}>Interrompre</button><button disabled={!selectedPoint||!referenceReady||progress.running} onClick={()=>void remeasure()}>Remesurer le point sélectionné</button></div>
        <progress max={Math.max(1,progress.total)} value={progress.completed}/>
      </div>
      <div className="auto-level-visuals">
        <h3>Prévisualisation et mesures</h3>
        {map?<Map2D map={map} selected={selectedPoint} onSelect={point=>setSelectedPoint(key(point.x,point.y))}/>:plan?<Map2D map={buildMap(live,null)} selected={selectedPoint} onSelect={point=>setSelectedPoint(key(point.x,point.y))}/>:<div className="height-map-empty">Aucune grille</div>}
        {map&&<><label>Amplification Z 3D<input aria-label="Amplification Z" type="range" min="1" max="100" value={amplification} onChange={event=>setAmplification(event.target.valueAsNumber)}/><span>×{amplification}</span></label><Map3D map={map} amplification={amplification}/></>}
        {stats&&<div className="height-stats"><span>Valides {stats.count} · invalides {stats.invalid}</span><span>Min relatif {stats.min?.toFixed(5)??"—"} mm</span><span>Max relatif {stats.max?.toFixed(5)??"—"} mm</span><span>Planéité {stats.spread?.toFixed(5)??"—"} mm</span>{map?.invalidatedReason&&<strong>INVALIDÉE · {map.invalidatedReason}</strong>}<button disabled={!!map?.invalidatedReason} onClick={()=>map&&onChange({map:invalidateHeightMap(map,"Plaque ou références déclarées modifiées"),compensatedPrograms:[]})}>Invalider la carte</button></div>}
      </div>
      <div className="compensation-panel">
        <h3>Compensation du G-Code</h3><p>Original conservé · interpolation bilinéaire · extrapolation interdite</p>
        <label>Segmentation maximale<input aria-label="Segmentation Auto-Level" type="number" min=".05" max="5" step=".05" value={segmentLength} onChange={event=>setSegmentLength(event.target.valueAsNumber)}/></label>
        <button disabled={!map||!!map.invalidatedReason||!program} onClick={compensate}>Générer et analyser le G-Code compensé</button>
        {compensation&&<div className="compensation-results"><span>{compensation.generatedSegments} segments</span><span>Correction {compensation.minCorrection.toFixed(5)} à {compensation.maxCorrection.toFixed(5)} mm</span><span>Analyse P3 : {compensation.compensatedAnalysis.errors.length} erreur</span><span>Diamètre V effectif théorique {compensation.effectiveVBitDiameter?.toFixed(4)??"n/a"} mm</span><button onClick={()=>download(`${program?.name??"programme"}-ORIGINAL.nc`,compensation.original)}>Exporter original</button><button onClick={()=>download(`${program?.name??"programme"}-COMPENSE-P5.nc`,compensation.compensated)}>Exporter compensé</button></div>}
      </div>
    </div>
    {error&&<p className="auto-level-error" role="alert">{error}</p>}
    <p className="emergency-warning">Toute erreur, alarme, perte USB ou échec de contact interrompt la carte. Retirer les pinces crocodiles avant tout futur usinage.</p>
  </section>;
}
