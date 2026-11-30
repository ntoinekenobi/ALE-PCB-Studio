import { workOrigin } from "../project/transforms";
/** Independent GRBL 1.1-subset parser. No CAM, TraceMill or Clipper imports. */
import type { Analysis, Point3, Segment } from "../cam/contracts";
import type { ManufacturingSetup } from "../project/model";
import type { MachineProfile } from "../machine/profile";

export type DiagnosticSeverity = "error" | "warning";
export interface GcodeDiagnostic { severity: DiagnosticSeverity; line: number; code: string; message: string }
export interface GcodeLineState {
  line: number; source: string; position: Point3; units: "mm" | "inch";
  distanceMode: "absolute" | "relative"; motion: "G0" | "G1" | "G2" | "G3" | null;
  plane: "G17"; coordinateSystem: "G54" | "G55" | "G56" | "G57" | "G58" | "G59";
  feed: number; spindle: "off" | "cw" | "ccw"; spindleSpeed: number;
  segmentStart: number; segmentEnd: number;
}
export interface GcodeReport extends Analysis {
  diagnostics: GcodeDiagnostic[]; errors: GcodeDiagnostic[]; warnings: GcodeDiagnostic[];
  states: GcodeLineState[]; estimatedSeconds: number; dwellSeconds: number; ended: boolean;
  bounds: { min: Point3; max: Point3 }; assumptions: string[]; exportAllowed: boolean;
}
export interface GcodeAnalyzeOptions {
  policy?: "generated" | "external"; machine?: MachineProfile; stock?: ManufacturingSetup;
  /** Explicit depth chosen for a generated drilling/cutout operation, including spoilboard. */
  authorizedDepth?: number;
  toolDiameter?: number; safeZ?: number; arcTolerance?: number; initialPosition?: Point3;
}
type Motion = 0 | 1 | 2 | 3;
const EPS = 1e-7;
const pt = (x = 0, y = 0, z = 0): Point3 => ({ x, y, z });

function stripComments(source: string): { code: string; error?: string } {
  let result = "", depth = 0;
  for (const char of source) {
    if (char === ";" && depth === 0) break;
    if (char === "(") { depth++; continue; }
    if (char === ")") {
      if (!depth) return { code: result, error: "parenthèse fermante isolée" };
      depth--; continue;
    }
    if (!depth) result += char;
  }
  return depth ? { code: result, error: "commentaire parenthésé non fermé" } : { code: result };
}

function touchesRect(a: Point3, b: Point3, r: { x: number; y: number; width: number; height: number }) {
  const inside = (p: Point3) => p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;
  if (inside(a) || inside(b)) return true;
  const cross = (p: {x:number;y:number}, q: {x:number;y:number}, s: {x:number;y:number}) =>
    (q.x-p.x)*(s.y-p.y)-(q.y-p.y)*(s.x-p.x);
  const overlaps = (p: {x:number;y:number}, q: {x:number;y:number}, s: {x:number;y:number}, t: {x:number;y:number}) =>
    Math.max(Math.min(p.x,q.x),Math.min(s.x,t.x))<=Math.min(Math.max(p.x,q.x),Math.max(s.x,t.x))+EPS&&
    Math.max(Math.min(p.y,q.y),Math.min(s.y,t.y))<=Math.min(Math.max(p.y,q.y),Math.max(s.y,t.y))+EPS;
  const intersects = (p: {x:number;y:number},q: {x:number;y:number},s: {x:number;y:number},t: {x:number;y:number}) => {
    if(!overlaps(p,q,s,t))return false;
    const a1=cross(p,q,s),a2=cross(p,q,t),b1=cross(s,t,p),b2=cross(s,t,q);
    return a1*a2<=EPS&&b1*b2<=EPS;
  };
  const c = [{x:r.x,y:r.y},{x:r.x+r.width,y:r.y},{x:r.x+r.width,y:r.y+r.height},{x:r.x,y:r.y+r.height}];
  return c.some((p,i)=>intersects(a,b,p,c[(i+1)%4]));
}

function radiusCenter(start: Point3, end: Point3, radius: number, clockwise: boolean) {
  const dx=end.x-start.x,dy=end.y-start.y,chord=Math.hypot(dx,dy);
  if(chord<EPS||chord>2*Math.abs(radius)+EPS) throw new Error("rayon R impossible pour les extrémités de l’arc");
  const mx=(start.x+end.x)/2,my=(start.y+end.y)/2,h=Math.sqrt(Math.max(0,radius*radius-chord*chord/4)),nx=-dy/chord,ny=dx/chord;
  const candidates=[{x:mx+nx*h,y:my+ny*h},{x:mx-nx*h,y:my-ny*h}];
  const sweep=(center:{x:number;y:number})=>{const a0=Math.atan2(start.y-center.y,start.x-center.x),a1=Math.atan2(end.y-center.y,end.x-center.x);let v=clockwise?a0-a1:a1-a0;while(v<=0)v+=Math.PI*2;return v};
  return candidates.find(candidate => (sweep(candidate)<=Math.PI)===(radius>=0))!;
}

export function analyzeGcodeProgram(text: string, options: GcodeAnalyzeOptions = {}): GcodeReport {
  const strict=(options.policy??"external")==="generated", diagnostics:GcodeDiagnostic[]=[], assumptions=new Set<string>(), segments:Segment[]=[], states:GcodeLineState[]=[], lines=text.split(/\r?\n/);
  const initial=options.initialPosition,pos:Record<"X"|"Y"|"Z",number|null>=initial?{X:initial.x,Y:initial.y,Z:initial.z}:strict?{X:null,Y:null,Z:null}:{X:0,Y:0,Z:0};
  let units:"mm"|"inch"="mm",unitExplicit=false,distanceMode:"absolute"|"relative"="absolute",distanceExplicit=false,planeExplicit=false,feedModeExplicit=false;
  let coordinateSystem:GcodeLineState["coordinateSystem"]="G54",motion:Motion|null=null,feed=0,spindle:GcodeLineState["spindle"]="off",spindleSpeed=0,ended=false,minZ=Infinity,maxZ=-Infinity,cutLength=0,estimatedSeconds=0,dwellSeconds=0;
  const add=(severity:DiagnosticSeverity,line:number,code:string,message:string)=>diagnostics.push({severity,line,code,message});
  const error=(line:number,code:string,message:string)=>add("error",line,code,message), warning=(line:number,code:string,message:string)=>add("warning",line,code,message);
  const factor=()=>units==="inch"?25.4:1,current=()=>pt(pos.X??0,pos.Y??0,pos.Z??0);
  const append=(segment:Segment,mode:Motion)=>{segments.push(segment);const dx=segment.to.x-segment.from.x,dy=segment.to.y-segment.from.y,dz=segment.to.z-segment.from.z,length=Math.hypot(dx,dy,dz);if(mode!==0&&Math.min(segment.from.z,segment.to.z)<0)cutLength+=length;const vertical=Math.hypot(dx,dy)<EPS&&Math.abs(dz)>EPS,declaredRapid=vertical?options.machine?.maxFeedZ:options.machine?.maxFeedXY,rate=segment.rapid?Math.min(declaredRapid??600,3000):segment.feed;if(rate>0)estimatedSeconds+=length/rate*60};

  for(let index=0;index<lines.length;index++){
    const line=index+1,source=lines[index],stripped=stripComments(source);
    if(stripped.error){error(line,"COMMENT",stripped.error);continue}
    const code=stripped.code.trim().toUpperCase();if(!code)continue;
    if(ended){error(line,"AFTER_END","instruction après la fin du programme");continue}
    if(code.length>120){error(line,"LINE_LENGTH","ligne supérieure à 120 caractères utiles");continue}
    const tokens=[...code.matchAll(/([A-Z])([+-]?(?:\d+(?:\.\d*)?|\.\d+))/g)],leftover=code.replace(/([A-Z])([+-]?(?:\d+(?:\.\d*)?|\.\d+))/g,"").replace(/\s+/g,"");
    if(leftover||!tokens.length){error(line,"SYNTAX",`syntaxe inconnue${leftover?` « ${leftover} »`:""}`);continue}
    const words=new Map<string,number[]>();
    for(const [,letter,raw] of tokens){const value=Number(raw);if(!Number.isFinite(value)){error(line,"NUMBER","nombre non fini");continue}const list=words.get(letter)??[];list.push(value);words.set(letter,list)}
    for(const [letter,values] of words)if(!["G","M"].includes(letter)&&values.length>1)error(line,"DUPLICATE",`mot ${letter} dupliqué`);
    let lineMotion:Motion|null=null,dwell=false,endOnLine=false;
    for(const g of words.get("G")??[]){
      if([0,1,2,3].includes(g)){if(lineMotion!==null)error(line,"MOTION_GROUP","plusieurs modes de mouvement");lineMotion=g as Motion;motion=lineMotion}
      else if(g===17)planeExplicit=true;
      else if(g===20){if(strict)error(line,"UNITS","G20 hors du profil généré en millimètres");units="inch";unitExplicit=true}
      else if(g===21){units="mm";unitExplicit=true}
      else if(g===90){distanceMode="absolute";distanceExplicit=true}
      else if(g===91){if(strict)error(line,"DISTANCE","G91 hors du profil généré absolu");distanceMode="relative";distanceExplicit=true}
      else if(g===94)feedModeExplicit=true;
      else if(g>=54&&g<=59&&Number.isInteger(g)){coordinateSystem=`G${g}` as GcodeLineState["coordinateSystem"];assumptions.add(`${coordinateSystem} simulé avec un décalage nul`)}
      else if(g===4)dwell=true;
      else error(line,"UNSUPPORTED_G",`G${g} non pris en charge par le profil GRBL 1.1 ALE`)
    }
    for(const m of words.get("M")??[]){if(m===3)spindle="cw";else if(m===4)spindle="ccw";else if(m===5)spindle="off";else if(m===2||m===30)endOnLine=true;else error(line,"UNSUPPORTED_M",`M${m} non pris en charge par le profil GRBL 1.1 ALE`)}
    const known=new Set(["G","M","X","Y","Z","I","J","K","R","F","S","P","N"]);for(const letter of words.keys())if(!known.has(letter))error(line,"UNKNOWN_WORD",`mot ${letter} inconnu`);
    if(words.has("N"))warning(line,"LINE_NUMBER","numéro de ligne ignoré pour la simulation");
    if(words.has("K"))error(line,"ARC_PLANE","K n’est pas valable pour les arcs du plan G17");
    if(words.has("P")&&!dwell)error(line,"DWELL","P sans G4");
    if(dwell){if(words.has("X")||words.has("Y")||words.has("Z"))error(line,"DWELL_MOVE","mouvement dans une temporisation");const seconds=words.get("P")?.[0]??0;if(seconds<0||seconds>600)error(line,"DWELL_RANGE","temporisation hors domaine 0–600 s");else{dwellSeconds+=seconds;estimatedSeconds+=seconds}}
    if(words.has("F")){feed=words.get("F")![0]*factor();if(feed<=0||feed>100000)error(line,"FEED_RANGE","avance hors domaine logiciel")}
    if(words.has("S")){spindleSpeed=words.get("S")![0];if(spindleSpeed<0||spindleSpeed>100000)error(line,"SPINDLE_RANGE","consigne de broche hors domaine logiciel");if(options.machine?.maxSpindle!==null&&options.machine?.maxSpindle!==undefined&&spindleSpeed>options.machine.maxSpindle)error(line,"SPINDLE_MACHINE","consigne supérieure à la limite du profil machine")}
    const hasAxis=["X","Y","Z"].some(a=>words.has(a)),hasArc=["I","J","R"].some(a=>words.has(a));
    if(hasAxis||hasArc){
      if(strict&&(!unitExplicit||!distanceExplicit||!planeExplicit||!feedModeExplicit))error(line,"MODES","modes explicites G17 G21 G90 G94 requis");
      if(!strict){if(!unitExplicit)assumptions.add("G21 millimètres supposé avant sa première déclaration");if(!distanceExplicit)assumptions.add("G90 absolu supposé avant sa première déclaration");if(!planeExplicit)assumptions.add("G17 plan XY supposé avant sa première déclaration");if(!feedModeExplicit)assumptions.add("G94 unités/minute supposé avant sa première déclaration")}
      if(motion===null)error(line,"MOTION","mode de mouvement inconnu");
      const beforeKnown=pos.X!==null&&pos.Y!==null&&pos.Z!==null,before=current(),next={...before},scale=factor();
      for(const axis of ["X","Y","Z"] as const){const value=words.get(axis)?.[0];if(value===undefined)continue;const key=axis.toLowerCase() as "x"|"y"|"z",mm=value*scale;next[key]=distanceMode==="absolute"?mm:before[key]+mm}
      if([next.x,next.y,next.z].some(v=>Math.abs(v)>5000))error(line,"COORDINATE_RANGE","coordonnée hors domaine logiciel ±5000 mm");
      const active=motion??0,start=segments.length;
      if(active===2||active===3){
        if(!beforeKnown&&strict)error(line,"ARC_START","position initiale inconnue pour l’arc");
        try{
          const clockwise=active===2,i=words.get("I")?.[0],j=words.get("J")?.[0],r=words.get("R")?.[0];
          if(r!==undefined&&(i!==undefined||j!==undefined))throw new Error("utiliser I/J ou R, pas les deux");if(r===undefined&&i===undefined&&j===undefined)throw new Error("centre I/J ou rayon R requis");
          const center=r!==undefined?radiusCenter(before,next,r*scale,clockwise):{x:before.x+(i??0)*scale,y:before.y+(j??0)*scale},radius=Math.hypot(before.x-center.x,before.y-center.y),endRadius=Math.hypot(next.x-center.x,next.y-center.y);
          if(radius<EPS||Math.abs(radius-endRadius)>Math.max(.01,radius*.001))throw new Error("rayons de début et de fin incohérents");
          const a0=Math.atan2(before.y-center.y,before.x-center.x),a1=Math.atan2(next.y-center.y,next.x-center.x);let sweep=clockwise?a0-a1:a1-a0;while(sweep<=EPS)sweep+=Math.PI*2;
          const tolerance=Math.max(.001,options.arcTolerance??.02),angle=2*Math.acos(Math.max(-1,1-tolerance/radius)),count=Math.min(10000,Math.max(2,Math.ceil(sweep/Math.min(angle||sweep,.2))));let previous=before;
          for(let step=1;step<=count;step++){const f=step/count,a=a0+(clockwise?-1:1)*sweep*f,destination=step===count?next:{x:center.x+Math.cos(a)*radius,y:center.y+Math.sin(a)*radius,z:before.z+(next.z-before.z)*f};append({from:previous,to:destination,rapid:false,line,feed},active);previous=destination}
        }catch(caught){error(line,"ARC_GEOMETRY",caught instanceof Error?caught.message:String(caught))}
      }else if(beforeKnown&&(Math.abs(before.x-next.x)>EPS||Math.abs(before.y-next.y)>EPS||Math.abs(before.z-next.z)>EPS))append({from:before,to:next,rapid:active===0,line,feed},active);
      if(active!==0&&feed<=0)error(line,"FEED_MISSING","avance F non établie");if(active!==0&&spindle==="off")error(line,"SPINDLE_OFF","mouvement d’avance avec broche arrêtée");
      const xy=Math.abs(before.x-next.x)>EPS||Math.abs(before.y-next.y)>EPS,zChanged=Math.abs(before.z-next.z)>EPS,safe=options.safeZ??.5;
      if(options.machine&&active!==0&&feed>0){if(xy&&options.machine.maxFeedXY!==null&&feed>options.machine.maxFeedXY)warning(line,"FEED_XY_MACHINE","avance XY supérieure au profil machine indicatif");if(zChanged&&!xy&&options.machine.maxFeedZ!==null&&feed>options.machine.maxFeedZ)error(line,"FEED_Z_MACHINE","vitesse de plongée supérieure au profil machine")}
      if(active===0&&next.z<0)error(line,"RAPID_BELOW_ZERO","rapide sous la surface");if(active===0&&xy&&Math.min(before.z,next.z)<safe)error(line,"RAPID_LOW",`rapide XY sous la hauteur de sécurité ${safe} mm`);
      if(words.has("X"))pos.X=next.x;if(words.has("Y"))pos.Y=next.y;if(words.has("Z"))pos.Z=next.z;
      minZ=Math.min(minZ,next.z);maxZ=Math.max(maxZ,next.z);
      states.push({line,source,position:next,units,distanceMode,motion:`G${active}` as GcodeLineState["motion"],plane:"G17",coordinateSystem,feed,spindle,spindleSpeed,segmentStart:start,segmentEnd:segments.length});
    }else states.push({line,source,position:current(),units,distanceMode,motion:motion===null?null:`G${motion}` as GcodeLineState["motion"],plane:"G17",coordinateSystem,feed,spindle,spindleSpeed,segmentStart:segments.length,segmentEnd:segments.length});
    if(endOnLine){if(spindle!=="off")error(line,"END_SPINDLE","fin avec broche active");if((pos.Z??0)<(options.safeZ??.5))error(line,"END_RETRACT","fin sans retrait à la hauteur de sécurité");ended=true}
  }
  if(!segments.length)error(0,"EMPTY","aucun déplacement exploitable");if(!ended){if(strict)error(lines.length,"NO_END","fin M2/M30 absente");else warning(lines.length,"NO_END","fin M2/M30 absente")}
  const radius=Math.max(0,options.toolDiameter??0)/2;
  for(const segment of segments){const cutting=Math.min(segment.from.z,segment.to.z)<0,margin=cutting?radius:0;
    if(options.machine){const {limitsX,limitsY,limitsZ}=options.machine;if(limitsX&&limitsY&&limitsZ&&[segment.from,segment.to].some(p=>p.x<limitsX.min+margin||p.x>limitsX.max-margin||p.y<limitsY.min+margin||p.y>limitsY.max-margin||p.z<limitsZ.min||p.z>limitsZ.max))error(segment.line,"MACHINE_LIMIT","déplacement hors des limites du profil machine")}
    const stock=options.stock;
    if(stock?.stockConfigured&&cutting){
      const origin=workOrigin(stock);
      if([segment.from,segment.to].some(p=>p.x<stock.stockOriginX-origin.x+margin||p.x>stock.stockOriginX-origin.x+stock.stockWidth-margin||p.y<stock.stockOriginY-origin.y+margin||p.y>stock.stockOriginY-origin.y+stock.stockHeight-margin))
        error(segment.line,"STOCK_LIMIT","usinage hors des limites XY de la plaque brute déclarée");
      const depth=Number.isFinite(options.authorizedDepth)&&options.authorizedDepth!>0
        ? options.authorizedDepth! : stock.stockThickness+1;
      const actualDepth=-Math.min(segment.from.z,segment.to.z);
      if(actualDepth>depth+EPS)
        error(segment.line,"STOCK_DEPTH",`profondeur ${actualDepth.toFixed(3)} mm supérieure à la profondeur autorisée ${depth.toFixed(3)} mm`);
      for(const zone of stock.forbiddenZones)if(touchesRect(segment.from,segment.to,{x:zone.x-origin.x-margin,y:zone.y-origin.y-margin,width:zone.width+2*margin,height:zone.height+2*margin}))error(segment.line,"FORBIDDEN_ZONE",`trajectoire dans la zone interdite « ${zone.name} »`);
    }
  }
  if(options.machine){if(!options.machine.limitsX||!options.machine.limitsY||!options.machine.limitsZ)assumptions.add("limites machine non confirmées : contrôle XYZ matériel indisponible");if(options.machine.maxFeedXY===null||options.machine.maxFeedZ===null)assumptions.add("vitesses machine non confirmées : estimation des rapides à 600 mm/min");if(options.machine.maxSpindle===null)assumptions.add("vitesse maximale de broche non confirmée")}
  for(const assumption of assumptions)warning(0,"ASSUMPTION",assumption);
  const errors=diagnostics.filter(d=>d.severity==="error"),warnings=diagnostics.filter(d=>d.severity==="warning"),points=segments.flatMap(s=>[s.from,s.to]);
  const min=points.length?pt(Math.min(...points.map(p=>p.x)),Math.min(...points.map(p=>p.y)),Math.min(...points.map(p=>p.z))):pt(),max=points.length?pt(Math.max(...points.map(p=>p.x)),Math.max(...points.map(p=>p.y)),Math.max(...points.map(p=>p.z))):pt();
  return {segments,lines:lines.length,minZ:Number.isFinite(minZ)?minZ:0,maxZ:Number.isFinite(maxZ)?maxZ:0,cutLength,diagnostics,errors,warnings,states,estimatedSeconds,dwellSeconds,ended,bounds:{min,max},assumptions:[...assumptions],exportAllowed:errors.length===0};
}
