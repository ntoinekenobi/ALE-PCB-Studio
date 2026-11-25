export type GrblRealtimeCommand = "?" | "!" | "~" | "reset" | "jog-cancel";
export type GrblTransportEvent =
  | { type: "data"; data: string }
  | { type: "disconnected"; reason: string };

export interface GrblTransport {
  readonly kind: "virtual";
  readonly connected: boolean;
  connect(): Promise<void>;
  disconnect(reason?: string): Promise<void>;
  writeLine(line: string): Promise<void>;
  writeRealtime(command: GrblRealtimeCommand): Promise<void>;
  subscribe(listener: (event: GrblTransportEvent) => void): () => void;
}

// A future Web Serial transport must implement this interface in a separately
// authorised phase. P3 intentionally contains no serial API implementation.
