import { useEffect, useRef, useState } from 'react'
import manifest from './data/fixture-manifest.json'
import { DEFAULT_TOOL, type Board, type CamRequest, type CamResponse, type CamResult, type SourceFile, type VBit } from './cam/contracts'
import { BoardView, playbackPoint } from './ui/BoardView'
import './styles.css'

type Inputs={gerber:SourceFile;drills:SourceFile[]}
export default function App(){
  const [selected,setSelected]=useState('through-hole'),[inputs,setInputs]=useState<Inputs|null>(null)
  const [tool,setTool]=useState<VBit>(DEFAULT_TOOL),[board,setBoard]=useState<Board|null>(null)
  const [result,setResult]=useState<CamResult|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('')
  const [showPaths,setShowPaths]=useState(true),[showRapids,setShowRapids]=useState(false)
  const [progress,setProgress]=useState(0),[playing,setPlaying]=useState(false)
  const worker=useRef<Worker|null>(null),epoch=useRef(0),loadEpoch=useRef(0),timeout=useRef<ReturnType<typeof setTimeout>|null>(null)
  const latestTool=useRef(tool);latestTool.current=tool
  function stopWork(){worker.current?.terminate();worker.current=null;if(timeout.current)clearTimeout(timeout.current);epoch.current++;setBusy(false)}
  function invalidate(){stopWork();setResult(null);setPlaying(false);setProgress(0);setError('')}
  function run(source:Inputs,settings:VBit){
    invalidate();setBusy(true)
    const id=epoch.current,w=new Worker(new URL('./workers/cam.worker.ts',import.meta.url),{type:'module'})
    worker.current=w
    const fail=(message:string)=>{if(id!==epoch.current)return;stopWork();setError(message)}
    w.onmessage=(event:MessageEvent<CamResponse>)=>{
      if(event.data.id!==epoch.current)return
      const reply=event.data;stopWork()
      if('error' in reply){setError(reply.error);return}
      setBoard(reply.result.board);setResult(reply.result)
    }
    w.onerror=()=>fail('Le worker CAM a échoué. Aucun résultat ne peut être exporté.')
    timeout.current=setTimeout(()=>fail('Calcul interrompu après 30 s : fichier hors budget du prototype.'),30000)
    w.postMessage({id,...source,tool:settings} satisfies CamRequest)
  }
  async function loadSample(id:string){
    const ticket=++loadEpoch.current
    setSelected(id);invalidate();setBoard(null);setInputs(null);setBusy(true)
    try{
      const fixture=manifest.find(f=>f.id===id)!
      const read=async(name:string)=>{const r=await fetch(`${import.meta.env.BASE_URL}fixtures/${name}`);if(!r.ok)throw new Error(`Fichier local indisponible : ${name}`);return {name,text:await r.text()}}
      const files=await Promise.all([read(`${id}.gbr`),...fixture.drills.map(read)])
      if(ticket!==loadEpoch.current)return
      const source={gerber:files[0],drills:files.slice(1)};setInputs(source);run(source,latestTool.current)
    }catch(e){if(ticket===loadEpoch.current){setBusy(false);setError(String(e))}}
  }
  async function upload(files:FileList|null){
    if(!files?.length)return
    const ticket=++loadEpoch.current;invalidate();setBoard(null);setBusy(true)
    try{
      if(files.length>8||[...files].some(f=>f.size>1_000_000))throw new Error('Maximum 8 fichiers de 1 Mo chacun.')
      const sources=await Promise.all([...files].map(async f=>({name:f.name,text:await f.text()})))
      if(ticket!==loadEpoch.current)return
      const gerbers=sources.filter(f=>!(/\.(drl|xln|exc)$/i.test(f.name)||/^\s*M48/m.test(f.text)))
      const drills=sources.filter(f=>!gerbers.includes(f))
      if(gerbers.length!==1)throw new Error('Sélectionnez un seul Gerber cuivre, accompagné éventuellement de ses fichiers Excellon.')
      const source={gerber:gerbers[0],drills};setInputs(source);setSelected('');run(source,latestTool.current)
    }catch(e){if(ticket===loadEpoch.current){setBusy(false);setInputs(null);setError(e instanceof Error?e.message:String(e))}}
  }
  useEffect(()=>{void loadSample('through-hole');return()=>{loadEpoch.current++;worker.current?.terminate();if(timeout.current)clearTimeout(timeout.current)}},[])
  useEffect(()=>{
    if(!playing||!result)return
    let frame=0,last=performance.now()
    const tick=(now:number)=>{const delta=Math.min(now-last,100)/12000;last=now;setProgress(p=>Math.min(1,p+delta));frame=requestAnimationFrame(tick)}
    frame=requestAnimationFrame(tick);return()=>cancelAnimationFrame(frame)
  },[playing,result])
  useEffect(()=>{if(progress>=1)setPlaying(false)},[progress])
  function changeTool(key:keyof VBit,value:number){loadEpoch.current++;invalidate();setTool(t=>({...t,[key]:value}))}
  function cancel(){loadEpoch.current++;invalidate();setError('Calcul annulé. Aucun parcours exportable.')}
  function download(){
    if(!result?.exportAllowed)return
    const url=URL.createObjectURL(new Blob([result.gcode],{type:'text/plain;charset=utf-8'})),a=document.createElement('a')
    a.href=url;a.download=`${result.board.name.replace(/\.[^.]*$/,'')}-SIMULATION-NON-VALIDE.nc`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
  const diameter=tool.tipDiameter+2*tool.depth*Math.tan(tool.angle*Math.PI/360)
  const point=result?playbackPoint(result,progress):undefined
  const status=busy?'Calcul en cours':error?'Calcul bloqué':result?.exportAllowed?'Calcul vérifié':result?'Export bloqué':'À recalculer'
  return <main>
    <header className="topbar"><div className="brand"><span className="brand-mark">ALE</span><div><h1>PCB Studio</h1><span>Laboratoire CAM</span></div></div><div className="top-right"><span className="phase-tag">ALP-0B</span><span className="simulation-tag">Simulation uniquement</span></div></header>
    <div className="safety-banner"><strong>Aucun accès CNC</strong><span>Qualification logicielle · G-Code non validé pour une utilisation matérielle</span></div>
    <div className="workspace">
      <aside className="panel sources"><div className="panel-title"><span>01</span><h2>Circuit de test</h2></div>
        <p className="hint">Un Gerber cuivre et, en option, ses perçages Excellon.</p>
        <label className="upload-button">Charger mes fichiers<input aria-label="Charger Gerber et Excellon" type="file" multiple accept=".gbr,.ger,.gerber,.gtl,.gbl,.drl,.xln,.exc" onChange={e=>{void upload(e.target.files);e.target.value=''}}/></label>
        <div className="divider-label">Corpus de qualification</div>
        <div className="sample-list">{manifest.map((f,i)=><button key={f.id} className={`sample ${selected===f.id?'selected':''}`} onClick={()=>void loadSample(f.id)} aria-pressed={selected===f.id}><span className="sample-index">{String(i+1).padStart(2,'0')}</span><span><strong>{f.name}</strong><small>{f.description}</small></span></button>)}</div>
        <div className="source-files"><h3>Sources chargées</h3>{inputs?<><div className="file-row"><span className="file-kind">Cu</span><span>{inputs.gerber.name}</span></div>{inputs.drills.map(f=><div className="file-row" key={f.name}><span className="file-kind drill">Dr</span><span>{f.name}</span></div>)}</>:<p className="hint">Aucun fichier</p>}</div>
        <p className="source-note">Tous les fichiers restent sur ce poste. Les circuits fournis sont synthétiques.</p>
      </aside>
      <section className="viewport-panel"><div className="viewport-toolbar"><div><span className="eyebrow">VUE DE DESSUS</span><h2>{inputs?.gerber.name??'Circuit PCB'}</h2></div><span className={`state-tag ${error||result&&!result.exportAllowed?'warning':''}`} role="status" aria-label="État du calcul">{status}</span></div>
        <BoardView board={board} result={result} progress={progress} showPaths={showPaths} showRapids={showRapids}/>
        <div className="view-controls"><div className="legend"><span><i className="copper"/>Cuivre conservé</span><span><i className="path"/>Isolation</span></div><label><input type="checkbox" checked={showPaths} onChange={e=>setShowPaths(e.target.checked)}/>Parcours</label><label><input type="checkbox" checked={showRapids} onChange={e=>setShowRapids(e.target.checked)}/>Rapides</label></div>
        <div className="simulation"><div className="simulation-heading"><h3>Lecture du parcours</h3><span>G-Code final · animation géométrique</span></div><div className="playback"><button className="play-button" disabled={!result||busy} onClick={()=>{if(progress>=1)setProgress(0);setPlaying(!playing)}}>{playing?'Pause':'Simuler'}</button><button className="reset-button" disabled={!result} onClick={()=>{setPlaying(false);setProgress(0)}} aria-label="Revenir au début">↺</button><input aria-label="Progression de la simulation" type="range" min="0" max="1000" value={progress*1000} disabled={!result} onChange={e=>{setPlaying(false);setProgress(Number(e.target.value)/1000)}}/><output>{Math.round(progress*100)} %</output></div><div className="coordinates"><span>X <b>{point?.x.toFixed(3)??'—'}</b></span><span>Y <b>{point?.y.toFixed(3)??'—'}</b></span><span>Z <b>{point?.z.toFixed(4)??'—'}</b></span><small>mm · durée normalisée, sans modèle machine</small></div></div>
      </section>
      <aside className="panel parameters"><div className="panel-title"><span>02</span><h2>Pointe en V</h2></div><div className="tool-illustration"><svg viewBox="0 0 200 105" aria-hidden="true"><path d="M 55 5 V 30 L 95 90 H 105 L 145 30 V 5" fill="#24343d" stroke="#a8b8c5" strokeWidth="1.5"/><path d="M 68 75 H 132" stroke="#d39b60" strokeDasharray="4 4"/><path d="M 85 55 Q 100 65 115 55" fill="none" stroke="#68e3d0"/><text x="100" y="47" textAnchor="middle" fill="#68e3d0">α</text><path d="M 95 98 H 105" stroke="#d39b60"/></svg><span>Angle total de la pointe</span></div>
        {([{key:'angle',label:'Angle total',unit:'°',min:5,max:120,step:1},{key:'tipDiameter',label:'Diamètre de l’extrémité',unit:'mm',min:0.01,max:1,step:0.01},{key:'depth',label:'Profondeur nominale',unit:'mm',min:0.01,max:0.3,step:0.01},{key:'passes',label:'Passes latérales',unit:'',min:1,max:4,step:1}] as const).map(f=><label className="field" key={f.key}><span>{f.label}</span><div className="input-wrap"><input aria-label={f.label} type="number" min={f.min} max={f.max} step={f.step} value={Number.isNaN(tool[f.key])?'':tool[f.key]} onChange={e=>changeTool(f.key,e.target.valueAsNumber)}/><span>{f.unit}</span></div></label>)}
        <div className="effective"><span>Diamètre effectif</span><strong>{Number.isFinite(diameter)?diameter.toFixed(4):'—'} <small>mm</small></strong><code>D = d + 2h × tan(α / 2)</code></div>
        <p className="hint">Valeurs d’essai numériques. Ni avances ni profondeurs ne constituent une recette d’usinage.</p>
        <button className="primary" disabled={!inputs||busy} onClick={()=>inputs&&run(inputs,tool)}>Calculer l’isolation</button>{busy&&<button className="secondary" onClick={cancel}>Annuler le calcul</button>}
        <button className="secondary export" disabled={!result?.exportAllowed||busy} onClick={download}>Exporter le G-Code de test</button><p className="export-note">Le fichier porte la mention<br/><strong>NON VALIDÉ POUR LE MATÉRIEL</strong>.</p>
      </aside>
    </div>
    <section className="results-panel"><div className="results-heading"><h2>Contrôles de qualification</h2><span>TraceMill · Clipper2 · analyseur indépendant</span></div>
      {error&&<div className="error" role="alert">{error}</div>}
      <div className="metrics"><div><span>Dimensions cuivre</span><strong>{board?`${(board.bounds.maxX-board.bounds.minX).toFixed(3)} × ${(board.bounds.maxY-board.bounds.minY).toFixed(3)}`:'—'}<small> mm</small></strong></div><div><span>Pastilles / trous</span><strong>{board?`${board.pads} / ${board.drills.length}`:'—'}</strong></div><div><span>Segments analysés</span><strong>{result?.analysis.segments.length??'—'}</strong></div><div><span>Collisions cuivre</span><strong data-testid="collisions" className={result?.clearance.collisions===0?'good':''}>{result?result.clearance.collisions:'—'}</strong></div><div><span>Calcul CAM + contrôle</span><strong>{result?Math.round(result.elapsedMs):'—'}<small> ms</small></strong></div></div>
      {result&&<><p className="check-summary">{result.exportAllowed?'Contrôles logiciels réussis sur ce parcours.':'Export bloqué : des régions ne peuvent pas être isolées avec ces paramètres.'} {result.clearance.checked} déplacements de coupe contrôlés avec le rayon outil complet. Cela ne valide pas l’usinage réel.</p>{result.warnings.map((w,i)=><p className="warning-text" key={i}>{w}</p>)}<details><summary>Inspecter le G-Code généré · {result.analysis.lines} lignes</summary><pre>{result.gcode}</pre></details></>}
      <div className="footer-notes"><span>Cuivre placé à +5 mm du bord du brut numérique · face supérieure uniquement</span><a href={`${import.meta.env.BASE_URL}licenses/THIRD_PARTY_NOTICES.txt`} target="_blank" rel="noreferrer">Licences des composants</a></div>
    </section>
  </main>
}
