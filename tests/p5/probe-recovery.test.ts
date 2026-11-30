import { expect, it } from "vitest";
import { GrblSession } from "../../src/grbl/session";
import type { GrblTransport, GrblTransportEvent, GrblRealtimeCommand } from "../../src/grbl/transport";
import { cloneGenericProfile } from "../../src/machine/profile";

class ProbeController implements GrblTransport {
  readonly kind = "web-serial" as const;
  connected = false;
  writes: string[] = [];
  realtime: GrblRealtimeCommand[] = [];
  state = "Idle";
  machine = [17, 29, 3];
  offset = [0, 0, 0];
  absolute = true;
  fault: "none" | "pending" | "stuck" | "missing" | number = 5;
  driftOnRecovery = false;
  active = false;
  private listeners = new Set<(event: GrblTransportEvent) => void>();
  subscribe(fn: (event: GrblTransportEvent) => void) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(data: string) { for (const fn of this.listeners) fn({type:"data",data}); }
  status() { this.emit(`<${this.state}|MPos:${this.machine.join(",")}|WCO:${this.offset.join(",")}${this.active?"|Pn:P":""}>\n`); }
  async connect() { this.connected=true; this.emit("Grbl 1.1h\n"); this.status(); }
  async disconnect(reason="test") { this.connected=false; for (const fn of this.listeners) fn({type:"disconnected",reason}); }
  async writeRealtime(command: GrblRealtimeCommand) {
    this.realtime.push(command);
    if(command==="!" && this.state==="Run") this.state="Hold:0";
    if(command==="reset") {
      if(this.state!=="Hold:0") throw new Error("Reset avant immobilisation");
      this.state="Idle"; this.offset=[0,0,0]; this.active=false;
      if(this.driftOnRecovery)this.machine[0]++;
      this.emit("Grbl 1.1h\n");
    }
    if(command==="?")this.status();
  }
  async writeLine(line: string) {
    this.writes.push(line);
    if(line==="$X") { this.state="Idle"; if(this.driftOnRecovery)this.machine[0]++; }
    else if(line==="$G")this.emit(`[GC:G0 G54 G17 G21 ${this.absolute?"G90":"G91"} G94 M5]\n`);
    else if(line==="$N")this.emit("$N0=\n$N1=\n");
    else if(line==="$$")this.emit("$13=0\n");
    else if(line.startsWith("G38.2")) {
      if(this.fault==="missing") { this.emit("ok\n"); return; }
      if(this.fault==="pending") { this.state="Run"; return; }
      if(typeof this.fault==="number") { this.state="Alarm"; this.emit(`ALARM:${this.fault}\n`); return; }
      this.machine[2]=this.offset[2]-.05; this.active=true;
      this.emit(`[PRB:${this.machine.join(",")}:1]\n`);
    } else {
      if(/\bG90\b/.test(line))this.absolute=true;
      if(/\bG91\b/.test(line))this.absolute=false;
      for(const [axis,i] of [["X",0],["Y",1],["Z",2]] as const){
        const value=new RegExp(`${axis}([+-]?[\\d.]+)`).exec(line);
        if(!value)continue;
        const n=Number(value[1]);
        if(/\bG92\b/.test(line))this.offset[i]=this.machine[i]-n;
        else if(/\bG0\b/.test(line))this.machine[i]=this.absolute?n+this.offset[i]:this.machine[i]+n;
      }
      if(line.startsWith("G0 Z") && this.fault!=="stuck")this.active=false;
    }
    this.emit("ok\n");
  }
}
const request={plateThickness:0,maxTravel:5,searchFeed:50,retractHeight:2,travelHeight:5,doubleProbe:false,secondFeed:20,spindleStoppedConfirmed:true,directCopperExperimentalConfirmed:true};
async function setup() {
  const transport=new ProbeController(), session=new GrblSession(transport,cloneGenericProfile());
  await session.connect(); await session.runReadOnlyDiagnostic(); session.armRealMotion(true);
  await session.setWorkZero(["X","Y","Z"]);
  return {transport,session};
}

it.each([4,5])("récupère ALARM:%s sans reset ni changement d’origine et permet le retour XY0",async(alarm)=>{
  const {transport,session}=await setup(); transport.fault=alarm;
  await expect(session.mapSurface([{x:10,y:12},{x:20,y:12}],request,true)).rejects.toThrow(`ALARM:${alarm}`);
  expect(session.snapshot()).toMatchObject({positionConfirmed:true,workXYReady:true,probeNeedsStop:true});
  const offset=[...transport.offset], start=transport.writes.length;
  expect(await session.cancelHeightMapping()).toBe(true);
  expect(transport.offset).toEqual(offset);
  expect(transport.realtime).not.toContain("reset");
  expect(transport.writes.slice(start)).toEqual(["$X","G90 G21","M5"]);
  expect(transport.writes).not.toContain("G0 X20.000 Y12.000");
  expect(session.snapshot()).toMatchObject({state:"Idle",workOriginReady:true,realMotionArmed:true,probeNeedsStop:false,commandInFlight:false});
  await session.returnToWorkOrigin(5);
  expect(session.snapshot().wpos).toEqual({x:0,y:0,z:5});
  session.dispose();
});

it("arrête un G38.2 en attente, vide le mouvement et retrouve le même repère",async()=>{
  const {transport,session}=await setup(); transport.fault="pending";
  const offset=[...transport.offset];
  const result=session.mapSurface([{x:10,y:12},{x:20,y:12}],request,true).catch(e=>e);
  await expect.poll(()=>transport.writes.some(line=>line.startsWith("G38.2"))).toBe(true);
  expect(session.snapshot().commandInFlight).toBe(true);
  expect(await session.cancelHeightMapping()).toBe(true);
  expect((await result).message).toMatch(/interrompue/);
  expect(transport.realtime).toContain("reset");
  expect(transport.offset).toEqual(offset);
  expect(transport.writes).not.toContain("G0 X20.000 Y12.000");
  expect(session.snapshot()).toMatchObject({state:"Idle",workOriginReady:true,positionConfirmed:true,commandInFlight:false,probeNeedsStop:false});
  await session.returnToWorkOrigin(5);
  expect(session.snapshot().wpos).toEqual({x:0,y:0,z:5});
  session.dispose();
});

it("une sonde restant active après remontée ne détruit pas XY et reste récupérable",async()=>{
  const {transport,session}=await setup(); transport.fault="stuck";
  await expect(session.mapSurface([{x:10,y:12}],request,true)).rejects.toThrow(/encore active/);
  expect(await session.cancelHeightMapping()).toBe(true);
  expect(session.snapshot()).toMatchObject({workXYReady:true,state:"Idle",workOriginReady:true});
  session.dispose();
});

it("une vraie alarme de limite reste non récupérable sans confirmer le repère",async()=>{
  const {transport,session}=await setup(); transport.fault=1;
  await expect(session.mapSurface([{x:10,y:12}],request,true)).rejects.toThrow(/ALARM:1/);
  await expect(session.cancelHeightMapping()).rejects.toThrow(/incompatible/);
  expect(transport.writes).not.toContain("$X");
  expect(session.snapshot().workXYReady).toBe(false);
  session.dispose();
});

it.each([5,"pending"] as const)("refuse un repère qui change pendant la récupération : %s",async(fault)=>{
  const {transport,session}=await setup(); transport.fault=fault;
  const result=session.mapSurface([{x:10,y:12}],request,true).catch(e=>e);
  await expect.poll(()=>transport.writes.some(line=>line.startsWith("G38.2"))).toBe(true);
  if(fault===5)await result;
  transport.driftOnRecovery=true;
  expect(await session.cancelHeightMapping()).toBe(false);
  await result;
  expect(session.snapshot().positionConfirmed).toBe(false);
  await expect(session.returnToWorkOrigin(5)).rejects.toThrow();
  session.dispose();
});

it("récupère aussi un palpage Z simple sans effacer le zéro XY",async()=>{
  const {transport,session}=await setup();
  await expect(session.probeZ(request)).rejects.toThrow(/ALARM:5/);
  expect(await session.cancelHeightMapping()).toBe(true);
  expect(session.snapshot().workXYReady).toBe(true);
  session.dispose();
});

it("récupère le défaut résultat de contact absent sans imposer de recalage",async()=>{
  const {transport,session}=await setup(); transport.fault="missing";
  await expect(session.mapSurface([{x:10,y:12}],request,true)).rejects.toThrow(/Palpage sans contact/);
  expect(await session.cancelHeightMapping()).toBe(true);
  expect(transport.realtime).not.toContain("reset");
  expect(session.snapshot()).toMatchObject({workOriginReady:true,state:"Idle",commandInFlight:false});
  await session.returnToWorkOrigin(5);
  session.dispose();
});
