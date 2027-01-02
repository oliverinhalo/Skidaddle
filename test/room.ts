import { DatabaseSync } from 'node:sqlite';
import { vi } from 'vitest';
import type { GameRoom } from '../src/server/index';
import type { ClientMsg, ServerMsg, StateMsg } from '../src/shared/protocol';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    constructor(public ctx: unknown, public env: unknown) {}
  },
}));
vi.stubGlobal('WebSocketRequestResponsePair', class {});

/** A phone, as the room sees it. */
export class Socket {
  readyState: number = WebSocket.OPEN;
  got: ServerMsg[] = [];
  heard: Uint8Array[] = [];
  bufferedAmount = 0;
  bytes = 0;
  why: number | null = null;
  private attached: unknown = null;
  constructor(private room: Room) {}
  serializeAttachment = (a: unknown) => void (this.attached = a);
  deserializeAttachment = () => this.attached;
  send(raw: string | Uint8Array) {
    this.bytes += raw.length;
    if (typeof raw !== 'string') return void this.heard.push(raw);
    this.got.push(JSON.parse(raw));
  }
  close(why: number) {
    this.readyState = WebSocket.CLOSED;
    this.why = why;
    this.room.sockets.delete(this);
  }
  /** What the phone does. */
  say = (m: ClientMsg) => this.room.object.webSocketMessage(this as never, JSON.stringify(m));
  sound = (...bytes: number[]) => this.room.object.webSocketMessage(this as never, new Uint8Array(bytes).buffer);
  hangUp() {
    this.close(1006);
    return this.room.object.webSocketClose(this as never);
  }
  get state() {
    return this.got.findLast((m): m is StateMsg => m.t === 'state')!;
  }
  get id() {
    return this.state.you.id;
  }
  count = (t: ServerMsg['t']) => this.got.filter((m) => m.t === t).length;
  /** The newest message of a kind. */
  last = <T extends ServerMsg['t']>(t: T) => this.got.findLast((m): m is Extract<ServerMsg, { t: T }> => m.t === t);
}

/** The real Durable Object on pretend storage that counts what Cloudflare would charge for. Needs fake timers. */
export class Room {
  object!: GameRoom;
  sockets = new Set<Socket>();
  rows = { written: 0, read: 0 };
  alarms = 0;
  private jobs: Promise<unknown>[] = [];
  hostKey = '';
  db = new DatabaseSync(':memory:');
  kv = new Map<string, unknown>();
  private alarmAt = 0;

  /** `env` is whatever else Cloudflare lends it. */
  constructor(private env: Record<string, unknown> = {}) {}

  static async open(practice = false, env?: Record<string, unknown>, ownerAccountId: string | null = null) {
    const room = new Room(env);
    await room.wake();
    room.hostKey = (await room.object.create('BCDFG', practice, ownerAccountId))!;
    return room;
  }

  /** Once everything it does on the side is done. */
  async settled() {
    while (this.jobs.length) await Promise.allSettled(this.jobs.splice(0));
  }

  /** Starts the object from what is stored, as Cloudflare does after an update, a crash or a sleep. */
  async wake() {
    const { GameRoom: Real } = await import('../src/server/index');
    // The old one is gone, clock and all. Only the alarm is kept elsewhere.
    const now = Date.now();
    vi.clearAllTimers();
    vi.setSystemTime(now);
    const ring = () => {
      const at = this.alarmAt;
      setTimeout(() => {
        if (this.alarmAt !== at) return;
        this.alarmAt = 0;
        this.alarms++;
        void this.object.alarm();
      }, at - Date.now());
    };
    if (this.alarmAt) ring();
    let ready: unknown;
    const ctx = {
      setWebSocketAutoResponse() {},
      blockConcurrencyWhile: (fn: () => unknown) => (ready = fn()),
      waitUntil: (job: Promise<unknown>) => void this.jobs.push(job),
      getWebSockets: () => [...this.sockets],
      storage: {
        get: async (key: string) => structuredClone(this.kv.get(key)),
        put: async (key: string, value: unknown) => {
          this.rows.written++;
          this.kv.set(key, structuredClone(value));
        },
        delete: async (key: string) => {
          this.rows.written++;
          return this.kv.delete(key);
        },
        setAlarm: async (at: number) => {
          this.rows.written++;
          this.alarmAt = at;
          ring();
        },
        deleteAlarm: async () => void (this.alarmAt = 0),
        deleteAll: async () => {
          this.kv.clear();
          this.db = new DatabaseSync(':memory:');
        },
        sql: {
          exec: (query: string, ...values: (string | number)[]) => {
            const asked = this.db.prepare(query);
            if (/^SELECT/.test(query)) {
              const rows = asked.all(...values);
              this.rows.read += rows.length;
              return Object.assign(rows, { toArray: () => rows });
            }
            const { changes } = asked.run(...values);
            if (/^(INSERT|UPDATE|DELETE)/.test(query)) this.rows.written += Number(changes);
            return [];
          },
        },
      },
    };
    this.object = new Real(ctx as never, this.env as never);
    await ready;
  }

  /** Signed in as `accountId`, if that is given. */
  async phone(hello: ClientMsg, accountId?: string) {
    const socket = new Socket(this);
    if (accountId) socket.serializeAttachment({ id: null, accountId });
    this.sockets.add(socket);
    await socket.say(hello);
    return socket;
  }
}
