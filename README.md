<p align="center">
  <img src="store/icon-512.png" width="112" alt="">
</p>

<h1 align="center">Universal LED Strip Remote</h1>

<p align="center">
  One Android app for all your cheap LED strips and smart bulbs: Bluetooth, Wi-Fi and infrared.<br>
  No ads, no account, no tracking. Everything stays on your phone.
</p>

<p align="center">
  <a href="https://play.google.com/store/apps/details?id=com.rollandostudio.ledstripremote">Google Play</a> ·
  <a href="docs/supported-lights.md">Supported lights</a> ·
  <a href="docs/protocols.md">Protocols</a> ·
  <a href="docs/architecture.md">Architecture</a>
</p>

<p align="center">
  <img src="store/screenshots/en-US/01-accueil.png" width="180" alt="Home: rooms and lights">
  <img src="store/screenshots/en-US/02-ambiances.png" width="180" alt="Moods">
  <img src="store/screenshots/en-US/03-creer.png" width="180" alt="Paint your strip LED by LED">
  <img src="store/screenshots/en-US/05-recherche.png" width="180" alt="Search for lights">
</p>

## Why

Every LED strip bought online comes with its own controller and its own app: duoCo Strip, Lotus Lamp X,
HappyLighting, Magic Home, Smart Life… After a few strips, nobody remembers which app goes with which light.

This app scans Bluetooth and the local network, recognizes the controller family, and drives it directly with its
open protocol. Tuya / Smart Life lights need a key held by their maker: on Android, the Google Play version gets it once by
linking your Smart Life account with a QR code, then talks to the lights on your own network. Builds without a Tuya
client ID (see `src/core/tuya/config.ts`) only recognize these lights and tell you what to do instead.

## What it does

- **Finds your lights on its own**: Bluetooth scan, Wi-Fi discovery (UDP, mDNS, SSDP) and a sweep of the local
  network for devices that never announce themselves. Tap a light to add it
- **Bluetooth**: ELK-BLEDOM / MELK (most budget controllers), Triones, Zengge, SP110E, Philips Hue Bluetooth
- **Wi-Fi**: WLED, Philips Hue bridge, Yeelight, LIFX, Govee (LAN), Shelly, Tasmota, ESPHome, Nanoleaf, Elgato,
  Magic Home, Tuya / Smart Life (Google Play version), and Tuya strips freed with OpenBeken
- **Infrared**: on phones with an IR blaster, the app becomes the remote. A short guided setup finds the right codes
  by trying them in bursts, without asking which remote you have
- **New Wi-Fi lights**: spots lights still waiting for a network and gives them your Wi-Fi (password, QR code, or a
  QR code in a screenshot)
- **Colors, warm to cool whites, brightness** (the drawn strip is the brightness slider), built-in effects
- **Moods**: Christmas, Halloween, Autumn, Aurora, Ocean… each light follows with what it can do. On pixel strips
  you can paint your own pattern LED by LED
- **Rooms**, one switch per room, room moods, and a home-screen widget
- **26 languages**, picked from the phone settings

Detailed list: [docs/supported-lights.md](docs/supported-lights.md).

## Privacy

No backend, no account, no analytics, no ads. Lights are controlled over the local network or Bluetooth, and the
app works without internet. Saved lights, rooms and moods live only on the phone.
Privacy policy: [guillaumerollando.github.io/led-strip-remote/privacy](https://guillaumerollando.github.io/led-strip-remote/privacy).

## Build

Expo SDK 57 / React Native, with a small local Kotlin module (infrared, multicast lock, TCP, widget, Wi-Fi setup).
Android only: iOS hides Bluetooth addresses and restricts the local network too much for this app.

Requirements: Node.js, pnpm, Android SDK and JDK 17.

```bash
pnpm install
pnpm test           # protocol and logic tests (Vitest)
pnpm check-types    # TypeScript
pnpm prebuild       # generates android/ from app.json and plugins
pnpm android        # builds and installs a development build
```

Release build:

```bash
cd android && ./gradlew assembleRelease
```

Release signing reads its passwords from environment variables (see
[`plugins/withReleaseSigning.js`](plugins/withReleaseSigning.js)). Without them, the build uses the debug key.

The emulator has no real Bluetooth nor infrared, and its network is isolated: it is only useful for the interface.
Protocols are tested with Vitest and with the Python probes in [`tools/`](tools/) from a computer on the same Wi-Fi.

## Project layout

```
src/core/        pure TypeScript, no React Native: protocols, discovery, infrared, moods (tested)
src/services/    hardware access: Bluetooth, local network, infrared, storage, one driver per family
src/app/         screens (Expo Router)
src/ui/          theme and components
src/i18n/        translations (one file per language, keyed by the French text)
modules/         local Expo module in Kotlin
store/           Play Store listing, screenshots, privacy policy
tools/           Python probes and asset scripts
```

More in [docs/architecture.md](docs/architecture.md).

## Issues

Bug reports are welcome in the issues. For an unknown controller, give its name as shown in the Bluetooth settings
and the app it normally uses. This is a personal project: pull requests are not expected and may not be merged.

## License

Code: [GNU GPL v3.0](LICENSE) © Rollando Studio. You may use, study and modify it. Any app you distribute that is
based on it must be published under the GPL too, with its full source code.

The name “Universal LED Strip Remote”, the icon and the Play Store visuals (screenshots, banners) are not covered by
this license: do not use them for another app.

This app is independent and not affiliated with the makers of the lights it supports.
