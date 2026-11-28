import { dimmableLight, onOffLight, onOffPlugInUnit, type DeviceTypeDefinition } from 'matterbridge';
import type { DeviceHandler, DeviceHandlerContext } from './DeviceHandler.js';
import { DimmerHandler } from './DimmerHandler.js';
import { SwitchHandler } from './SwitchHandler.js';

type HandlerFactory = (ctx: DeviceHandlerContext) => DeviceHandler;

const registry = new Map<DeviceTypeDefinition, HandlerFactory>();

registry.set(onOffLight, (ctx) => new SwitchHandler(ctx));
registry.set(onOffPlugInUnit, (ctx) => new SwitchHandler(ctx));
registry.set(dimmableLight, (ctx) => new DimmerHandler(ctx));

export function createHandler(deviceType: DeviceTypeDefinition, ctx: DeviceHandlerContext): DeviceHandler {
  const factory = registry.get(deviceType);
  if (!factory) {
    throw new Error(`No handler registered for device type: ${deviceType.name}`);
  }
  return factory(ctx);
}
