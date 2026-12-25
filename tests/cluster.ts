/**
 * Runs the real API and gateways as separate processes for integration tests,
 * on free ports and against their own database (`relayx_test`) and Redis
 * database, so a running dev setup is left alone. Needs Postgres and Redis
 * (`docker compose up -d postgres redis`).
 */
import { SQL } from "bun";
import { connect, createServer, type Server, type Socket } from "node:net";
import path from "node:path";

import type { ClientWsEvent, ServerWsEvent } from "@repo/shared";

const ROOT = path.resolve(import.meta.dir, "..");
const TEST_DATABASE = "relayx_test";

function withPath(url: string, pathname: string): string {
  const next = new URL(url);
  next.pathname = pathname;
  return next.toString();
}

const ADMIN_URL = process.env.DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5432/relayx";

/** Safe to flush: nothing but these tests uses this database. */
export const REDIS_URL = withPath(process.env.REDIS_URL ?? "redis://localhost:6379", "/15");

const env = {
  ...process.env,
  NODE_ENV: "test",
  LOG_LEVEL: "error",
  JWT_SECRET: "integration-test-secret",
  DATABASE_URL: withPath(ADMIN_URL, `/${TEST_DATABASE}`),
  REDIS_URL,
  WS_RATE_LIMIT_MULTIPLIER: "100",
};

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
}

async function untilHealthy(url: string): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await fetch(url).then((res) => res.ok, () => false)) return;
    await Bun.sleep(100);
  }
  throw new Error(`${url} did not become healthy`);
}

export async function prepareDatabase(): Promise<void> {
  const admin = new SQL(ADMIN_URL);
  const existing = await admin`SELECT 1 FROM pg_database WHERE datname = ${TEST_DATABASE}`;
  if (existing.length === 0) await admin.unsafe(`CREATE DATABASE ${TEST_DATABASE}`);
  await admin.close();

  const migrate = Bun.spawn(["bun", "packages/database/src/migrate.ts"], { cwd: ROOT, env, stdout: "ignore" });
  if ((await migrate.exited) !== 0) throw new Error("migrations failed");
}

const processes = new Set<Bun.Subprocess>();

function start(entry: string, extraEnv: Record<string, string>): Bun.Subprocess {
  const child = Bun.spawn(["bun", entry], {
    cwd: ROOT,
    env: { ...env, ...extraEnv },
    stdout: "ignore",
    stderr: "inherit",
  });
  processes.add(child);
  return child;
}

export async function stopAll(): Promise<void> {
  for (const child of processes) child.kill("SIGKILL");
  await Promise.all([...processes].map((child) => child.exited));
  processes.clear();
}

export type Gateway = { url: string; process: Bun.Subprocess };

export async function startGateway(extraEnv: Record<string, string> = {}): Promise<Gateway> {
  const [port, metricsPort] = [await freePort(), await freePort()];
  const process = start("apps/ws/src/index.ts", {
    WS_PORT: String(port),
    WS_METRICS_PORT: String(metricsPort),
    ...extraEnv,
  });
  await untilHealthy(`http://localhost:${metricsPort}/health`);
  return { url: `ws://localhost:${port}`, process };
}

export async function startApi(extraEnv: Record<string, string> = {}): Promise<Api> {
  const port = await freePort();
  start("apps/server/src/index.ts", { SERVER_PORT: String(port), ...extraEnv });
  await untilHealthy(`http://localhost:${port}/health`);
  return new Api(`http://localhost:${port}`);
}

/**
 * A way to Redis that can be interrupted for one process, without touching the
 * Redis everything else is using. Pass its `url` as REDIS_URL.
 */
export class RedisProxy {
  private readonly sockets = new Set<Socket>();
  private down = false;
  private frozen = false;

  private constructor(
    private readonly server: Server,
    readonly url: string
  ) {}

  static async start(): Promise<RedisProxy> {
    const target = new URL(REDIS_URL);
    const port = await freePort();
    const url = new URL(REDIS_URL);
    url.hostname = "127.0.0.1";
    url.port = String(port);

    const server = createServer((client) => proxy.accept(client, target));
    const proxy = new RedisProxy(server, url.toString());
    await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
    return proxy;
  }

  private accept(client: Socket, target: URL): void {
    if (this.down) {
      client.destroy();
      return;
    }
    const redis = connect(Number(target.port || 6379), target.hostname);
    for (const [from, to] of [[client, redis], [redis, client]] as const) {
      this.sockets.add(from);
      from.on("data", (data) => {
        if (!this.frozen) to.write(data);
      });
      from.on("error", () => {});
      from.on("close", () => {
        this.sockets.delete(from);
        to.destroy();
      });
    }
  }

  /** Drops every connection and refuses new ones. */
  cut(): void {
    this.down = true;
    for (const socket of this.sockets) socket.destroy();
  }

  /** Connections stay open, but whatever is sent from now on is lost. */
  freeze(): void {
    this.frozen = true;
  }

  restore(): void {
    this.down = false;
    this.frozen = false;
  }

  stop(): void {
    this.cut();
    this.server.close();
  }
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

export type User = { id: string; username: string; token: string };

let counter = 0;
export const PASSWORD = "test-password-1";

export class Api {
  constructor(private readonly baseUrl: string) {}

  /** The whole response body; most endpoints put what matters in `data` (see `request`). */
  async requestRaw(user: User | null, method: string, route: string, body?: unknown): Promise<any> {
    const res = await fetch(`${this.baseUrl}${route}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(user ? { Cookie: `relayx_access_token=${user.token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = (await res.json()) as any;
    if (!res.ok) throw new Error(`${method} ${route}: ${res.status} ${json.message}`);
    return json;
  }

  async request<T = any>(user: User | null, method: string, route: string, body?: unknown): Promise<T> {
    return (await this.requestRaw(user, method, route, body)).data as T;
  }

  /** Signs in again, as if on another device. */
  async signIn(user: User, userAgent = "test", password = PASSWORD): Promise<User> {
    const login = await fetch(`${this.baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": userAgent },
      body: JSON.stringify({ emailOrUsername: user.username, password }),
    });
    const token = /relayx_access_token=([^;]+)/.exec(login.headers.get("set-cookie") ?? "")?.[1];
    if (!token) throw new Error("login did not set the auth cookie");
    return { ...user, token };
  }

  async signUp(): Promise<User> {
    const username = `t${Date.now().toString(36)}${counter++}`;
    const credentials = { username, email: `${username}@test.local`, password: PASSWORD };
    await this.request(null, "POST", "/api/auth/signup", credentials);
    const { token } = await this.signIn({ id: "", username, token: "" });
    const id = JSON.parse(atob(token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/"))).userId as string;
    return { id, username, token };
  }

  /** A server owned by `owner` with these members, and its #general channel. */
  async createServer(owner: User, ...members: User[]): Promise<{ id: string; channelId: string; inviteCode: string }> {
    const server = await this.request(owner, "POST", "/api/servers", { name: "Test server" });
    for (const member of members) {
      await this.request(member, "POST", "/api/servers/join", { inviteCode: server.inviteCode });
    }
    return { id: server.id, channelId: server.channels[0].id, inviteCode: server.inviteCode };
  }
}

// ---------------------------------------------------------------------------
// WebSocket
// ---------------------------------------------------------------------------

type Payloads = { [E in ServerWsEvent as E["type"]]: E["payload"] };

/** A raw connection; without a valid token the gateway refuses it. */
export function open(gateway: Gateway, token?: string): WebSocket {
  // Bun's WebSocket takes headers, which the browser type doesn't know about.
  const options = { headers: token ? { Authorization: `Bearer ${token}` } : {} } as unknown as string[];
  return new WebSocket(gateway.url, options);
}

/** A signed-in socket that records everything it receives. */
export class Client {
  readonly events: ServerWsEvent[] = [];
  private readonly listeners = new Set<() => void>();

  /** Resolves to the close code once the connection ends. */
  readonly closed: Promise<number>;

  private constructor(readonly socket: WebSocket) {
    this.closed = new Promise((resolve) => socket.addEventListener("close", (event) => resolve(event.code)));
    socket.addEventListener("message", ({ data }) => {
      this.events.push(JSON.parse(String(data)) as ServerWsEvent);
      this.listeners.forEach((listener) => listener());
    });
  }

  /** Resolves once the gateway has put the socket in all its rooms. */
  static async connect(gateway: Gateway, user: User): Promise<Client> {
    const socket = open(gateway, user.token);
    const client = new Client(socket);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", reject, { once: true });
    });
    await client.next("PRESENCE_SNAPSHOT");
    return client;
  }

  send(event: ClientWsEvent): void {
    this.socket.send(JSON.stringify(event));
  }

  say(channelId: string, content: string, replyToId?: string): void {
    this.send({
      type: "MESSAGE_SEND",
      payload: { clientTempId: crypto.randomUUID(), roomId: channelId, roomType: "CHANNEL", content, replyToId },
    });
  }

  /** The payload of the first matching event so far. */
  received<T extends keyof Payloads>(
    type: T,
    match: (payload: Payloads[T]) => boolean = () => true
  ): Payloads[T] | undefined {
    for (const event of this.events) {
      if (event.type !== type) continue;
      const payload = event.payload as Payloads[T];
      if (match(payload)) return payload;
    }
    return undefined;
  }

  /** The first matching event, already received or still to come. */
  async next<T extends keyof Payloads>(
    type: T,
    match: (payload: Payloads[T]) => boolean = () => true,
    timeoutMs = 3_000
  ): Promise<Payloads[T]> {
    const found = this.received(type, match);
    if (found) return found;

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.listeners.delete(check);
        const recent = this.events.slice(-10).map((event) => event.type);
        reject(new Error(`no ${type} within ${timeoutMs}ms; latest events: ${recent.join(", ")}`));
      }, timeoutMs);
      const check = () => {
        const payload = this.received(type, match);
        if (!payload) return;
        clearTimeout(timer);
        this.listeners.delete(check);
        resolve(payload);
      };
      this.listeners.add(check);
    });
  }

  hears(content: string): Promise<Payloads["MESSAGE_NEW"]> {
    return this.next("MESSAGE_NEW", (payload) => payload.message.content === content);
  }

  heard(content: string): boolean {
    return Boolean(this.received("MESSAGE_NEW", (payload) => payload.message.content === content));
  }

  close(): void {
    this.socket.close();
  }
}
