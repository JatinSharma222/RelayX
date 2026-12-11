import type { RawData, WebSocket } from "ws";

/**
 * What one connection may do to the gateway. A well-behaved client never gets
 * near these; they stop a broken or hostile one from using up the memory and
 * CPU everyone shares.
 */

/**
 * Largest event accepted. Messages are at most 4,000 characters, so this is
 * generous. Checked here as well as by `ws`, because Bun's version of `ws`
 * ignores `maxPayload` (and buffers up to 16 MB before handing a frame over).
 */
export const MAX_FRAME_BYTES = 64 * 1024;

/** Unsent data a connection may pile up before it's dropped as too slow. */
export const MAX_BUFFERED_BYTES = 1024 * 1024;

/** Open connections per user and per address, on one gateway. */
export const MAX_CONNECTIONS = { perUser: 100, perAddress: 100 };

const WINDOW_MS = 10_000;
/** Above what the per-event rate limits allow in total. */
const MAX_FRAMES_PER_WINDOW = 300;
/** Frames that aren't valid events; real clients don't send any. */
const MAX_INVALID_PER_WINDOW = 20;

export function frameBytes(data: RawData): number {
  return Array.isArray(data) ? data.reduce((total, part) => total + part.length, 0) : data.byteLength;
}

/** Counts each connection's frames to spot floods. */
export class FloodGuard {
  private readonly windows = new WeakMap<WebSocket, { start: number; frames: number; invalid: number }>();

  /** @param multiplier Scales the limits, for load tests. */
  constructor(private readonly multiplier: number) {}

  /** Records a frame. False once the connection has sent too many. */
  public allowFrame(ws: WebSocket): boolean {
    return ++this.window(ws).frames <= MAX_FRAMES_PER_WINDOW * this.multiplier;
  }

  /** Records that the last frame wasn't a valid event. False once there were too many. */
  public allowInvalid(ws: WebSocket): boolean {
    return ++this.window(ws).invalid <= MAX_INVALID_PER_WINDOW;
  }

  private window(ws: WebSocket) {
    const now = Date.now();
    let window = this.windows.get(ws);
    if (!window || now - window.start >= WINDOW_MS) {
      window = { start: now, frames: 0, invalid: 0 };
      this.windows.set(ws, window);
    }
    return window;
  }
}

/** Open connections per network address. */
export class AddressCounter {
  private readonly counts = new Map<string, number>();

  public count(address: string): number {
    return this.counts.get(address) ?? 0;
  }

  public add(address: string): void {
    this.counts.set(address, this.count(address) + 1);
  }

  public remove(address: string): void {
    const left = this.count(address) - 1;
    if (left > 0) this.counts.set(address, left);
    else this.counts.delete(address);
  }
}
