import { CloseCodes, type ClientWsEvent, type ServerWsEvent } from "@repo/shared";

/**
 * Framework-free WebSocket client for the RelayX gateway.
 *
 * - Authenticates with the httpOnly cookie on the upgrade request; the gateway
 *   refuses the connection without a valid session, and AUTH_SUCCESS is the
 *   first event on an accepted one.
 * - Reconnects with exponential backoff + jitter, and immediately when the
 *   browser comes back online.
 * - Stops (no reconnect loop) when told the session is over. Browsers hide why
 *   a connection was refused, so `onRefused` lets the app ask the API.
 */

export type ConnectionStatus =
  | "idle" // not started
  | "connecting" // first connection attempt
  | "open" // authenticated and ready
  | "reconnecting" // lost the connection, retrying with backoff
  | "offline" // browser reports no network
  | "unauthorized"; // session rejected — needs sign-in

export type ConnectionState = {
  status: ConnectionStatus;
  /** Consecutive failed attempts since the last successful connection. */
  attempt: number;
  /** When the next retry is scheduled (epoch ms), if any. */
  nextRetryAt: number | null;
};

type EventOf<T extends ServerWsEvent["type"]> = Extract<ServerWsEvent, { type: T }>;
type Handler<T extends ServerWsEvent["type"]> = (event: EventOf<T>) => void;

const BASE_DELAY_MS = 1_000;
const MAX_DELAY_MS = 15_000;

function gatewayUrl(): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/ws`;
}

export class RelayClient {
  private socket: WebSocket | null = null;
  private state: ConnectionState = { status: "idle", attempt: 0, nextRetryAt: null };
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = true;
  private everConnected = false;

  private readonly handlers = new Map<ServerWsEvent["type"], Set<(event: ServerWsEvent) => void>>();
  private readonly stateListeners = new Set<(state: ConnectionState) => void>();
  private readonly openListeners = new Set<(reconnected: boolean) => void>();
  private readonly refusedListeners = new Set<() => void>();

  // ---- lifecycle -----------------------------------------------------------

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;

    window.addEventListener("online", this.handleOnline);
    window.addEventListener("offline", this.handleOffline);
    window.addEventListener("pagehide", this.handlePageHide);

    if (!navigator.onLine) {
      this.setState({ status: "offline", nextRetryAt: null });
      return;
    }

    this.connect();
  }

  stop(): void {
    this.stopped = true;
    window.removeEventListener("online", this.handleOnline);
    window.removeEventListener("offline", this.handleOffline);
    window.removeEventListener("pagehide", this.handlePageHide);
    this.clearRetry();

    const socket = this.socket;
    this.socket = null;
    socket?.close(1000, "Client closed");

    this.everConnected = false;
    this.setState({ status: "idle", attempt: 0, nextRetryAt: null });
  }

  /** Skip the backoff and try to reconnect now. */
  retryNow(): void {
    if (this.stopped || this.state.status === "open" || this.state.status === "unauthorized") return;
    this.clearRetry();
    this.connect();
  }

  // ---- messaging -----------------------------------------------------------

  get isOpen(): boolean {
    return this.state.status === "open" && this.socket?.readyState === WebSocket.OPEN;
  }

  /** Sends if connected; returns false when the event could not be sent. */
  send(event: ClientWsEvent): boolean {
    if (!this.isOpen || !this.socket) return false;
    this.socket.send(JSON.stringify(event));
    return true;
  }

  on<T extends ServerWsEvent["type"]>(type: T, handler: Handler<T>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    const wrapped = handler as (event: ServerWsEvent) => void;
    set.add(wrapped);
    return () => set.delete(wrapped);
  }

  /** Called every time the connection becomes ready (after AUTH_SUCCESS). */
  onOpen(listener: (reconnected: boolean) => void): () => void {
    this.openListeners.add(listener);
    return () => this.openListeners.delete(listener);
  }

  /** Called when the gateway is down, won't have us, or says our session ended. */
  onRefused(listener: () => void): () => void {
    this.refusedListeners.add(listener);
    return () => this.refusedListeners.delete(listener);
  }

  /** Stops reconnecting because the session is no longer valid. */
  endSession(): void {
    if (this.stopped) return;
    this.clearRetry();
    this.setState({ status: "unauthorized", nextRetryAt: null });
    this.socket?.close(1000, "Signed out");
  }

  getState(): ConnectionState {
    return this.state;
  }

  subscribe(listener: (state: ConnectionState) => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  // ---- internals -----------------------------------------------------------

  private connect(): void {
    if (this.stopped) return;

    this.setState({
      status: this.everConnected || this.state.attempt > 0 ? "reconnecting" : "connecting",
      nextRetryAt: null,
    });

    let socket: WebSocket;
    try {
      socket = new WebSocket(gatewayUrl());
    } catch {
      this.scheduleRetry();
      return;
    }

    this.socket = socket;
    let authenticated = false;

    socket.onmessage = (message) => {
      let event: ServerWsEvent;
      try {
        event = JSON.parse(String(message.data)) as ServerWsEvent;
      } catch {
        return;
      }

      if (!authenticated && event.type === "AUTH_SUCCESS") {
        authenticated = true;
        const reconnected = this.everConnected;
        this.everConnected = true;
        this.setState({ status: "open", attempt: 0, nextRetryAt: null });
        this.emit(event);
        this.openListeners.forEach((listener) => listener(reconnected));
        return;
      }

      this.emit(event);
    };

    socket.onclose = (event) => {
      if (this.socket !== socket) return; // superseded or stopped
      this.socket = null;

      if (this.stopped || this.state.status === "unauthorized") return;

      if (!navigator.onLine) {
        this.setState({ status: "offline", nextRetryAt: null });
        return;
      }

      this.scheduleRetry();
      if (!authenticated || event.code === CloseCodes.SESSION_ENDED) {
        this.refusedListeners.forEach((listener) => listener());
      }
    };

    // onerror is always followed by onclose; nothing extra to do.
    socket.onerror = () => {};
  }

  private scheduleRetry(): void {
    const attempt = this.state.attempt + 1;
    const exponential = Math.min(BASE_DELAY_MS * 2 ** (attempt - 1), MAX_DELAY_MS);
    const delay = Math.round(exponential * (0.5 + Math.random() * 0.5));

    this.clearRetry();
    this.retryTimer = setTimeout(() => this.connect(), delay);
    this.setState({ status: "reconnecting", attempt, nextRetryAt: Date.now() + delay });
  }

  private clearRetry(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  private handleOnline = () => {
    if (this.stopped || this.state.status === "unauthorized" || this.isOpen) return;
    this.clearRetry();
    this.connect();
  };

  private handleOffline = () => {
    if (this.stopped || this.state.status === "unauthorized") return;
    this.clearRetry();
    this.setState({ status: "offline", nextRetryAt: null });
    // The socket will usually close by itself; make sure we don't wait on a dead one.
    this.socket?.close();
  };

  /** Close politely when the page goes away, instead of letting the browser drop the TCP connection. */
  private handlePageHide = (event: PageTransitionEvent) => {
    if (event.persisted) return; // kept in the back/forward cache; resumes later
    // Browsers only let pages send 1000 or 3000–4999 (1001 throws).
    this.socket?.close(1000, "Page unloaded");
  };

  private emit(event: ServerWsEvent): void {
    this.handlers.get(event.type)?.forEach((handler) => handler(event));
  }

  private setState(patch: Partial<ConnectionState>): void {
    this.state = { ...this.state, ...patch };
    this.stateListeners.forEach((listener) => listener(this.state));
  }
}

/** One client per tab. */
export const relay = new RelayClient();
