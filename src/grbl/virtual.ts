import type {
  GrblRealtimeCommand,
  GrblTransport,
  GrblTransportEvent,
} from "./transport";

export interface VirtualGrblFaults {
  responseDelayMs?: number;
  fragmentSize?: number;
  errorOnLine?: number;
  alarmOnLine?: number;
  disconnectOnLine?: number;
  probeAlreadyActive?: boolean;
  probeFailure?: boolean;
  probeResultZ?: number;
}

export class VirtualGrblTransport implements GrblTransport {
  readonly kind = "virtual" as const;
  readonly writes: string[] = [];
  connected = false;
  state: "Idle" | "Run" | "Hold" | "Alarm" = "Idle";
  mpos = { x: 0, y: 0, z: 0 };
  wco = { x: 0, y: 0, z: 0 };
  private listeners = new Set<(event: GrblTransportEvent) => void>();
  private lineCount = 0;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private unitFactor = 1;
  private absolute = true;
  private probeActive = false;

  constructor(public faults: VirtualGrblFaults = {}) {}

  subscribe(listener: (event: GrblTransportEvent) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: GrblTransportEvent) {
    for (const listener of this.listeners) listener(event);
  }

  private emitText(text: string) {
    const size = Math.max(1, this.faults.fragmentSize ?? text.length);
    for (let index = 0; index < text.length; index += size)
      this.emit({ type: "data", data: text.slice(index, index + size) });
  }

  private later(action: () => void) {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      action();
    }, Math.max(0, this.faults.responseDelayMs ?? 0));
    this.timers.add(timer);
  }

  async connect() {
    if (this.connected) return;
    this.connected = true;
    this.state = "Idle";
    this.lineCount = 0;
    this.unitFactor = 1;
    this.absolute = true;
    this.probeActive = this.faults.probeAlreadyActive ?? false;
    this.emitText("Grbl 1.1h ['$' for help]\r\n");
    this.status();
  }

  async disconnect(reason = "Déconnexion virtuelle demandée") {
    if (!this.connected) return;
    this.connected = false;
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    this.emit({ type: "disconnected", reason });
  }

  private status() {
    if (!this.connected) return;
    const wpos = {
      x: this.mpos.x - this.wco.x,
      y: this.mpos.y - this.wco.y,
      z: this.mpos.z - this.wco.z,
    };
    this.emitText(
      `<${this.state}|MPos:${this.mpos.x.toFixed(3)},${this.mpos.y.toFixed(3)},${this.mpos.z.toFixed(3)}|WPos:${wpos.x.toFixed(3)},${wpos.y.toFixed(3)},${wpos.z.toFixed(3)}|Bf:15,128${this.probeActive ? "|Pn:P" : ""}>\r\n`,
    );
  }

  async writeRealtime(command: GrblRealtimeCommand) {
    if (!this.connected) throw new Error("Transport virtuel déconnecté");
    if (command === "?") this.status();
    else if (command === "!") {
      if (this.state === "Run") this.state = "Hold";
      this.status();
    } else if (command === "~") {
      if (this.state === "Hold") this.state = "Run";
      this.status();
    } else if (command === "jog-cancel") {
      this.state = "Idle";
      this.status();
    } else if (command === "spindle-stop") {
      this.status();
    } else {
      this.state = "Idle";
      this.lineCount = 0;
      this.unitFactor = 1;
      this.absolute = true;
      this.emitText("Grbl 1.1h ['$' for help]\r\n");
      this.status();
    }
  }

  async writeLine(raw: string) {
    if (!this.connected) throw new Error("Transport virtuel déconnecté");
    const line = raw.trim();
    if (!line) return;
    this.writes.push(line);
    this.lineCount++;
    if (this.faults.disconnectOnLine === this.lineCount) {
      await this.disconnect("Perte virtuelle injectée pendant le programme");
      return;
    }
    if (this.faults.alarmOnLine === this.lineCount) {
      this.state = "Alarm";
      this.emitText("ALARM:1\r\n");
      return;
    }
    if (this.state === "Alarm") {
      this.emitText("error:9\r\n");
      return;
    }
    if (/^\$(?:\d+\s*=|RST|N\d+\s*=|H\b)/i.test(line) || /\bG10\b/i.test(line)) {
      this.emitText("error:20\r\n");
      return;
    }
    if (this.faults.errorOnLine === this.lineCount || /\bBAD\b/i.test(line)) {
      this.emitText("error:20\r\n");
      return;
    }
    if (line === "$I") {
      this.emitText("[VER:1.1h.20260101:VIRTUAL-ALE]\r\nok\r\n");
      return;
    }
    if (line === "$$") {
      this.emitText("$0=10\r\n$6=0\r\n$20=0\r\n$21=0\r\n$22=0\r\n$30=10000\r\n$31=0\r\n$100=800.000\r\n$101=800.000\r\n$102=800.000\r\n$110=1000.000\r\n$111=1000.000\r\n$112=200.000\r\n$120=50.000\r\n$121=50.000\r\n$122=20.000\r\n$130=300.000\r\n$131=180.000\r\n$132=45.000\r\nok\r\n");
      return;
    }
    if (line === "$G") {
      this.emitText("[GC:G0 G54 G17 G21 G90 G94 M5 M9 T0 F0 S0]\r\nok\r\n");
      return;
    }
    if (line === "$#") {
      this.emitText("[G54:0.000,0.000,0.000]\r\n[G92:0.000,0.000,0.000]\r\n[PRB:0.000,0.000,0.000:0]\r\nok\r\n");
      return;
    }
    if (line === "$N") {
      this.emitText("$N0=\r\n$N1=\r\nok\r\n");
      return;
    }
    if (/\bG38\.2\b/i.test(line)) {
      if (this.probeActive) {
        this.emitText("ALARM:4\r\n");
        return;
      }
      if (this.faults.probeFailure) {
        this.emitText("ALARM:5\r\n");
        return;
      }
      this.mpos.z = this.faults.probeResultZ ?? -1;
      this.probeActive = true;
      this.emitText(`[PRB:${this.mpos.x.toFixed(3)},${this.mpos.y.toFixed(3)},${this.mpos.z.toFixed(3)}:1]\r\n`);
      this.later(() => {
        if (!this.connected) return;
        this.emitText("ok\r\n");
      });
      return;
    }
    if (/\bG20\b/i.test(line)) this.unitFactor = 25.4;
    if (/\bG21\b/i.test(line)) this.unitFactor = 1;
    if (/\bG90\b/i.test(line)) this.absolute = true;
    if (/\bG91\b/i.test(line)) this.absolute = false;
    if (/^\$J=/i.test(line)) {
      const axis = /([XYZ])([+-]?(?:\d+(?:\.\d*)?|\.\d+))/gi;
      for (const match of line.matchAll(axis))
        this.mpos[match[1].toLowerCase() as "x" | "y" | "z"] += Number(match[2]);
    } else if (/\bG92\b/i.test(line)) {
      for (const match of line.matchAll(/([XYZ])([+-]?(?:\d+(?:\.\d*)?|\.\d+))/gi)) {
        const key = match[1].toLowerCase() as "x" | "y" | "z";
        this.wco[key] = this.mpos[key] - Number(match[2]) * this.unitFactor;
      }
    } else if (/\bG[0123]\b/i.test(line)) {
      for (const match of line.matchAll(/([XYZ])([+-]?(?:\d+(?:\.\d*)?|\.\d+))/gi)) {
        const key = match[1].toLowerCase() as "x" | "y" | "z",
          value = Number(match[2]) * this.unitFactor;
        this.mpos[key] = this.absolute ? value + this.wco[key] : this.mpos[key] + value;
      }
      if (/\bG0\b/i.test(line) && /\bZ\+?/i.test(line)) this.probeActive = false;
    }
    this.state = /\bG[0123]\b/i.test(line) ? "Run" : this.state;
    this.later(() => {
      if (!this.connected) return;
      this.emitText("ok\r\n");
      if (this.state === "Run") this.state = "Idle";
      this.status();
    });
  }
}
