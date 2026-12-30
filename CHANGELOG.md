# Changelog

## 1.2.1

- Starter favorites saved by version 1.0.0 now have their English names. Names you chose are kept.

## 1.2.0

- With `RESTART SERVICE` or `SERVICE STOPPED` on screen, press any color key or dial to restart the ASUS service. Windows asks for administrator approval, then the color is applied. Nothing restarts without your press.

## 1.1.2

- After sleep or a shutdown with Windows Fast Startup, the ASUS service can accept every color without changing the lights. AuraDeck now notices it and shows `RESTART SERVICE` instead of claiming that the color was applied. The README explains how to avoid it.

## 1.1.1

- Touching the touch strip does the same as pressing the dial.
- Dials no longer show `PRESS` while turning; the small dot already shows the color on your devices.

## 1.1.0

Prepared for Elgato Marketplace.

- The plugin is now in English, the language Marketplace requires.
- Dials show their name, the `PRESS` notice and connection problems, which Stream Deck was hiding.
- Settings warn about an invalid color code and link to the setup guide.
- Keys and dials are updated at most 10 times per second.
- Definitive plugin and action identifiers. **Uninstall version 1.0.0 before installing this one and add the actions to your profile again.** Favorites and options are kept.

## 1.0.0

First version.

- **Hue**, **Saturation**, **Brightness** and **Favorites** dials: turning shows a preview and pressing applies it.
- **Fixed Color**, **Apply Favorite** and **Save Favorite** keys, drawn in the color they apply. Up to 24 favorites.
- Motherboard, ARGB strips and fans, graphics card and memory change in the same command.
- Automatic connection when Stream Deck opens and when the ASUS service returns.

### Known issue

- The ASUS GameSDK Service can close by itself. The README explains how to let Windows restart it.
