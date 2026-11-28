const MATTER_MAX_LEVEL = 254;
const LEVITON_MAX_BRIGHTNESS = 100;

/** Convert Leviton brightness (1-100) to Matter level (1-254). Matter's minimum level is 1. */
export function levitonBrightnessToMatterLevel(brightness: number): number {
  const level = Math.round((brightness / LEVITON_MAX_BRIGHTNESS) * MATTER_MAX_LEVEL);
  return clamp(level, 1, MATTER_MAX_LEVEL);
}

/**
 * Convert Matter level (1-254) to Leviton brightness, kept within the dimmer's
 * configured range (`minLevel`..`maxLevel`, at most 1-100).
 */
export function matterLevelToLevitonBrightness(level: number, minLevel = 1, maxLevel = LEVITON_MAX_BRIGHTNESS): number {
  const brightness = Math.round((level / MATTER_MAX_LEVEL) * LEVITON_MAX_BRIGHTNESS);
  return clamp(brightness, Math.max(minLevel, 1), Math.min(maxLevel, LEVITON_MAX_BRIGHTNESS));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
