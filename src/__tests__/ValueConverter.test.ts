import { describe, it, expect } from 'vitest';
import { levitonBrightnessToMatterLevel, matterLevelToLevitonBrightness } from '../mapper/ValueConverter.js';

describe('converting Leviton brightness to a Matter level', () => {
  it('maps full brightness to the Matter maximum', () => {
    expect(levitonBrightnessToMatterLevel(100)).toBe(254);
  });

  it('maps half brightness to the middle of the Matter range', () => {
    expect(levitonBrightnessToMatterLevel(50)).toBe(127);
  });

  it('never goes below the Matter minimum of 1', () => {
    expect(levitonBrightnessToMatterLevel(0)).toBe(1);
  });

  it('never goes above the Matter maximum', () => {
    expect(levitonBrightnessToMatterLevel(150)).toBe(254);
  });
});

describe('converting a Matter level to Leviton brightness', () => {
  it('maps the Matter maximum to full brightness', () => {
    expect(matterLevelToLevitonBrightness(254)).toBe(100);
  });

  it('maps the middle of the Matter range to half brightness', () => {
    expect(matterLevelToLevitonBrightness(127)).toBe(50);
  });

  it('never goes below 1, the lowest brightness Leviton accepts', () => {
    expect(matterLevelToLevitonBrightness(1)).toBe(1);
  });

  it("stays within the dimmer's configured minimum and maximum", () => {
    expect(matterLevelToLevitonBrightness(1, 10, 90)).toBe(10);
    expect(matterLevelToLevitonBrightness(254, 10, 90)).toBe(90);
  });

  it('round-trips every Leviton brightness value unchanged', () => {
    for (let brightness = 1; brightness <= 100; brightness++) {
      expect(matterLevelToLevitonBrightness(levitonBrightnessToMatterLevel(brightness))).toBe(brightness);
    }
  });
});
