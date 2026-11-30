import type {
  GrblRealtimeCommand,
  GrblTransport,
  GrblTransportEvent,
} from "./transport";

export interface SerialPortLike {
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  open(options: { baudRate: number; bufferSize?: number }): Promise<void>;
  close(): Promise<void>;
  getInfo?(): { usbVendorId?: number; usbProductId?: number };
}

export interface SerialApiLike {
  requestPort(options?: { filters?: { usbVendorId?: number; usbProductId?: number }[] }): Promise<SerialPortLike>;
  addEventListener?(type: "disconnect", listener: (event: Event) => void): void;
  removeEventListener?(type: "disconnect", listener: (event: Event) => void): void;
}

export interface WebSerialOptions {
  baudRate: number;
  bufferSize?: number;
  serial?: SerialApiLike;
  port?: SerialPortLike;
}

const realtimeByte = (command: GrblRealtimeCommand) => {
  if (command === "reset") return new Uint8Array([0x18]);
  if (command === "jog-cancel") return new Uint8Array([0x85]);
  if (command === "spindle-stop") return new Uint8Array([0x9e]);
  return new TextEncoder().encode(command);
};

export const webSerialAvailable = () =>
  typeof navigator !== "undefined" &&
  !!(navigator as Navigator & { serial?: SerialApiLike }).serial;

export class WebSerialTransport implements GrblTransport {
  readonly kind = "web-serial" as const;
  connected = false;
  private listeners = new Set<(event: GrblTransportEvent) => void>();
  private port: SerialPortLike | null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private closing = false;
  private disconnectEmitted = false;
  private readonly serial: SerialApiLike | undefined;

  constructor(private options: WebSerialOptions) {
    this.serial = options.serial ??
      (typeof navigator === "undefined"
        ? undefined
        : (navigator as Navigator & { serial?: SerialApiLike }).serial);
    this.port = options.port ?? null;
  }

  subscribe(listener: (event: GrblTransportEvent) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: GrblTransportEvent) {
    for (const listener of this.listeners) listener(event);
  }

  private emitDisconnected(reason: string) {
    if (this.disconnectEmitted) return;
    this.disconnectEmitted = true;
    this.connected = false;
    this.emit({ type: "disconnected", reason });
  }

  private onNativeDisconnect = (event: Event) => {
    const disconnectedPort = (event as Event & { port?: SerialPortLike }).port;
    if (disconnectedPort && this.port && disconnectedPort !== this.port) return;
    this.emitDisconnected("Port série USB déconnecté");
  };

  async connect() {
    if (this.connected) return;
    if (!this.serial && !this.port)
      throw new Error("Web Serial indisponible — utiliser Chrome ou Edge en HTTPS/local");
    if (!Number.isInteger(this.options.baudRate) || this.options.baudRate < 1200 || this.options.baudRate > 2_000_000)
      throw new Error("Débit série invalide");
    this.disconnectEmitted = false;
    this.closing = false;
    this.port ??= await this.serial!.requestPort();
    await this.port.open({
      baudRate: this.options.baudRate,
      bufferSize: this.options.bufferSize ?? 255,
    });
    if (!this.port.readable || !this.port.writable) {
      await this.port.close().catch(() => undefined);
      throw new Error("Le port série ne fournit pas de flux lisible et inscriptible");
    }
    this.writer = this.port.writable.getWriter();
    this.connected = true;
    this.serial?.addEventListener?.("disconnect", this.onNativeDisconnect);
    void this.readLoop();
  }

  private async readLoop() {
    if (!this.port?.readable) return;
    this.reader = this.port.readable.getReader();
    try {
      while (this.connected) {
        const { value, done } = await this.reader.read();
        if (done) break;
        if (value?.length)
          this.emit({ type: "data", data: new TextDecoder().decode(value, { stream: true }) });
      }
      if (!this.closing) this.emitDisconnected("Flux série fermé de manière inattendue");
    } catch (error) {
      if (!this.closing)
        this.emitDisconnected(`Erreur de lecture série : ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      try { this.reader?.releaseLock(); } catch { /* déjà libéré */ }
      this.reader = null;
    }
  }

  private async write(bytes: Uint8Array) {
    if (!this.connected || !this.writer)
      throw new Error("Port série USB déconnecté");
    try {
      await this.writer.write(bytes);
    } catch (error) {
      this.emitDisconnected(`Erreur d’écriture série : ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }

  async writeLine(line: string) {
    if (/\r|\n/.test(line)) throw new Error("Une commande série doit tenir sur une seule ligne");
    await this.write(new TextEncoder().encode(`${line}\n`));
  }

  async writeRealtime(command: GrblRealtimeCommand) {
    await this.write(realtimeByte(command));
  }

  async disconnect(reason = "Déconnexion USB demandée") {
    if (!this.port) return;
    this.closing = true;
    this.serial?.removeEventListener?.("disconnect", this.onNativeDisconnect);
    try { await this.reader?.cancel(); } catch { /* fermeture best effort */ }
    try { this.writer?.releaseLock(); } catch { /* déjà libéré */ }
    this.writer = null;
    try { await this.port.close(); } finally {
      this.emitDisconnected(reason);
      this.port = null;
      this.closing = false;
    }
  }

  getPortInfo() {
    return this.port?.getInfo?.() ?? {};
  }
}
