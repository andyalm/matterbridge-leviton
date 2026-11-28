import type { PlatformConfig, PlatformMatterbridge } from 'matterbridge';
import type { AnsiLogger } from 'matterbridge/logger';
import { LevitonPlatform } from './platform.js';

export default function initializePlugin(
  matterbridge: PlatformMatterbridge,
  log: AnsiLogger,
  config: PlatformConfig,
): LevitonPlatform {
  return new LevitonPlatform(matterbridge, log, config);
}
