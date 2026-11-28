# matterbridge-leviton

[![npm version](https://img.shields.io/npm/v/matterbridge-leviton)](https://www.npmjs.com/package/matterbridge-leviton)
[![npm downloads](https://img.shields.io/npm/dm/matterbridge-leviton)](https://www.npmjs.com/package/matterbridge-leviton)
[![CI](https://github.com/andyalm/matterbridge-leviton/actions/workflows/ci.yml/badge.svg)](https://github.com/andyalm/matterbridge-leviton/actions/workflows/ci.yml)
[![license](https://img.shields.io/github/license/andyalm/matterbridge-leviton)](https://github.com/andyalm/matterbridge-leviton/blob/main/LICENSE)
[![code style: prettier](https://img.shields.io/badge/code_style-prettier-ff69b4.svg)](https://github.com/prettier/prettier)

A [Matterbridge](https://github.com/Luligu/matterbridge) plugin that exposes first-generation Leviton Decora Smart Wi-Fi switches and dimmers as Matter devices.

Leviton's second-generation Decora Smart devices support Matter natively, but the first-generation `DW` models never will. This plugin bridges them so they can be controlled through Matter-compatible ecosystems (Apple Home, Google Home, Amazon Alexa).

## This plugin uses Leviton's cloud

First-generation Decora Wi-Fi devices cannot be controlled over the local network. They have no open ports and talk only to Leviton's cloud, so this plugin uses the same My Leviton cloud API as the My Leviton app. That means:

- It needs your My Leviton email and password.
- It needs an internet connection, and it stops working whenever Leviton's service is down.
- The API is undocumented and Leviton could change it at any time.

## Features

- Bridges first-generation dimmers, switches, plug-in modules and receptacles
- Bidirectional state sync: changes made at the wall or in the My Leviton app show up in Matter within moments through push notifications
- Devices that lose their connection to Leviton are shown as unreachable
- Auto-reconnect with exponential backoff if the push connection drops, with a once-a-minute poll as a safety net
- Device include/exclude filtering to control which devices are bridged

## Prerequisites

- [Matterbridge](https://github.com/Luligu/matterbridge) installed and running
- A My Leviton account with your devices added to it
- **Two-factor authentication turned off** on the My Leviton account (the plugin cannot enter the emailed code)

## Installation

### Matterbridge Frontend (recommended)

Open the Matterbridge web UI, go to the Plugins page, search for `matterbridge-leviton`, and click Install.

### CLI

```bash
matterbridge -add matterbridge-leviton
```

### From Source

See the [Development Guide](docs/development.md).

## Configuration

Configuration is set through the Matterbridge web UI plugin settings page.

| Setting | Default | Description |
|---------|---------|-------------|
| `email` | | My Leviton account email |
| `password` | | My Leviton account password |
| `includeDevices` | `[]` | Device names or serial numbers to include (empty = all) |
| `excludeDevices` | `[]` | Device names or serial numbers to exclude |
| `debug` | `false` | Enable debug logging |

Example configuration:

```json
{
  "email": "you@example.com",
  "password": "your-password",
  "includeDevices": [],
  "excludeDevices": ["Garage Outlet"]
}
```

The password is stored in Matterbridge's plugin configuration file in plain text.

## Supported Devices

| Leviton model | Description | Matter Device Type |
|--------------|-------------|-------------------|
| DW6HD | 600W in-wall dimmer | Dimmable Light |
| DW1KD | 1000W in-wall dimmer | Dimmable Light |
| DWVAA | Voice dimmer | Dimmable Light |
| DW3HL | Plug-in dimmer | Dimmable Light |
| DW15S | 15A in-wall switch | On/Off Light |
| DW15P | Mini plug-in switch | On/Off Plug-in Unit |
| DW15A | Plug-in switch | On/Off Plug-in Unit |
| DW15R | Tamper-resistant receptacle | On/Off Plug-in Unit |

Everything else in the account is ignored, including second-generation devices (`D2xxx` models, which you can add to Matter directly).

## How It Works

1. The plugin logs in to My Leviton and lists the devices in every residence on the account
2. Each supported device is mapped to a Matter device type based on its model
3. Matter endpoints are created with the appropriate clusters and registered with Matterbridge
4. State changes flow bidirectionally:
   - **Leviton to Matter**: push notifications from Leviton's websocket are translated and written to Matter attributes
   - **Matter to Leviton**: commands from Matter controllers (on/off, brightness) are sent to Leviton's API

## Inspecting Your Leviton Devices

A utility script is included to list the devices in your account, which is useful for finding names and serial numbers for include/exclude filtering:

```bash
LEVITON_EMAIL=you@example.com LEVITON_PASSWORD=... pnpm exec jiti scripts/list-leviton-devices.ts
```

## Development

```bash
pnpm install
pnpm run dev:link   # One-time: link matterbridge for local development
pnpm run build
pnpm test
```

See the [Development Guide](docs/development.md) for full details on project setup, architecture, and contributing.

## Troubleshooting

- **"Leviton rejected the email or password"**: fix the credentials in the plugin settings and restart the plugin. The plugin deliberately does not retry a rejected login, because Leviton locks accounts after repeated failures.
- **"Two-factor authentication is enabled"**: turn 2FA off in the My Leviton app, then restart the plugin.
- **A device is missing**: check the Matterbridge log for a `Skipping` line, which says why. Only the models in [Supported Devices](#supported-devices) are bridged.
- **A device shows as unreachable**: it has lost its Wi-Fi or its connection to Leviton. It will also show as offline in the My Leviton app.

## Known Limitations

- No local control: everything goes through Leviton's cloud
- Accounts with two-factor authentication are not yet supported
- The DW4SF fan speed controller and DW4BC scene controller are not supported
- A device removed from the My Leviton account stays in Matter until the plugin is restarted

## License

MIT
