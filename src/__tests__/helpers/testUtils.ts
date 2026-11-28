import { vi } from 'vitest';
import type { AnsiLogger } from 'matterbridge/logger';
import type { IotSwitch } from '../../leviton/types.js';

type CommandHandler = (...args: unknown[]) => Promise<void>;

// ── Mock Matterbridge endpoint ──────────────────────────────────────────────

export interface MockEndpoint {
  createDefaultOnOffClusterServer: ReturnType<typeof vi.fn>;
  createDefaultLevelControlClusterServer: ReturnType<typeof vi.fn>;
  createDefaultBridgedDeviceBasicInformationClusterServer: ReturnType<typeof vi.fn>;
  addCommandHandler: ReturnType<typeof vi.fn>;
  setAttribute: ReturnType<typeof vi.fn>;
  getAttribute: ReturnType<typeof vi.fn>;
  /** Retrieve a registered command handler by name. */
  getCommandHandler(name: string): CommandHandler | undefined;
  /** All attributes set via setAttribute, keyed by "cluster.attribute". */
  attributes: Record<string, unknown>;
}

export function makeMockEndpoint(): MockEndpoint {
  const attributes: Record<string, unknown> = {};
  const commandHandlers: Record<string, CommandHandler> = {};

  return {
    createDefaultOnOffClusterServer: vi.fn(),
    createDefaultLevelControlClusterServer: vi.fn(),
    createDefaultBridgedDeviceBasicInformationClusterServer: vi.fn(),
    addCommandHandler: vi.fn((name: string, handler: CommandHandler) => {
      commandHandlers[name] = handler;
    }),
    setAttribute: vi.fn(async (cluster: string, attribute: string, value: unknown) => {
      attributes[`${cluster}.${attribute}`] = value;
      return true;
    }),
    getAttribute: vi.fn((cluster: string, attribute: string) => attributes[`${cluster}.${attribute}`]),
    getCommandHandler: (name: string) => commandHandlers[name],
    attributes,
  };
}

// ── Mock LevitonClient ──────────────────────────────────────────────────────

export interface MockClient {
  updateSwitch: ReturnType<typeof vi.fn>;
}

export function makeMockClient(): MockClient {
  return {
    updateSwitch: vi.fn().mockResolvedValue(undefined),
  };
}

// ── Mock Logger ─────────────────────────────────────────────────────────────

export function makeLogger(): AnsiLogger {
  return {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    notice: vi.fn(),
    fatal: vi.fn(),
    log: vi.fn(),
  } as unknown as AnsiLogger;
}

// ── Leviton device builder ──────────────────────────────────────────────────

/** Build a Leviton device record. Defaults to a connected DW15S switch that is off. */
export function makeSwitch(overrides: Partial<IotSwitch> = {}): IotSwitch {
  return {
    id: 101,
    name: 'Kitchen',
    model: 'DW15S',
    serial: 'SERIAL101',
    power: 'OFF',
    connected: true,
    ...overrides,
  };
}

/** Build a Leviton dimmer record. Defaults to a DW6HD at 50% that is on. */
export function makeDimmer(overrides: Partial<IotSwitch> = {}): IotSwitch {
  return makeSwitch({
    id: 202,
    name: 'Dining Room',
    model: 'DW6HD',
    serial: 'SERIAL202',
    power: 'ON',
    brightness: 50,
    minLevel: 1,
    maxLevel: 100,
    ...overrides,
  });
}
