import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import type { AnsiLogger } from 'matterbridge/logger';
import { LevitonAuthError, type LevitonClient } from './LevitonClient.js';
import type { LoginResponse, SocketMessage, SwitchState } from './types.js';

const SOCKET_URL = 'wss://my.leviton.com/socket/websocket';
const SOCKET_ORIGIN = 'https://my.leviton.com';
const PING_INTERVAL_MS = 30_000;
const MAX_RECONNECT_DELAY_MS = 60_000;
/** Close code Leviton uses when it rejects the session token. */
const CLOSE_CODE_AUTH_REJECTED = 1008;

export interface LevitonSocketEvents {
  /** The socket is authenticated and subscribed. Fires again after every reconnect. */
  ready: [];
  deviceUpdated: [deviceId: number, state: SwitchState];
}

// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging
export interface LevitonSocket {
  on<K extends keyof LevitonSocketEvents>(event: K, listener: (...args: LevitonSocketEvents[K]) => void): this;
  emit<K extends keyof LevitonSocketEvents>(event: K, ...args: LevitonSocketEvents[K]): boolean;
}

/** Receives push notifications about device state changes from the My Leviton cloud. */
// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging
export class LevitonSocket extends EventEmitter {
  private ws: WebSocket | null = null;
  private ready = false;
  private stopped = true;
  private needsFreshLogin = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private readonly deviceIds = new Set<number>();

  constructor(
    private readonly client: LevitonClient,
    private readonly log: AnsiLogger,
  ) {
    super();
  }

  /** Opens the socket and keeps it open, reconnecting as needed, until `stop()` is called. */
  start(): void {
    this.stopped = false;
    void this.open();
  }

  stop(): void {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.stopPinging();
    this.ready = false;

    if (this.ws) {
      this.ws.removeAllListeners();
      // terminate() can emit 'error' while the socket is still connecting
      this.ws.on('error', () => {});
      this.ws.terminate();
      this.ws = null;
    }
  }

  /** Asks for push notifications about a device, now and after every reconnect. */
  subscribe(deviceId: number): void {
    this.deviceIds.add(deviceId);
    if (this.ready) this.sendSubscribe(deviceId);
  }

  private async open(): Promise<void> {
    let session: LoginResponse;
    try {
      session = this.needsFreshLogin ? await this.client.refreshSession() : await this.client.getSession();
      this.needsFreshLogin = false;
    } catch (err) {
      this.log.error(`Cannot open the My Leviton socket: ${(err as Error).message}`);
      if (!(err instanceof LevitonAuthError)) this.scheduleReconnect();
      return;
    }
    if (this.stopped) return;

    this.log.debug(`Connecting to ${SOCKET_URL}`);
    const ws = new WebSocket(SOCKET_URL, { origin: SOCKET_ORIGIN });
    this.ws = ws;

    ws.on('open', () => {
      this.pingTimer = setInterval(() => ws.ping(), PING_INTERVAL_MS);
    });
    ws.on('message', (data: WebSocket.RawData) => this.handleMessage(data.toString(), session));
    ws.on('error', (err: Error) => this.log.warn(`My Leviton socket error: ${err.message}`));
    ws.on('close', (code: number) => {
      this.log.warn(`My Leviton socket closed (code ${code})`);
      this.ready = false;
      this.stopPinging();
      if (code === CLOSE_CODE_AUTH_REJECTED) this.needsFreshLogin = true;
      this.scheduleReconnect();
    });
  }

  private handleMessage(text: string, session: LoginResponse): void {
    let message: SocketMessage;
    try {
      message = JSON.parse(text) as SocketMessage;
    } catch {
      this.log.debug(`Ignoring unparseable socket message: ${text}`);
      return;
    }

    if (message.type === 'challenge') {
      this.ws?.send(JSON.stringify({ token: session }));
    } else if (message.type === 'status' && message.status === 'ready') {
      this.log.info('My Leviton socket ready');
      this.ready = true;
      this.reconnectAttempts = 0;
      for (const deviceId of this.deviceIds) this.sendSubscribe(deviceId);
      this.emit('ready');
    } else if (message.type === 'notification') {
      this.emit('deviceUpdated', message.notification.modelId, message.notification.data ?? {});
    }
  }

  private sendSubscribe(deviceId: number): void {
    this.ws?.send(JSON.stringify({ type: 'subscribe', subscription: { modelName: 'IotSwitch', modelId: deviceId } }));
  }

  private stopPinging(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer) return;

    const delay = Math.min(1000 * 2 ** this.reconnectAttempts, MAX_RECONNECT_DELAY_MS);
    this.reconnectAttempts++;
    this.log.info(`Reconnecting to the My Leviton socket in ${delay}ms (attempt ${this.reconnectAttempts})`);

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.open();
    }, delay);
  }
}
