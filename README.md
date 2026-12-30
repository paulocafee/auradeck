<img src="docs/images/icon.svg" width="96" alt="AuraDeck icon">

# AuraDeck

**Your ASUS Aura Sync lighting, on Stream Deck.** · [Português](README.pt-BR.md)

Turn a dial to choose a color, preview it on the touch strip and press the dial, or touch the strip, to apply. Your motherboard, ARGB strips and fans, graphics card and memory change together, in a single command.

![Keys and touch strip drawn by AuraDeck](marketplace/thumbnail.png)

## Features

### Dials

| Dial | Turn | Press or touch |
| --- | --- | --- |
| **Hue** | Goes through the colors | Applies the color |
| **Saturation** | From white to the pure color | Applies the color |
| **Brightness** | From off to full brightness | Applies the color |
| **Favorites** | Goes through the saved colors | Applies the favorite |

- **Preview first:** the lights only change when you press the dial or touch its part of the strip. Until then, a small dot shows the color still on your devices.
- **Apply while turning:** an option in the dial settings to change the lights in real time.
- **Step size:** from 1 to 50 per tick, on each dial.

### Keys

| Key | What it does |
| --- | --- |
| **Fixed Color** | Applies the color chosen in its settings. Use as many as you like. |
| **Apply Favorite** | Applies one favorite, or the one selected on the Favorites dial. |
| **Save Favorite** | Saves the color shown on the dials. Name and delete favorites in its settings. |

Each key shows the color it applies, and a border marks the one on your devices. You can keep up to 24 favorites.

### Automatic connection

There is no connect button: applying the first color is enough. From then on, AuraDeck connects by itself when Stream Deck opens and brings back the last color.

## Requirements

- Windows 10 or later
- [Stream Deck](https://www.elgato.com/downloads) 7.1 or later, and a **Stream Deck +** to use the dials
- [Armoury Crate](https://www.asus.com/supportonly/armoury%20crate/helpdesk_download/), with its **GameSDK Service** running
- Components compatible with ASUS Aura Sync
- [.NET 10 Runtime x64](https://dotnet.microsoft.com/download/dotnet/10.0), recommended: it lets AuraDeck notice when the ASUS service stops. Colors work without it.

## Installation

1. Install Armoury Crate and check that it controls the lights of your PC.
2. Download `AuraDeck-<version>.streamDeckPlugin` from the [latest release](https://github.com/paulocafee/auradeck/releases/latest), double-click it and confirm in Stream Deck.
3. Open the **AuraDeck** category in the actions list and drag the actions to your profile.
4. Press a dial or a color key. The first connection can take up to 30 seconds.

> **Before the first use:** AuraDeck replaces the current Armoury Crate effect. To go back, apply the effect again in Armoury Crate.

**Coming from version 1.0.0 or earlier?** Uninstall it in Stream Deck first, then add the actions to your profile again: their identifiers changed in 1.1.0. Favorites and options are kept.

## Troubleshooting

| On screen | What to do |
| --- | --- |
| `CONNECTING…` | Wait up to 30 seconds. |
| `SERVICE STOPPED` | Press a color key or dial and approve the Windows prompt. AuraDeck starts the service and applies the color. |
| `RESTART SERVICE` | The service answers but no longer changes the lights. Press a color key or dial and approve the Windows prompt. |
| `CONFIRM ON PC` | Choose **Yes** in the Windows prompt. If you do not see it, look for a flashing icon on the taskbar. |
| `ASUS ERROR` | The service refused control. Try again; if it persists, restart the service. |
| `CONNECTION ERROR` or `NO RESPONSE` | Press the dial or key again. |

AuraDeck restarts only the GameSDK Service, and only when you press and approve it. Without the .NET Runtime it cannot tell that the service stopped. To do it yourself, open PowerShell **as administrator**:

```powershell
Restart-Service "GameSDK Service"
```

**Does the service stop often?** The GameSDK Service itself can close unexpectedly. You can ask Windows to restart it:

1. Open the Start menu, type `services.msc` and press Enter.
2. Double-click **GameSDK Service** and open the **Recovery** tab.
3. Choose **Restart the Service** for the three failure options and confirm.

**Do the lights stop responding after you turn the PC off and on?** With Windows **Fast Startup**, shutting down hibernates the services instead of closing them, and the ASUS service can come back stuck. Restart the service to fix it. To avoid it, turn Fast Startup off:

1. Open Control Panel → Power Options → **Choose what the power buttons do**.
2. Click **Change settings that are currently unavailable**.
3. Clear **Turn on fast startup** and save.

Windows may take a little longer to start. The same can happen after sleep, which this option does not change.

AuraDeck learns how long your computer normally takes to apply a color, and shows `RESTART SERVICE` when the answers become far too fast. On computers that are always very fast it cannot tell the difference and shows nothing.

**Did one part of the PC keep its color?** Check that it appears under Aura Sync in Armoury Crate. AuraDeck only reaches what the ASUS service controls.

**Just turned the PC on?** AuraDeck waits about a minute before connecting by itself, while ASUS detects the components.

## Limitations

- It applies one static color to every component; it does not create effects.
- It does not control keyboards, mice or other peripherals.
- It depends on the ASUS GameSDK Service. If the service stops, colors only change again after it restarts.

## Privacy

AuraDeck sends nothing over the internet: it only talks to the ASUS service on your own computer. Everything it stores is in `%LOCALAPPDATA%\AuraDeck`:

| File | Content |
| --- | --- |
| `settings.json` | Favorites, color and options |
| `current-color.json` | Last applied color, for other programs to read if they want |
| `logs\auradeck.log` | Activity log, useful to investigate problems |

## Development

Requires Node.js 24 and the .NET SDK 10.

```powershell
npm install
npm run package
```

The installer is created at `dist\AuraDeck-<version>.streamDeckPlugin`.

| Command | Use |
| --- | --- |
| `npm run watch` | Rebuilds and restarts the plugin on every change |
| `npm test` and `npm run test:bridge` | Automated tests; they never change the lights |
| `npm run typecheck` and `npm run lint` | Code checks |
| `npm run validate` | Elgato's plugin validation |

To try it without ASUS hardware, open Stream Deck with the environment variable `AURADECK_PROVIDER=simulation`. Changes are listed in the [changelog](CHANGELOG.md).

---

Colors are sent through the official [ASUS Aura Ready Game SDK](https://www.asus.com/microsite/aurareadygamesdk/game_sdk_restful.html). AuraDeck is an independent project, not affiliated with ASUS or Elgato. ASUS, Aura Sync, Armoury Crate, Elgato and Stream Deck are trademarks of their respective owners.
