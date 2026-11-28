import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EventEmitter } from 'node:events';

vi.mock('matterbridge/logger', () => ({}));

/** Every WebSocket the code under test has opened, oldest first. */
const sockets: MockWebSocket[] = [];

class MockWebSocket extends EventEmitter {
  sent: Record<string, unknown>[] = [];
  terminated = false;
  ping = vi.fn();

  constructor(
    public url: string,
    public options: { origin?: string },
  ) {
    super();
    sockets.push(this);
  }

  send(data: string) {
    this.sent.push(JSON.parse(data));
  }

  terminate() {
    this.terminated = true;
  }

  /** Simulate Leviton sending a message. */
  receive(message: Record<string, unknown>) {
    this.emit('message', Buffer.from(JSON.stringify(message)));
  }
}

vi.mock('ws', () => ({ default: MockWebSocket }));

const { LevitonSocket } = await import('../leviton/LevitonSocket.js');
const { LevitonAuthError } = await import('../leviton/LevitonClient.js');
import { makeLogger } from './helpers/testUtils.js';

const SESSION = { id: 'token-1', userId: 'user-1' };
const FRESH_SESSION = { id: 'token-2', userId: 'user-1' };

function makeFakeClient() {
  return {
    getSession: vi.fn().mockResolvedValue(SESSION),
    refreshSession: vi.fn().mockResolvedValue(FRESH_SESSION),
  };
}

/** Start a socket and let it reach the point where the WebSocket has been opened. */
async function startSocket(client = makeFakeClient()) {
  const socket = new LevitonSocket(client as never, makeLogger());
  socket.start();
  await vi.advanceTimersByTimeAsync(0);
  return { socket, client };
}

/** Run Leviton's challenge / ready handshake on the most recent WebSocket. */
function completeHandshake() {
  const ws = sockets.at(-1)!;
  ws.emit('open');
  ws.receive({ type: 'challenge' });
  ws.receive({ type: 'status', status: 'ready', connectionId: 'abc' });
  return ws;
}

const subscriptionsSentOn = (ws: MockWebSocket) =>
  ws.sent
    .filter((message) => message.type === 'subscribe')
    .map((message) => (message.subscription as { modelId: number }).modelId);

beforeEach(() => {
  sockets.length = 0;
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('connecting to the My Leviton socket', () => {
  it('connects to the Leviton socket URL with the origin Leviton expects', async () => {
    await startSocket();
    expect(sockets[0].url).toBe('wss://my.leviton.com/socket/websocket');
    expect(sockets[0].options.origin).toBe('https://my.leviton.com');
  });

  it('answers the challenge with the whole login session', async () => {
    await startSocket();
    sockets[0].receive({ type: 'challenge' });
    expect(sockets[0].sent).toEqual([{ token: SESSION }]);
  });

  it('subscribes to each device once Leviton reports the socket ready', async () => {
    const { socket } = await startSocket();
    socket.subscribe(101);
    socket.subscribe(202);
    expect(subscriptionsSentOn(sockets[0])).toEqual([]);

    const ws = completeHandshake();
    expect(ws.sent).toContainEqual({ type: 'subscribe', subscription: { modelName: 'IotSwitch', modelId: 101 } });
    expect(subscriptionsSentOn(ws)).toEqual([101, 202]);
  });

  it('subscribes immediately to a device added after the socket is ready', async () => {
    const { socket } = await startSocket();
    const ws = completeHandshake();
    socket.subscribe(303);
    expect(subscriptionsSentOn(ws)).toEqual([303]);
  });

  it('announces when it is ready', async () => {
    const { socket } = await startSocket();
    const onReady = vi.fn();
    socket.on('ready', onReady);
    completeHandshake();
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it('pings every 30 seconds to keep the connection alive', async () => {
    await startSocket();
    const ws = completeHandshake();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(ws.ping).toHaveBeenCalledTimes(2);
  });
});

describe('receiving push notifications', () => {
  it('reports the device and its new state', async () => {
    const { socket } = await startSocket();
    const onUpdate = vi.fn();
    socket.on('deviceUpdated', onUpdate);
    const ws = completeHandshake();

    ws.receive({ type: 'notification', notification: { modelId: 101, data: { power: 'ON', brightness: 55 } } });

    expect(onUpdate).toHaveBeenCalledWith(101, { power: 'ON', brightness: 55 });
  });

  it('ignores messages that are not valid JSON', async () => {
    const { socket } = await startSocket();
    const onUpdate = vi.fn();
    socket.on('deviceUpdated', onUpdate);
    completeHandshake();

    expect(() => sockets[0].emit('message', Buffer.from('not json'))).not.toThrow();
    expect(onUpdate).not.toHaveBeenCalled();
  });
});

describe('when the connection drops', () => {
  it('reconnects and subscribes to the same devices again', async () => {
    const { socket } = await startSocket();
    socket.subscribe(101);
    completeHandshake();

    sockets[0].emit('close', 1006);
    await vi.advanceTimersByTimeAsync(1000);

    expect(sockets).toHaveLength(2);
    expect(subscriptionsSentOn(completeHandshake())).toEqual([101]);
  });

  it('waits longer after each failed attempt, up to a minute', async () => {
    await startSocket();

    // Attempts 1..7 wait 1s, 2s, 4s, 8s, 16s, 32s and then 60s
    for (const delay of [1000, 2000, 4000, 8000, 16_000, 32_000, 60_000]) {
      const before = sockets.length;
      sockets.at(-1)!.emit('close', 1006);
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(sockets).toHaveLength(before);
      await vi.advanceTimersByTimeAsync(1);
      expect(sockets).toHaveLength(before + 1);
    }
  });

  it('keeps going when Leviton refuses the connection with an error', async () => {
    await startSocket();
    sockets[0].emit('error', new Error('Unexpected server response: 502'));
    sockets[0].emit('close', 1006);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sockets).toHaveLength(2);
  });

  it('logs in again before reconnecting when Leviton rejects the session', async () => {
    const { client } = await startSocket();
    completeHandshake();

    sockets[0].emit('close', 1008);
    await vi.advanceTimersByTimeAsync(1000);

    expect(client.refreshSession).toHaveBeenCalledTimes(1);
    sockets[1].receive({ type: 'challenge' });
    expect(sockets[1].sent).toEqual([{ token: FRESH_SESSION }]);
  });

  it('stops trying when Leviton rejects the account credentials', async () => {
    const client = makeFakeClient();
    client.getSession.mockRejectedValue(new LevitonAuthError('Leviton rejected the email or password.'));
    await startSocket(client);

    await vi.advanceTimersByTimeAsync(120_000);

    expect(sockets).toHaveLength(0);
    expect(client.getSession).toHaveBeenCalledTimes(1);
  });

  it('retries when the login fails for a temporary reason', async () => {
    const client = makeFakeClient();
    client.getSession.mockRejectedValueOnce(new Error('network down'));
    await startSocket(client);
    expect(sockets).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1000);
    expect(sockets).toHaveLength(1);
  });
});

describe('stopping the socket', () => {
  it('closes the connection and does not reconnect', async () => {
    const { socket } = await startSocket();
    const ws = completeHandshake();

    socket.stop();
    await vi.advanceTimersByTimeAsync(120_000);

    expect(ws.terminated).toBe(true);
    expect(ws.ping).not.toHaveBeenCalled();
    expect(sockets).toHaveLength(1);
  });

  it('cancels a reconnect that was already scheduled', async () => {
    const { socket } = await startSocket();
    sockets[0].emit('close', 1006);

    socket.stop();
    await vi.advanceTimersByTimeAsync(120_000);

    expect(sockets).toHaveLength(1);
  });
});
