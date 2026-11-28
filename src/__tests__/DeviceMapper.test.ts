import { describe, it, expect, vi } from 'vitest';

vi.mock('matterbridge', () => import('./helpers/matterbridgeMock.js'));

import { dimmableLight, onOffLight, onOffPlugInUnit } from 'matterbridge';
import { mapModel } from '../mapper/DeviceMapper.js';

describe('mapping Leviton models to Matter device types', () => {
  it.each(['DW6HD', 'DW1KD', 'DWVAA', 'DW3HL'])('bridges the %s dimmer as a dimmable light', (model) => {
    expect(mapModel(model)).toBe(dimmableLight);
  });

  it('bridges the DW15S in-wall switch as an on/off light', () => {
    expect(mapModel('DW15S')).toBe(onOffLight);
  });

  it.each(['DW15P', 'DW15A', 'DW15R'])('bridges the %s as a plug-in unit', (model) => {
    expect(mapModel(model)).toBe(onOffPlugInUnit);
  });

  it('recognises a model reported with a revision suffix or in lower case', () => {
    expect(mapModel('DW6HD-1BZ')).toBe(dimmableLight);
    expect(mapModel('dw15s')).toBe(onOffLight);
  });

  it.each(['D26HD', 'D215S', 'D215P'])('ignores the second-generation %s, which speaks Matter natively', (model) => {
    expect(mapModel(model)).toBeUndefined();
  });

  it.each(['DW4SF', 'DW4BC'])('ignores the unsupported %s fan and scene controllers', (model) => {
    expect(mapModel(model)).toBeUndefined();
  });
});
