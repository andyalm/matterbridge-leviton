import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('matterbridge', () => import('../helpers/matterbridgeMock.js'));
vi.mock('matterbridge/logger', () => ({}));

import { onOffLight, dimmableLight, type DeviceTypeDefinition } from 'matterbridge';
import { createHandler } from '../../handlers/handlerRegistry.js';
import type { IotSwitch } from '../../leviton/types.js';
import {
  makeMockEndpoint,
  makeMockClient,
  makeLogger,
  makeSwitch,
  makeDimmer,
  type MockEndpoint,
  type MockClient,
} from '../helpers/testUtils.js';

let endpoint: MockEndpoint;
let client: MockClient;

async function createDevice(deviceType: DeviceTypeDefinition, device: IotSwitch) {
  const handler = createHandler(deviceType, {
    endpoint: endpoint as never,
    device,
    log: makeLogger(),
    client: client as never,
  });
  handler.addClusters(endpoint as never);
  await handler.setup();
  return handler;
}

function sendCommand(name: string, request: Record<string, unknown> = {}) {
  return endpoint.getCommandHandler(name)!({ request });
}

beforeEach(() => {
  endpoint = makeMockEndpoint();
  client = makeMockClient();
});

describe('on/off switches', () => {
  const createSwitch = (overrides: Partial<IotSwitch> = {}) => createDevice(onOffLight, makeSwitch(overrides));

  describe('when first discovered', () => {
    it('reports the current on/off state to Matter', async () => {
      await createSwitch({ power: 'ON' });
      expect(endpoint.attributes['onOff.onOff']).toBe(true);
    });

    it('reports a device that has lost its cloud connection as unreachable', async () => {
      await createSwitch({ connected: false });
      expect(endpoint.attributes['bridgedDeviceBasicInformation.reachable']).toBe(false);
    });

    it('does not expose brightness control', async () => {
      await createSwitch();
      expect(endpoint.createDefaultLevelControlClusterServer).not.toHaveBeenCalled();
      expect(endpoint.getCommandHandler('moveToLevel')).toBeUndefined();
    });
  });

  describe('when a Matter controller sends a command', () => {
    it('turns the switch on', async () => {
      await createSwitch({ id: 7 });
      await sendCommand('on');
      expect(client.updateSwitch).toHaveBeenCalledWith(7, { power: 'ON' });
    });

    it('turns the switch off', async () => {
      await createSwitch({ id: 7, power: 'ON' });
      await sendCommand('off');
      expect(client.updateSwitch).toHaveBeenCalledWith(7, { power: 'OFF' });
    });

    it('toggles a switch that is off to on', async () => {
      await createSwitch({ id: 7, power: 'OFF' });
      await sendCommand('toggle');
      expect(client.updateSwitch).toHaveBeenCalledWith(7, { power: 'ON' });
    });

    it('toggles based on the latest state Leviton reported', async () => {
      const handler = await createSwitch({ id: 7, power: 'OFF' });
      await handler.handleUpdate({ power: 'ON' });
      await sendCommand('toggle');
      expect(client.updateSwitch).toHaveBeenCalledWith(7, { power: 'OFF' });
    });

    it('waits for Leviton to confirm before changing the Matter state', async () => {
      await createSwitch({ power: 'OFF' });
      await sendCommand('on');
      expect(endpoint.attributes['onOff.onOff']).toBe(false);
    });
  });

  describe('when Leviton reports a change', () => {
    it('updates the on/off state in Matter', async () => {
      const handler = await createSwitch({ power: 'OFF' });
      await handler.handleUpdate({ power: 'ON' });
      expect(endpoint.attributes['onOff.onOff']).toBe(true);
    });

    it('marks the device unreachable when it disconnects, and reachable when it returns', async () => {
      const handler = await createSwitch();
      await handler.handleUpdate({ connected: false });
      expect(endpoint.attributes['bridgedDeviceBasicInformation.reachable']).toBe(false);
      await handler.handleUpdate({ connected: true });
      expect(endpoint.attributes['bridgedDeviceBasicInformation.reachable']).toBe(true);
    });

    it('does not touch Matter when nothing actually changed', async () => {
      const handler = await createSwitch({ power: 'ON' });
      endpoint.setAttribute.mockClear();
      await handler.handleUpdate({ power: 'ON', connected: true });
      expect(endpoint.setAttribute).not.toHaveBeenCalled();
    });
  });
});

describe('dimmers', () => {
  const createDimmer = (overrides: Partial<IotSwitch> = {}) => createDevice(dimmableLight, makeDimmer(overrides));

  describe('when first discovered', () => {
    it('reports on/off state and brightness to Matter', async () => {
      await createDimmer({ power: 'ON', brightness: 100 });
      expect(endpoint.attributes['onOff.onOff']).toBe(true);
      expect(endpoint.attributes['levelControl.currentLevel']).toBe(254);
    });
  });

  describe('when a Matter controller sends a command', () => {
    it('turns on and sets brightness in a single request', async () => {
      await createDimmer({ id: 9, power: 'OFF' });
      await sendCommand('moveToLevelWithOnOff', { level: 127 });
      expect(client.updateSwitch).toHaveBeenCalledTimes(1);
      expect(client.updateSwitch).toHaveBeenCalledWith(9, { power: 'ON', brightness: 50 });
    });

    it('turns off when dimmed all the way down', async () => {
      await createDimmer({ id: 9 });
      await sendCommand('moveToLevelWithOnOff', { level: 0 });
      expect(client.updateSwitch).toHaveBeenCalledWith(9, { power: 'OFF' });
    });

    it('changes brightness without turning on for a plain level change', async () => {
      await createDimmer({ id: 9, power: 'OFF' });
      await sendCommand('moveToLevel', { level: 254 });
      expect(client.updateSwitch).toHaveBeenCalledWith(9, { brightness: 100 });
    });

    it("keeps brightness within the dimmer's configured range", async () => {
      await createDimmer({ id: 9, minLevel: 20, maxLevel: 80 });
      await sendCommand('moveToLevelWithOnOff', { level: 254 });
      expect(client.updateSwitch).toHaveBeenCalledWith(9, { power: 'ON', brightness: 80 });
      await sendCommand('moveToLevelWithOnOff', { level: 3 });
      expect(client.updateSwitch).toHaveBeenLastCalledWith(9, { power: 'ON', brightness: 20 });
    });

    it('still supports plain on and off', async () => {
      await createDimmer({ id: 9 });
      await sendCommand('off');
      expect(client.updateSwitch).toHaveBeenCalledWith(9, { power: 'OFF' });
    });
  });

  describe('when Leviton reports a change', () => {
    it('updates brightness in Matter', async () => {
      const handler = await createDimmer({ brightness: 50 });
      await handler.handleUpdate({ brightness: 25 });
      expect(endpoint.attributes['levelControl.currentLevel']).toBe(64);
    });

    it('keeps the last brightness when the dimmer is turned off', async () => {
      const handler = await createDimmer({ power: 'ON', brightness: 50 });
      await handler.handleUpdate({ power: 'OFF' });
      expect(endpoint.attributes['onOff.onOff']).toBe(false);
      expect(endpoint.attributes['levelControl.currentLevel']).toBe(127);
    });
  });
});
