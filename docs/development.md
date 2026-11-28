# Development Guide

## Prerequisites

- Node.js >= 22.13 (the minimum Matterbridge supports)
- [pnpm](https://pnpm.io/) (the version is pinned by the `packageManager` field in `package.json`)
- [Matterbridge](https://github.com/Luligu/matterbridge) installed globally (`npm install -g matterbridge`)

## Setup

```bash
git clone https://github.com/andyalm/matterbridge-leviton.git
cd matterbridge-leviton
pnpm install
pnpm run dev:link   # Creates a symlink so TypeScript can resolve matterbridge types
```

### Why isn't matterbridge in package.json?

Matterbridge's PluginManager rejects any plugin that lists `matterbridge` in any dependency field of `package.json`. Instead, `pnpm run dev:link` symlinks the globally installed matterbridge into `node_modules/` for type resolution during development. The PluginManager only checks `package.json` fields — it does not inspect `node_modules/`.

If `pnpm install` removes the symlink, run `pnpm run dev:link` again.

## Build and Test

| Command | Description |
|---------|-------------|
| `pnpm run build` | Compile TypeScript to `dist/` |
| `pnpm run watch` | Compile in watch mode |
| `pnpm test` | Run tests (vitest) |
| `pnpm run test:watch` | Run tests in watch mode |
| `pnpm run lint` | Check for lint errors |
| `pnpm run lint:fix` | Auto-fix lint errors |
| `pnpm run format` | Auto-format with Prettier |
| `pnpm run format:check` | Check formatting without modifying |

## Architecture

```
src/
├── index.ts                  # Entry point — exports factory function
├── platform.ts               # LevitonPlatform — manages device lifecycle
├── leviton/
│   ├── LevitonClient.ts      # REST client for the My Leviton cloud API
│   ├── LevitonSocket.ts      # WebSocket client for push notifications
│   └── types.ts              # TypeScript type definitions
├── mapper/
│   ├── DeviceMapper.ts       # Maps Leviton models to Matter device types
│   └── ValueConverter.ts     # Brightness conversions
├── handlers/
│   ├── DeviceHandler.ts      # Handler interface
│   ├── SwitchHandler.ts      # On/off devices
│   ├── DimmerHandler.ts      # Dimmers (extends SwitchHandler)
│   └── handlerRegistry.ts    # Factory registry mapping device types to handlers
└── __tests__/                # Tests
```

**Key flow:**

1. `index.ts` exports a factory function that Matterbridge calls to instantiate the plugin
2. `LevitonPlatform` logs in to My Leviton through `LevitonClient` and lists the account's devices
3. `DeviceMapper` decides, from each device's model, whether it is bridged and as which Matter device type
4. For each bridged device, the handler from `handlers/` creates Matter clusters, sends Matter commands to Leviton, and writes Leviton state to Matter
5. `LevitonSocket` delivers push notifications when a device changes; a poll every 60 seconds catches anything the socket missed and discovers newly added devices

## The My Leviton API

Leviton does not document this API. The endpoints and message shapes in `src/leviton/` were worked out from other open-source clients, so the best way to check an assumption is against a real account:

```bash
LEVITON_EMAIL=you@example.com LEVITON_PASSWORD=... pnpm exec jiti scripts/list-leviton-devices.ts
```

Two rules to keep when changing the client:

- **Never retry a rejected login.** Leviton locks accounts after repeated failed logins.
- **Send power and brightness in a single request.** Sent separately, dimmers can turn back on after being switched off.

## Before Committing

Always run these before committing:

```bash
pnpm run format
pnpm run lint:fix
```

## CI/CD

- **CI** runs on every push and PR, testing against Node.js 22 and 24. It checks formatting, lint, build, and tests.
- **Publishing** uses npm staged publishing — creating a GitHub Release sets the version from the release tag, writes `CHANGELOG.md` from the release notes, builds and tests, and runs `pnpm stage publish` with provenance (npm trusted publishing, no token). A prerelease tag such as `v0.2.0-beta.1` is staged under the `dev` dist-tag. A maintainer then approves the staged release with 2FA on npmjs.com (or via `pnpm stage approve`) to make it live.
