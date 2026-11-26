import { useEffect, useMemo, useRef, useState } from "react";
import type { GrblSession, GrblSnapshot, HeightMapMeasurement } from "../grbl/session";
import { analyzeGcodeProgram } from "../gcode/analyzer";
import type { Segment } from "../cam/contracts";
import { compensateGcodeWithHeightMap, type CompensationResult } from "../probe/compensation";
import { heightMapStats, invalidateHeightMap, type HeightMap } from "../probe/height-map";
import { planProbeGrid, type ProbeArea, type ProbeSettings } from "../probe/planning";
import type { AutoLevelProjectState, ManufacturingSetup } from "../project/model";
import { usefulWorkArea, workOrigin } from "../project/transforms";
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

export function AutoLevelPanel({ session, snapshot, program, manufacturing, autoLevel, referenceFingerprint, onChange, onProbeMarginChange, onResetPlacement, onMessage }: Props) {
  const margin=manufacturing.probeMargin;
  const [spacing,setSpacing]=useState(10), [segmentLength,setSegmentLength]=useState(.25),
    [settings,setSettings]=useState<ProbeSettings>({mode:"direct-copper",plateThickness:0,searchFeed:50,maxTravel:5,retractHeight:2,doubleProbe:false,secondFeed:10}),
    [referenceKey,setReferenceKey]=useState<string|null>(null),
    [progress,setProgress]=useState({completed:0,total:0,running:false}),
    [live,setLive]=useState<HeightMapMeasurement[]>([]), [selectedPoint,setSelectedPoint]=useState<string|null>(null),
    [amplification,setAmplification]=useState(10), [compensation,setCompensation]=useState<CompensationResult|null>(null),
    [error,setError]=useState(""), [pendingLaunch,setPendingLaunch]=useState(false);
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
  const area=useMemo<ProbeArea|null>(()=>{
    if(!manufacturing.stockConfigured||manufacturing.stockWidth<=0||manufacturing.stockHeight<=0||margin<0)return null;
    const {minX,maxX,minY,maxY}=usefulWorkArea(manufacturing);
    return maxX>minX&&maxY>minY?{minX,maxX,minY,maxY}:null;
  },[manufacturing.stockConfigured,manufacturing.stockHeight,manufacturing.stockOriginX,manufacturing.stockOriginY,manufacturing.stockWidth,margin]);
  const plan=useMemo(()=>{try{const origin=workOrigin(manufacturing),zones=manufacturing.forbiddenZones.map(zone=>({...zone,x:zone.x-origin.x,y:zone.y-origin.y}));return area?planProbeGrid(area,spacing,zones,settings):null}catch{return null}},[area,spacing,manufacturing,settings]);
  const cutSegments=useMemo(()=>program?analyzeGcodeProgram(program.text,{policy:"external"}).segments.filter(segment=>!segment.rapid&&Math.min(segment.from.z,segment.to.z)<0):[],[program]);
  const programBounds=useMemo(()=>{
    const points=cutSegments.flatMap(segment=>[segment.from,segment.to]);
    return points.length?{
      min:{x:Math.min(...points.map(point=>point.x)),y:Math.min(...points.map(point=>point.y)),z:Math.min(...points.map(point=>point.z))},
      max:{x:Math.max(...points.map(point=>point.x)),y:Math.max(...points.map(point=>point.y)),z:Math.max(...points.map(point=>point.z))},
    }:null;
  },[cutSegments]);
  const programFitsArea=!!area&&!!programBounds&&programBounds.min.x>=area.minX-1e-6&&programBounds.max.x<=area.maxX+1e-6&&programBounds.min.y>=area.minY-1e-6&&programBounds.max.y<=area.maxY+1e-6;
  const map=autoLevel.map, stats=map?heightMapStats(map):null;
  const updateMargin=(value:number)=>{
    if(autoLevel.map&&!autoLevel.map.invalidatedReason)onChange({map:invalidateHeightMap(autoLevel.map,"Marge de cartographie modifiée"),compensatedPrograms:[]});
    onProbeMarginChange?.(value);
  };
  const currentReferenceKey=JSON.stringify(settings);
  const referenceReady=referenceKey===currentReferenceKey&&snapshot.connected&&snapshot.realMotionArmed&&snapshot.positionConfirmed;
  const referenceBlocker=!session?"CNC non connectée":!snapshot.connected?"CNC non connectée":!snapshot.realMotionArmed?"Mouvements CNC non disponibles":null;
  useEffect(()=>{if(!snapshot.connected||!snapshot.realMotionArmed||["Alarm","Error","Interrupted","Disconnected"].includes(snapshot.state))setReferenceKey(null)},[snapshot.connected,snapshot.realMotionArmed,snapshot.state]);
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
    const points=plan.points.map(point=>{const z=measured.get(key(point.x,point.y));return{x:point.x,y:point.y,z:z??null,valid:z!==undefined&&point.blockedBy===null}}),
      first=points.find(point=>point.valid&&point.z!==null)?.z;
    return {id:crypto.randomUUID(),source:"real-probe",x:plan.x,y:plan.y,points,referenceFingerprint,toolId:program?.toolId??"unknown",createdAt:new Date().toISOString(),invalidatedReason:reason,mode:settings.mode,plateThickness:settings.plateThickness,referenceZ:first??0,spacing};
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
    if(!programFitsArea){setError("La gravure sort du cadre utile : réduisez uniquement la marge de cartographie ou corrigez le positionnement du circuit");return}
    if(plan.blockedCount){setError("La grille contient des points dans une zone interdite ; ajuster la zone ou les fixations");return}
    if(!snapshot.realMotionArmed){setError("Armer les mouvements réels avant la cartographie");return}
    const measured:HeightMapMeasurement[]=[];setProgress({completed:0,total:plan.measurableCount,running:true});
    try{
      const result=await session.mapSurface(plan.points.map(point=>({x:point.x,y:point.y})),{...settings,spindleStoppedConfirmed:true,directCopperExperimentalConfirmed:true},referenceVerified,(completed,total,measurement)=>{measured.push(measurement);setLive([...measured]);setProgress({completed,total,running:true})});
      const next=buildMap(result,null);
      const others=autoLevel.compensatedPrograms.filter(item=>item.name!==program?.name);
      setProgress({completed:result.length,total:result.length,running:false});
      try{
        const generated=createCompensation(next);
        setCompensation(generated?.result??null);
        onChange({map:next,compensatedPrograms:generated?[...others,generated.record]:others});
        onMessage(`Auto-Level terminé : ${result.length} points mesurés et G-Code compensé prêt. Retirer les pinces crocodiles.`)
      }catch(caught){
        const message=caught instanceof Error?caught.message:String(caught);
        onChange({map:next,compensatedPrograms:others});
        setError(`Carte de hauteur valide (${result.length} points), mais compensation impossible : ${message}`);
        onMessage("Cartographie terminée et conservée ; corriger la trajectoire avant de recalculer la compensation.");
      }
    }catch(caught){const message=caught instanceof Error?caught.message:String(caught);setReferenceKey(null);setError(message);setProgress(value=>({...value,running:false}));if(measured.length){const partial=buildMap(measured,`Cartographie incomplète : ${message}`);onChange({map:partial,compensatedPrograms:[]})}}
  };
  const runAutoLevel=async()=>{
    setError("");
    if(referenceBlocker){setError(referenceBlocker);return}
    if(!plan){setError(manufacturing.stockConfigured?"La marge et les dimensions ne produisent aucune zone de mesure":"Renseigner les dimensions réelles de la plaque");return}
    if(!program){setPendingLaunch(true);return}
    if(!programFitsArea){setError("La gravure sort du cadre utile. Réduisez uniquement la marge de cartographie ou corrigez le positionnement du circuit ; aucun recalcul manuel n’est nécessaire.");return}
    if(referenceReady){await startMap(true);return}
    if(await prepareReference())await startMap(true);
  };
  useEffect(()=>{
    if(!pendingLaunch||!program)return;
    setPendingLaunch(false);
    void runAutoLevel();
  },[pendingLaunch,program]);
  const remeasure=async()=>{
    if(!map||!selectedPoint||!session)return;const point=map.points.find(item=>key(item.x,item.y)===selectedPoint);if(!point)return;
    try{setError("");const [measurement]=await session.mapSurface([{x:point.x,y:point.y}],{...settings,spindleStoppedConfirmed:true,directCopperExperimentalConfirmed:true},referenceReady);const points=map.points.map(item=>key(item.x,item.y)===selectedPoint?{...item,z:measurement.surfaceWorkZ,valid:true}:item),allValid=points.every(item=>item.valid&&item.z!==null),next={...map,points,referenceZ:map.referenceZ??measurement.surfaceWorkZ,invalidatedReason:allValid?null:map.invalidatedReason},generated=createCompensation(next),others=autoLevel.compensatedPrograms.filter(item=>item.name!==program?.name);setCompensation(generated?.result??null);onChange({map:next,compensatedPrograms:generated?[...others,generated.record]:others});onMessage("Point remesuré et compensation mise à jour.") }catch(caught){setReferenceKey(null);setError(caught instanceof Error?caught.message:String(caught))}
  };
  const compensate=()=>{
    try{setError("");if(!map||!program)throw new Error("Carte ou programme absent");if(map.referenceFingerprint!==referenceFingerprint)throw new Error("Carte issue d’un autre état du projet");if(map.toolId!==(program.toolId??"unknown"))throw new Error("La référence outil ne correspond pas au programme sélectionné");const result=compensateGcodeWithHeightMap(program.text,map,{maxSegmentLength:segmentLength,toolDiameter:program.toolDiameter??1,toolAngle:program.toolAngle??0,toolTipDiameter:program.toolTipDiameter??0,stock:manufacturing});setCompensation(result);const record={name:program.name,toolId:program.toolId??"unknown",originalGcode:program.text,compensatedGcode:result.compensated,mapId:map.id,createdAt:new Date().toISOString(),segmentLength,analysisErrors:result.compensatedAnalysis.errors.map(item=>item.message)},others=autoLevel.compensatedPrograms.filter(item=>item.name!==program.name);onChange({map,compensatedPrograms:[...others,record]});onMessage("G-Code compensé vérifié sans erreur.") }catch(caught){setError(caught instanceof Error?caught.message:String(caught))}
  };
  return <section className="auto-level-panel" aria-label="Auto-Level">
    <header><div><span>AUTO-LEVEL</span><h2>Mesurer la surface du cuivre</h2><p>La grille reste à l’intérieur de la plaque selon la marge choisie.</p></div>{progress.running&&<strong>{progress.completed}/{progress.total}</strong>}</header>
    {(!program||pendingLaunch)&&<p className="safe" role="status">Préparation automatique des trajectoires… l’Auto-Level démarrera dès qu’elles seront prêtes.</p>}
    <div className="auto-level-grid">
      <div className="auto-level-controls">
        <h3>Mesure</h3>
        <label>Marge intérieure<input aria-label="Marge intérieure de cartographie" type="number" min="0" max="50" step="0.5" value={margin} onChange={event=>Number.isFinite(event.target.valueAsNumber)&&updateMargin(event.target.valueAsNumber)}/><small>Le Gerber reste inchangé. Le zéro CNC est placé à cette distance des bords gauche et bas.</small></label>
        {(Math.abs(manufacturing.placementX)>1e-9||Math.abs(manufacturing.placementY)>1e-9)&&<div className="placement-warning"><strong>Le Gerber est actuellement décalé de X{manufacturing.placementX.toFixed(3)} / Y{manufacturing.placementY.toFixed(3)} mm.</strong><button onClick={onResetPlacement}>Remettre le Gerber à ses coordonnées d’origine</button></div>}
        <label>Écart entre les points<input aria-label="Espacement de cartographie" type="number" min="2" max="50" step="0.5" value={spacing} onChange={event=>setSpacing(event.target.valueAsNumber)}/><small>Plus l’écart est grand, plus la mesure est rapide.</small></label>
        <div className="spacing-presets" aria-label="Raccourcis d’espacement">{[5,10,15].map(value=><button key={value} className={spacing===value?"selected":""} onClick={()=>setSpacing(value)}>{value} mm</button>)}</div>
        <p className="grid-summary">{plan?`${plan.x.length} × ${plan.y.length} = ${plan.measurableCount} points · ${readableDuration(plan.estimatedSeconds)}`:manufacturing.stockConfigured?"Marge trop grande pour cette plaque":"Renseigner les dimensions de la plaque"}</p>
        {area&&<p className="work-area">Zone CNC mesurée : {area.minX.toFixed(1)} à {area.maxX.toFixed(1)} mm en X · {area.minY.toFixed(1)} à {area.maxY.toFixed(1)} mm en Y</p>}
        {programBounds&&area&&!programFitsArea&&<p className="warning">La gravure dépasse ce cadre utile. Réduisez la marge ou corrigez les dimensions de plaque.</p>}
        <label>Mode<select aria-label="Mode Auto-Level" value={settings.mode} onChange={event=>setSettings(value=>({...value,mode:event.target.value as ProbeSettings["mode"],plateThickness:event.target.value==="direct-copper"?0:.8}))}><option value="direct-copper">Cuivre direct · validé</option><option value="plate">Plaque acier</option></select></label>
        <details className="auto-level-advanced"><summary>Réglages avancés</summary>
          <label>Épaisseur<input aria-label="Épaisseur Auto-Level" type="number" step=".01" disabled={settings.mode==="direct-copper"} value={settings.plateThickness} onChange={event=>setSettings(value=>({...value,plateThickness:event.target.valueAsNumber}))}/></label>
          <label>Vitesse<input aria-label="Vitesse Auto-Level" type="number" value={settings.searchFeed} onChange={event=>setSettings(value=>({...value,searchFeed:event.target.valueAsNumber}))}/></label>
          <label>Dégagement<input aria-label="Dégagement Auto-Level" type="number" value={settings.retractHeight} onChange={event=>setSettings(value=>({...value,retractHeight:event.target.valueAsNumber}))}/></label>
          <label>Recherche max<input aria-label="Recherche maximale Auto-Level" type="number" value={settings.maxTravel} onChange={event=>setSettings(value=>({...value,maxTravel:event.target.valueAsNumber}))}/></label>
        </details>
        {referenceBlocker&&<p className="warning">{referenceBlocker}</p>}
        <button className="auto-level-primary" disabled={progress.running} onClick={()=>void runAutoLevel()}>Lancer l’Auto-Level</button>
        <div className="map-actions"><button disabled={!progress.running} onClick={()=>void session?.cancelHeightMapping()}>Arrêter</button><button disabled={!selectedPoint||!referenceReady||progress.running} onClick={()=>void remeasure()}>Remesurer le point</button></div>
        <progress max={Math.max(1,progress.total)} value={progress.completed}/>
      </div>
      <div className="auto-level-visuals">
        <h3>Prévisualisation et mesures</h3>
        {map?<Map2D map={map} segments={cutSegments} selected={selectedPoint} onSelect={point=>setSelectedPoint(key(point.x,point.y))}/>:plan?<Map2D map={buildMap(live,null)} segments={cutSegments} selected={selectedPoint} onSelect={point=>setSelectedPoint(key(point.x,point.y))}/>:<div className="height-map-empty">Aucune grille</div>}
        {map&&<><label>Amplification Z 3D<input aria-label="Amplification Z" type="range" min="1" max="100" value={amplification} onChange={event=>setAmplification(event.target.valueAsNumber)}/><span>×{amplification}</span></label><Map3D map={map} amplification={amplification}/></>}
        {stats&&<div className="height-stats"><span>Valides {stats.count} · invalides {stats.invalid}</span><span>Min relatif {stats.min?.toFixed(5)??"—"} mm</span><span>Max relatif {stats.max?.toFixed(5)??"—"} mm</span><span>Planéité {stats.spread?.toFixed(5)??"—"} mm</span>{map?.invalidatedReason&&<strong>INVALIDÉE · {map.invalidatedReason}</strong>}<button disabled={!!map?.invalidatedReason} onClick={()=>map&&onChange({map:invalidateHeightMap(map,"Plaque ou références déclarées modifiées"),compensatedPrograms:[]})}>Invalider la carte</button></div>}
      </div>
      <div className="compensation-panel">
        <h3>Programme compensé</h3><p>Créé automatiquement après la mesure. Le G-Code original reste conservé.</p>
        <label>Segmentation maximale<input aria-label="Segmentation Auto-Level" type="number" min=".05" max="5" step=".05" value={segmentLength} onChange={event=>setSegmentLength(event.target.valueAsNumber)}/></label>
        <button disabled={!map||!!map.invalidatedReason||!program} onClick={compensate}>Recalculer la compensation</button>
        {compensation&&<div className="compensation-results"><span>{compensation.generatedSegments} segments</span><span>Correction {compensation.minCorrection.toFixed(5)} à {compensation.maxCorrection.toFixed(5)} mm</span><span>Vérification : {compensation.compensatedAnalysis.errors.length} erreur</span><span>Diamètre V effectif théorique {compensation.effectiveVBitDiameter?.toFixed(4)??"n/a"} mm</span><button onClick={()=>download(`${program?.name??"programme"}-ORIGINAL.nc`,compensation.original)}>Exporter original</button><button onClick={()=>download(`${program?.name??"programme"}-COMPENSE.nc`,compensation.compensated)}>Exporter compensé</button></div>}
      </div>
    </div>
    {error&&<p className="auto-level-error" role="alert">{error}</p>}
    <p className="emergency-warning">Retirez les pinces crocodiles avant de lancer la broche.</p>
  </section>;
}
