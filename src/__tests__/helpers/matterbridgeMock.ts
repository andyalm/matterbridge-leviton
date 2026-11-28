/**
 * Mock for the 'matterbridge' module.
 *
 * Provides fake device type definitions and a stub MatterbridgeDynamicPlatform
 * so handler/platform tests can run without the real matterbridge installed.
 */
import { vi } from 'vitest';
import { makeMockEndpoint } from './testUtils.js';

// Device type definitions — simple objects with a name property
export const onOffLight = { name: 'onOffLight', code: 0x0100 };
export const onOffPlugInUnit = { name: 'onOffPlugInUnit', code: 0x010a };
export const dimmableLight = { name: 'dimmableLight', code: 0x0101 };

// Stub MatterbridgeEndpoint constructor — returns a mock endpoint that remembers its device type
export const MatterbridgeEndpoint = vi.fn(function (deviceType: unknown) {
  return { ...makeMockEndpoint(), deviceType };
});

// Stub MatterbridgeDynamicPlatform base class
export class MatterbridgeDynamicPlatform {
  log: unknown;
  config: unknown;
  registeredDevices: unknown[] = [];

  constructor(matterbridge: unknown, log: unknown, config: unknown) {
    this.log = log;
    this.config = config;
  }

  async registerDevice(endpoint: unknown): Promise<void> {
    this.registeredDevices.push(endpoint);
  }
  async unregisterDevice(_endpoint: unknown): Promise<void> {}
  getDeviceByUniqueId(_id: string): unknown {
    return undefined;
  }
}
