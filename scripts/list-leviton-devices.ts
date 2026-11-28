#!/usr/bin/env -S pnpm exec jiti
/**
 * Lists the devices in a My Leviton account as JSON, and says which ones the plugin would bridge.
 *
 * Usage:
 *   LEVITON_EMAIL=you@example.com LEVITON_PASSWORD=... pnpm exec jiti scripts/list-leviton-devices.ts
 */
import { LevitonClient } from '../src/leviton/LevitonClient.js';
import { mapModel } from '../src/mapper/DeviceMapper.js';

const email = process.env.LEVITON_EMAIL;
const password = process.env.LEVITON_PASSWORD;
if (!email || !password) {
  console.error('Set the LEVITON_EMAIL and LEVITON_PASSWORD environment variables.');
  process.exit(1);
}

const stderrLogger = {
  debug: () => {},
  info: (message: string) => console.error(message),
  warn: (message: string) => console.error(message),
  error: (message: string) => console.error(message),
};

try {
  const client = new LevitonClient(email, password, stderrLogger as never);
  const devices = await client.listSwitches();
  const summary = devices.map((device) => ({
    ...device,
    bridgedAs: mapModel(device.model)?.name ?? null,
  }));
  console.log(JSON.stringify(summary, null, 2));
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}
