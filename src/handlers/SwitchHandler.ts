import type { MatterbridgeEndpoint } from 'matterbridge';
import type { AnsiLogger } from 'matterbridge/logger';
import type { LevitonClient } from '../leviton/LevitonClient.js';
import type { IotSwitch, SwitchCommand, SwitchState } from '../leviton/types.js';
import type { DeviceHandler, DeviceHandlerContext } from './DeviceHandler.js';

const STATE_KEYS = ['power', 'brightness', 'connected'] as const;

/**
 * Handler for on/off devices: the in-wall switch, plug-in modules and receptacle.
 *
 * Commands are only sent to Leviton. Matter attributes change when Leviton reports
 * the new state back, so Matter always reflects what the device actually did.
 */
export class SwitchHandler implements DeviceHandler {
  protected readonly endpoint: MatterbridgeEndpoint;
  /** The last state Leviton reported for this device. */
  protected readonly device: IotSwitch;
  protected readonly log: AnsiLogger;
  private readonly client: LevitonClient;

  constructor(ctx: DeviceHandlerContext) {
    this.endpoint = ctx.endpoint;
    this.device = { ...ctx.device };
    this.log = ctx.log;
    this.client = ctx.client;
  }

  addClusters(endpoint: MatterbridgeEndpoint): void {
    endpoint.createDefaultOnOffClusterServer();
  }

  async setup(): Promise<void> {
    this.registerCommandHandlers();
    await this.applyState(this.device);
  }

  async handleUpdate(state: SwitchState): Promise<void> {
    const changes: SwitchState = {};
    for (const key of STATE_KEYS) {
      const value = state[key];
      if (value === undefined || value === this.device[key]) continue;
      Object.assign(changes, { [key]: value });
    }
    if (Object.keys(changes).length === 0) return;

    Object.assign(this.device, changes);
    this.log.debug(`${this.device.name}: Leviton reported ${JSON.stringify(changes)}`);
    await this.applyState(changes);
  }

  protected registerCommandHandlers(): void {
    this.endpoint.addCommandHandler('on', () => this.send({ power: 'ON' }));
    this.endpoint.addCommandHandler('off', () => this.send({ power: 'OFF' }));
    this.endpoint.addCommandHandler('toggle', () => this.send({ power: this.device.power === 'ON' ? 'OFF' : 'ON' }));
  }

  /** Write Leviton state to the Matter attributes. */
  protected async applyState(state: SwitchState): Promise<void> {
    if (state.connected !== undefined) {
      await this.endpoint.setAttribute('bridgedDeviceBasicInformation', 'reachable', state.connected, this.log);
    }
    if (state.power !== undefined) {
      await this.endpoint.setAttribute('onOff', 'onOff', state.power === 'ON', this.log);
    }
  }

  protected async send(command: SwitchCommand): Promise<void> {
    this.log.debug(`${this.device.name}: sending ${JSON.stringify(command)}`);
    await this.client.updateSwitch(this.device.id, command);
  }
}
