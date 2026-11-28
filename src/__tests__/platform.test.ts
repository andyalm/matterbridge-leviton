import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EventEmitter } from 'node:events';

vi.mock('matterbridge', () => import('./helpers/matterbridgeMock.js'));
vi.mock('matterbridge/logger', () => ({}));

import type { IotSwitch } from '../leviton/types.js';

// Fake the two I/O boundaries: the REST client and the push socket

/** The devices Leviton's API currently returns. Tests change this to simulate the cloud. */
let levitonDevices: IotSwitch[];
let listSwitches: ReturnType<typeof vi.fn>;
let updateSwitch: ReturnType<typeof vi.fn>;

class FakeSocket extends EventEmitter {
  started = false;
  stopped = false;
  subscribed: number[] = [];
  start() {
    this.started = true;
  }
  stop() {
    this.stopped = true;
  }
  subscribe(deviceId: number) {
    this.subscribed.push(deviceId);
  }
}
let fakeSocket: FakeSocket;

vi.mock('../leviton/LevitonClient.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../leviton/LevitonClient.js')>()),
  LevitonClient: vi.fn(function () {
    return { listSwitches, updateSwitch };
  }),
}));

vi.mock('../leviton/LevitonSocket.js', () => ({
  LevitonSocket: vi.fn(function () {
    fakeSocket = new FakeSocket();
    return fakeSocket;
  }),
}));

import { LevitonPlatform } from '../platform.js';
import { LevitonAuthError, LevitonClient } from '../leviton/LevitonClient.js';
import { makeLogger, makeSwitch, makeDimmer, type MockEndpoint } from './helpers/testUtils.js';

type BridgedDevice = MockEndpoint & { deviceType: { name: string } };

async function startPlatform(configOverrides: Record<string, unknown> = {}) {
  const log = makeLogger();
  const config = { email: 'me@example.com', password: 'secret', ...configOverrides };
  const platform = new LevitonPlatform({} as never, log, config as never);
  await platform.onStart('test');
  return { platform, log };
}

/** The Matter devices the platform has registered with matterbridge, in order. */
function bridgedDevices(platform: LevitonPlatform): BridgedDevice[] {
  return (platform as unknown as { registeredDevices: BridgedDevice[] }).registeredDevices;
}

/** The names the platform gave its Matter devices. */
function bridgedNames(platform: LevitonPlatform): string[] {
  return bridgedDevices(platform).map(
    (device) => device.createDefaultBridgedDeviceBasicInformationClusterServer.mock.calls[0][0] as string,
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  levitonDevices = [];
  listSwitches = vi.fn(async () => levitonDevices);
  updateSwitch = vi.fn().mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('discovering Leviton devices', () => {
  it('bridges switches and dimmers as the matching Matter device types', async () => {
    levitonDevices = [makeSwitch({ name: 'Kitchen' }), makeDimmer({ name: 'Dining Room' })];
    const { platform } = await startPlatform();

    expect(bridgedNames(platform)).toEqual(['Kitchen', 'Dining Room']);
    expect(bridgedDevices(platform).map((device) => device.deviceType.name)).toEqual(['onOffLight', 'dimmableLight']);
  });

  it('describes each device to Matter by its Leviton serial, vendor and model', async () => {
    levitonDevices = [makeSwitch({ name: 'Kitchen', serial: 'ABC123', model: 'DW15S' })];
    const { platform } = await startPlatform();

    const describeCall = bridgedDevices(platform)[0].createDefaultBridgedDeviceBasicInformationClusterServer;
    expect(describeCall).toHaveBeenCalledWith('Kitchen', 'leviton-ABC123', 0xfff1, 'Leviton', 'DW15S');
  });

  it('reports the initial state of each device to Matter', async () => {
    levitonDevices = [makeDimmer({ power: 'ON', brightness: 100 })];
    const { platform } = await startPlatform();

    const [dimmer] = bridgedDevices(platform);
    expect(dimmer.attributes['onOff.onOff']).toBe(true);
    expect(dimmer.attributes['levelControl.currentLevel']).toBe(254);
  });

  it('leaves out second-generation devices and unsupported models', async () => {
    levitonDevices = [
      makeSwitch({ id: 1, name: 'Old Switch', model: 'DW15S' }),
      makeSwitch({ id: 2, name: 'Matter Dimmer', model: 'D26HD' }),
      makeSwitch({ id: 3, name: 'Fan', model: 'DW4SF' }),
    ];
    const { platform } = await startPlatform();

    expect(bridgedNames(platform)).toEqual(['Old Switch']);
  });

  it('bridges only the devices named in includeDevices, by name or serial', async () => {
    levitonDevices = [
      makeSwitch({ id: 1, name: 'Kitchen', serial: 'S1' }),
      makeSwitch({ id: 2, name: 'Porch', serial: 'S2' }),
      makeSwitch({ id: 3, name: 'Garage', serial: 'S3' }),
    ];
    const { platform } = await startPlatform({ includeDevices: ['Kitchen', 'S3'] });

    expect(bridgedNames(platform)).toEqual(['Kitchen', 'Garage']);
  });

  it('leaves out the devices named in excludeDevices', async () => {
    levitonDevices = [makeSwitch({ id: 1, name: 'Kitchen' }), makeSwitch({ id: 2, name: 'Porch' })];
    const { platform } = await startPlatform({ excludeDevices: ['Porch'] });

    expect(bridgedNames(platform)).toEqual(['Kitchen']);
  });

  it('subscribes to push notifications for each bridged device', async () => {
    levitonDevices = [makeSwitch({ id: 1 }), makeSwitch({ id: 2, model: 'D26HD' })];
    await startPlatform();

    expect(fakeSocket.started).toBe(true);
    expect(fakeSocket.subscribed).toEqual([1]);
  });

  it('picks up a device added to the account later', async () => {
    levitonDevices = [makeSwitch({ id: 1, name: 'Kitchen', serial: 'S1' })];
    const { platform } = await startPlatform();

    levitonDevices.push(makeSwitch({ id: 2, name: 'Porch', serial: 'S2' }));
    await vi.advanceTimersByTimeAsync(60_000);

    expect(bridgedNames(platform)).toEqual(['Kitchen', 'Porch']);
    expect(fakeSocket.subscribed).toEqual([1, 2]);
  });
});

describe('controlling a bridged device', () => {
  it('sends Matter commands to the matching Leviton device', async () => {
    levitonDevices = [makeSwitch({ id: 1 }), makeDimmer({ id: 2 })];
    const { platform } = await startPlatform();

    await bridgedDevices(platform)[1].getCommandHandler('moveToLevelWithOnOff')!({ request: { level: 254 } });

    expect(updateSwitch).toHaveBeenCalledWith(2, { power: 'ON', brightness: 100 });
  });
});

describe('keeping Matter in sync with Leviton', () => {
  it('applies push notifications to the matching device', async () => {
    levitonDevices = [makeSwitch({ id: 1, power: 'OFF' }), makeSwitch({ id: 2, power: 'OFF', serial: 'S2' })];
    const { platform } = await startPlatform();

    fakeSocket.emit('deviceUpdated', 2, { power: 'ON' });
    await vi.advanceTimersByTimeAsync(0);

    const [first, second] = bridgedDevices(platform);
    expect(first.attributes['onOff.onOff']).toBe(false);
    expect(second.attributes['onOff.onOff']).toBe(true);
  });

  it('ignores notifications about devices it does not bridge', async () => {
    levitonDevices = [makeSwitch({ id: 1 })];
    await startPlatform();

    expect(() => fakeSocket.emit('deviceUpdated', 999, { power: 'ON' })).not.toThrow();
  });

  it('catches changes the push notifications missed by polling every minute', async () => {
    levitonDevices = [makeSwitch({ id: 1, power: 'OFF' })];
    const { platform } = await startPlatform();

    levitonDevices = [makeSwitch({ id: 1, power: 'ON' })];
    await vi.advanceTimersByTimeAsync(60_000);

    expect(bridgedDevices(platform)[0].attributes['onOff.onOff']).toBe(true);
  });

  it('re-syncs every device when the socket reconnects', async () => {
    levitonDevices = [makeSwitch({ id: 1, power: 'OFF' })];
    const { platform } = await startPlatform();

    levitonDevices = [makeSwitch({ id: 1, power: 'ON' })];
    fakeSocket.emit('ready');
    await vi.advanceTimersByTimeAsync(0);

    expect(bridgedDevices(platform)[0].attributes['onOff.onOff']).toBe(true);
  });

  it('marks a device unreachable when it loses its connection to Leviton', async () => {
    levitonDevices = [makeSwitch({ id: 1, connected: true })];
    const { platform } = await startPlatform();

    fakeSocket.emit('deviceUpdated', 1, { connected: false });
    await vi.advanceTimersByTimeAsync(0);

    expect(bridgedDevices(platform)[0].attributes['bridgedDeviceBasicInformation.reachable']).toBe(false);
  });
});

describe('when something goes wrong', () => {
  it('does not contact Leviton when the email or password is missing', async () => {
    const { log } = await startPlatform({ password: '' });

    expect(LevitonClient).not.toHaveBeenCalled();
    expect(log.error).toHaveBeenCalledWith(expect.stringContaining('email and password'));
  });

  it('stops all updates when Leviton rejects the credentials', async () => {
    listSwitches.mockRejectedValue(new LevitonAuthError('Leviton rejected the email or password.'));
    const { log } = await startPlatform();

    await vi.advanceTimersByTimeAsync(300_000);

    expect(listSwitches).toHaveBeenCalledTimes(1);
    expect(fakeSocket.started).toBe(false);
    expect(log.error).toHaveBeenCalledWith(expect.stringContaining('rejected the email or password'));
  });

  it('keeps trying when Leviton is unreachable at startup, and bridges devices once it responds', async () => {
    listSwitches.mockRejectedValueOnce(new Error('network down'));
    levitonDevices = [makeSwitch({ name: 'Kitchen' })];
    const { platform } = await startPlatform();
    expect(bridgedNames(platform)).toEqual([]);

    await vi.advanceTimersByTimeAsync(60_000);

    expect(bridgedNames(platform)).toEqual(['Kitchen']);
  });
});

describe('shutting down', () => {
  it('closes the socket and stops polling', async () => {
    levitonDevices = [makeSwitch()];
    const { platform } = await startPlatform();
    const socket = fakeSocket;

    await platform.onShutdown('test');
    await vi.advanceTimersByTimeAsync(300_000);

    expect(socket.stopped).toBe(true);
    expect(listSwitches).toHaveBeenCalledTimes(1);
  });
});
