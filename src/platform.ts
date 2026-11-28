import {
  MatterbridgeDynamicPlatform,
  MatterbridgeEndpoint,
  type PlatformConfig,
  type PlatformMatterbridge,
} from 'matterbridge';
import type { AnsiLogger } from 'matterbridge/logger';
import { LevitonAuthError, LevitonClient } from './leviton/LevitonClient.js';
import { LevitonSocket } from './leviton/LevitonSocket.js';
import type { IotSwitch, SwitchState } from './leviton/types.js';
import { mapModel } from './mapper/DeviceMapper.js';
import type { DeviceHandler } from './handlers/DeviceHandler.js';
import { createHandler } from './handlers/handlerRegistry.js';

/** Push notifications are the main source of updates. Polling catches anything they miss. */
const POLL_INTERVAL_MS = 60_000;
/** Matter test vendor id. Leviton's bridged devices have no vendor id of their own here. */
const VENDOR_ID = 0xfff1;

interface DeviceRegistration {
  endpoint: MatterbridgeEndpoint;
  handler: DeviceHandler;
}

export class LevitonPlatform extends MatterbridgeDynamicPlatform {
  private client: LevitonClient | null = null;
  private socket: LevitonSocket | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private refreshing = false;
  /** Registered devices by Leviton device id. */
  private devices = new Map<number, DeviceRegistration>();
  /** Leviton device ids already reported as not bridged, so each is only logged once. */
  private skippedDeviceIds = new Set<number>();

  constructor(matterbridge: PlatformMatterbridge, log: AnsiLogger, config: PlatformConfig) {
    super(matterbridge, log, config);
    this.log.info('Leviton Platform created');
  }

  override async onStart(reason?: string): Promise<void> {
    this.log.info(`Starting Leviton Platform (reason: ${reason ?? 'none'})`);

    const email = this.config.email as string | undefined;
    const password = this.config.password as string | undefined;
    if (!email || !password) {
      this.log.error('The My Leviton email and password must be set in the plugin configuration.');
      return;
    }

    this.client = new LevitonClient(email, password, this.log);
    this.socket = new LevitonSocket(this.client, this.log);
    this.socket.on('deviceUpdated', (deviceId, state) => this.onDeviceUpdated(deviceId, state));
    this.socket.on('ready', () => void this.refresh());

    if (await this.refresh()) {
      this.socket.start();
      this.pollTimer = setInterval(() => void this.refresh(), POLL_INTERVAL_MS);
    }
  }

  override async onShutdown(reason?: string): Promise<void> {
    this.log.info(`Shutting down Leviton Platform (reason: ${reason ?? 'none'})`);
    this.stopUpdates();
    this.client = null;
    this.devices.clear();
  }

  /**
   * Fetches every device from Leviton, registers new ones and syncs the state of known ones.
   * Returns false when Leviton rejected the credentials, which means updates must stop.
   */
  private async refresh(): Promise<boolean> {
    if (!this.client) return false;
    // A poll and a socket reconnect can ask at the same time; one fetch serves both
    if (this.refreshing) return true;
    this.refreshing = true;
    try {
      for (const device of await this.client.listSwitches()) {
        const registration = this.devices.get(device.id);
        if (registration) {
          await registration.handler.handleUpdate(device);
        } else {
          await this.registerSwitch(device);
        }
      }
    } catch (err) {
      this.log.error(`Failed to fetch devices from My Leviton: ${(err as Error).message}`);
      if (err instanceof LevitonAuthError) {
        this.log.error('Fix the plugin configuration and restart the plugin.');
        this.stopUpdates();
        return false;
      }
    } finally {
      this.refreshing = false;
    }
    return true;
  }

  private stopUpdates(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    this.socket?.stop();
    this.socket = null;
  }

  private async registerSwitch(device: IotSwitch): Promise<void> {
    const skipReason = this.getSkipReason(device);
    if (skipReason) {
      if (!this.skippedDeviceIds.has(device.id)) {
        this.skippedDeviceIds.add(device.id);
        this.log.info(`Skipping ${device.name} (${device.model}): ${skipReason}`);
      }
      return;
    }

    const deviceType = mapModel(device.model)!;
    const serialNumber = `leviton-${device.serial ?? device.id}`;
    const uniqueId = serialNumber;

    if (this.getDeviceByUniqueId(uniqueId)) {
      this.log.debug(`Device ${uniqueId} already registered, skipping`);
      return;
    }

    const endpoint = new MatterbridgeEndpoint(deviceType, { id: uniqueId }, this.config.debug as boolean);
    endpoint.createDefaultBridgedDeviceBasicInformationClusterServer(
      device.name,
      serialNumber,
      VENDOR_ID,
      'Leviton',
      device.model,
    );

    const handler = createHandler(deviceType, { endpoint, device, log: this.log, client: this.client! });
    handler.addClusters(endpoint);

    // Register with matterbridge BEFORE setting initial state (endpoint must be active)
    await this.registerDevice(endpoint);
    await handler.setup();

    this.devices.set(device.id, { endpoint, handler });
    this.socket?.subscribe(device.id);
    this.log.info(`Registered: ${device.name} (${device.model} as ${deviceType.name}) [${uniqueId}]`);
  }

  /** Returns why a device should not be bridged, or undefined if it should be. */
  private getSkipReason(device: IotSwitch): string | undefined {
    if (!mapModel(device.model)) return 'not a supported first-generation Decora Wi-Fi model';

    const includeDevices = (this.config.includeDevices as string[] | undefined) ?? [];
    const excludeDevices = (this.config.excludeDevices as string[] | undefined) ?? [];
    const matches = (list: string[]) => list.includes(device.name) || (!!device.serial && list.includes(device.serial));

    if (includeDevices.length > 0 && !matches(includeDevices)) return 'not in includeDevices';
    if (matches(excludeDevices)) return 'listed in excludeDevices';
    return undefined;
  }

  private onDeviceUpdated(deviceId: number, state: SwitchState): void {
    const registration = this.devices.get(deviceId);
    if (!registration) return;

    registration.handler.handleUpdate(state).catch((err) => {
      this.log.error(`Error handling update for device ${deviceId}: ${(err as Error).message}`);
    });
  }
}
