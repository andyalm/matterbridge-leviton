import { dimmableLight, onOffLight, onOffPlugInUnit, type DeviceTypeDefinition } from 'matterbridge';

/**
 * First-generation Decora Smart Wi-Fi models this plugin bridges, and the Matter
 * device type each one becomes. Anything not listed is ignored: second-generation
 * devices speak Matter natively, and the fan and scene controllers are not supported.
 */
const DEVICE_TYPES_BY_MODEL: Record<string, DeviceTypeDefinition> = {
  // In-wall dimmers
  DW6HD: dimmableLight,
  DW1KD: dimmableLight,
  DWVAA: dimmableLight,
  // Plug-in dimmer
  DW3HL: dimmableLight,
  // In-wall switch
  DW15S: onOffLight,
  // Plug-in modules and receptacle
  DW15P: onOffPlugInUnit,
  DW15A: onOffPlugInUnit,
  DW15R: onOffPlugInUnit,
};

/** Returns the Matter device type for a Leviton model, or undefined if the model is not supported. */
export function mapModel(model: string): DeviceTypeDefinition | undefined {
  // The API can report a model with a revision suffix, e.g. "DW6HD-1BZ"
  const baseModel = model.trim().toUpperCase().split('-')[0];
  return DEVICE_TYPES_BY_MODEL[baseModel];
}
