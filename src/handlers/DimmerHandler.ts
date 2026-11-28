import type { MatterbridgeEndpoint } from 'matterbridge';
import type { SwitchState } from '../leviton/types.js';
import { levitonBrightnessToMatterLevel, matterLevelToLevitonBrightness } from '../mapper/ValueConverter.js';
import { SwitchHandler } from './SwitchHandler.js';

/** Handler for dimmers: on/off plus brightness. */
export class DimmerHandler extends SwitchHandler {
  override addClusters(endpoint: MatterbridgeEndpoint): void {
    super.addClusters(endpoint);
    endpoint.createDefaultLevelControlClusterServer();
  }

  protected override registerCommandHandlers(): void {
    super.registerCommandHandlers();

    // Changes brightness without changing whether the light is on
    this.endpoint.addCommandHandler('moveToLevel', async (data) => {
      await this.send({ brightness: this.toBrightness(data.request.level) });
    });

    // Power and brightness go in one request. Sent separately, Leviton dimmers
    // can turn back on after being switched off.
    this.endpoint.addCommandHandler('moveToLevelWithOnOff', async (data) => {
      const level = data.request.level;
      await this.send(level <= 0 ? { power: 'OFF' } : { power: 'ON', brightness: this.toBrightness(level) });
    });
  }

  protected override async applyState(state: SwitchState): Promise<void> {
    await super.applyState(state);
    if (state.brightness !== undefined) {
      const level = levitonBrightnessToMatterLevel(state.brightness);
      await this.endpoint.setAttribute('levelControl', 'currentLevel', level, this.log);
    }
  }

  private toBrightness(matterLevel: number): number {
    return matterLevelToLevitonBrightness(matterLevel, this.device.minLevel, this.device.maxLevel);
  }
}
