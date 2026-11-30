export type GrblRealtimeCommand = "?" | "!" | "~" | "reset" | "jog-cancel" | "spindle-stop";
export type GrblTransportEvent =
  | { type: "data"; data: string }
  | { type: "disconnected"; reason: string };

export interface GrblTransport {
  readonly kind: "virtual" | "web-serial";
  readonly connected: boolean;
  connect(): Promise<void>;
  disconnect(reason?: string): Promise<void>;
  writeLine(line: string): Promise<void>;
  writeRealtime(command: GrblRealtimeCommand): Promise<void>;
  subscribe(listener: (event: GrblTransportEvent) => void): () => void;
}

// P4 provides a Web Serial implementation behind this interface. It never
// opens a port until a user gesture invokes connect().
