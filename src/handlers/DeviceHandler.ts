import type { MatterbridgeEndpoint } from 'matterbridge';
import type { AnsiLogger } from 'matterbridge/logger';
import type { LevitonClient } from '../leviton/LevitonClient.js';
import type { IotSwitch, SwitchState } from '../leviton/types.js';

export interface DeviceHandlerContext {
  endpoint: MatterbridgeEndpoint;
  device: IotSwitch;
  log: AnsiLogger;
  client: LevitonClient;
}

export interface DeviceHandler {
  /** Add Matter clusters to the endpoint (called before endpoint registration). */
  addClusters(endpoint: MatterbridgeEndpoint): void;

  /** Register command handlers and set initial state (called after endpoint registration). */
  setup(): Promise<void>;

  /** Push a state change reported by Leviton to Matter. */
  handleUpdate(state: SwitchState): Promise<void>;
}
