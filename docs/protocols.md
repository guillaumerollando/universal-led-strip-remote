# Protocols

Notes on the protocols the app speaks. The frames live in [`src/core/`](../src/core), each with Vitest tests built
from real names and real frames. Entries marked “to confirm” come from public sources and have not been checked on
a real device yet.

## ELK-BLEDOM family (Bluetooth) ✅

Service `FFF0`, write without response on `FFF3` (notifications on `FFF4`). 9-byte frames `7e … ef`.
Source: [dave-code-ruiz/elkbledom](https://github.com/dave-code-ruiz/elkbledom). Code: [`elk.ts`](../src/core/elk.ts).

| Command | `elk` (ELK-BLEDOM, ELK-BLEDOB) | `melk` (MELK-…) |
|---|---|---|
| Init after connecting | — | `7e 07 83`, `7e 04 04` |
| On | `7e 00 04 f0 00 01 ff 00 ef` | `7e 04 04 f0 00 01 ff 00 ef` |
| Off | `7e 00 04 00 00 00 ff 00 ef` | `7e 04 04 00 00 00 ff 00 ef` |
| Color | `7e 00 05 03 RR GG BB 00 ef` | `7e 07 05 03 RR GG BB 10 ef` |
| Brightness (0-100) | `7e 00 01 PP 00 00 00 00 ef` | `7e 04 01 PP 01 ff 02 01 ef` |

- ELK-BLEDOB: on `7e 07 04 ff 00 01 02 01 ef`, off `7e 07 04 00 00 00 02 01 ef`
- Effects: `elk` → `7e 00 03 ID 03 00 00 00 ef` (ID `0x87`-`0x9c`); `melk` → `7e 05 03 ID 06 ff ff 00 ef`
  (ID 1-220). Speed: `7e 00 02 VV …` / `7e 04 02 VV ff ff ff 00 ef`
- These controllers report neither their state nor their capabilities (the MELK ignores the status request). The app
  remembers the last state it sent. Reading `FFF3` returns an ASCII firmware id, a possible way to tell models apart
- One Bluetooth connection at a time: the app releases it after 20 s of inactivity

## Other Bluetooth controllers (to confirm)

Code: [`protocols/ble.ts`](../src/core/protocols/ble.ts).

| Family | Service / characteristic | Frames | Source |
|---|---|---|---|
| Triones | `FFD5` / `FFD9` | on `cc 23 33`, off `cc 24 33`, color `56 R G B 00 f0 aa`, effect `bb code delay 44` | ha-triones |
| Zengge (LEDnetWF) | `FFFF` / `FF01` | Magic Home message wrapped as `00 cnt 80 00 len16 len+1 0b …`; color sent as `0x31` and `0x3B` (HSV) | flux_led, led-ble |
| SP110E | `FFE0` / `FFE1` | `00 00 00 aa/ab`, color `R G B 1e`, brightness `V 00 00 2a` | SP110E-HASS |
| Hue Bluetooth | `932C32BD-0000-…` | power `0002`, brightness `0003`, color `0005` (xy, 2×16 bits), white `0004` (mireds) | hue-ble |

## Wi-Fi (to confirm unless stated)

Code: [`protocols/wifi.ts`](../src/core/protocols/wifi.ts), [`protocols/udp.ts`](../src/core/protocols/udp.ts),
[`protocols/magicHome.ts`](../src/core/protocols/magicHome.ts), discovery in [`discover.ts`](../src/core/discover.ts)
and [`mdns.ts`](../src/core/mdns.ts).

| Family | Discovery | Control | Source |
|---|---|---|---|
| Magic Home / Zengge | UDP 48899 `HF-A11ASSISTHREAD` → `ip,MAC,model` | TCP 5577: on `71 23 0f a3`, off `71 24 0f a4`, color `31 R G B 00 f0 0f cs`, state `81 8a 8b 96` | flux_led |
| WLED | mDNS `_wled._tcp` | `POST /json/state` (`on`, `bri`, `seg[0].col`, `fx`, `sx`) | kno.wled.ge |
| Govee LAN | multicast `239.255.255.250:4001` → reply on 4002 | UDP 4003: `turn`, `brightness`, `colorwc` | developer.govee.com |
| Shelly | mDNS `_shelly._tcp` (gen 2), `_http._tcp` `shellyrgbw2-…` (gen 1) | gen 1 `/color/0?turn=…&red=…`; gen 2 `/rpc/RGBW.Set` | Shelly API docs |
| Tasmota | mDNS `tasmota-…` or IP | `/cm?cmnd=Power On`, `Color RRGGBB`, `Dimmer N`, `CT <mireds>` | tasmota.github.io |
| ESPHome | mDNS `_esphomelib._tcp` | `POST /light/<id>/turn_on?r=&g=&b=`; id read from `/events` | esphome.io web API |
| Yeelight | UDP 1982 `ST: wifi_bulb` | TCP 55443, JSON + CRLF: `set_power`, `set_rgb`, `set_bright`, `set_ct_abx` | Yeelight spec |
| LIFX | UDP 56700 GetService (2) | SetLightPower (117), SetColor (102, HSBK) | lan.developer.lifx.com |
| Nanoleaf | mDNS `_nanoleafapi._tcp` | port 16021; token `POST /api/v1/new` (power button held), `PUT /api/v1/<token>/state` | Nanoleaf Open API |
| Elgato Light Strip | mDNS `_elg._tcp` | port 9123, `PUT /elgato/lights` | Control Center local API |
| Hue bridge | mDNS `_hue._tcp` | `POST /api` (bridge button) → `PUT /api/<user>/lights/<id>/state` | Hue API v1 |

Android drops multicast packets unless the app holds a `WifiManager.MulticastLock`: the native module takes it
during the scan.

## OpenBeken ✅

[OpenBeken](https://github.com/openshwprojects/OpenBK7231T_App) is a free firmware for the Beken chips found in many
Tuya devices. Code: [`protocols/openbeken.ts`](../src/core/protocols/openbeken.ts),
[`obkScripts.ts`](../src/core/obkScripts.ts).

- Recognition: `/cm?cmnd=Status 0`, `StatusFWR.Version` starts with `OpenBK`. Pixel strip when `/index?state=1` lists
  the `SM16703P` driver; LED count read from `autoexec.bat`
- OpenBeken does not announce itself (no mDNS, no SSDP): the search sweeps the /24 over HTTP
- Basic control uses the Tasmota commands (`Power`, `Color`, `Dimmer`)
- Built-in animations: `startDriver PixelAnim`, `Anim 0-5`, `AnimSpeed 0-10` (`Power On` first, `Color` set before
  `Anim` for the colored ones)
- Patterns run as a short looping script inside the strip, so they keep going with the phone off. Rules learned the
  hard way:
  - one short file that loops; long unrolled scripts or chained files glitch or reboot the device
  - at least 40 ms of pause per loop: shorter pauses starve the CPU and the watchdog sends the device to safe mode
  - start the script 5 s after boot (`addRepeatingEvent 5 1 startScript …`), not right after `SM16703P_Init`
  - `resetSVM` before a new script (OpenBeken caches a script after its first read), `stopDriver PixelAnim`,
    `loglevel 1`
  - 512 characters per script line; 32 KB of file storage in 4 KB blocks (when full, files are written empty without
    error); `SM16703P_SetRaw` ignores its offset and has no bounds check: avoid it
- The pattern kept at boot is a block delimited by comments at the end of `autoexec.bat`. Never rewrite that file
  without reading it first: a busy device can return it empty
- HTTP replies end their status line with `\n` only. OkHttp accepts it; Node's `fetch` does not (test with `curl`)

## Tuya

To confirm on a real light: so far checked against a simulated one built on tinytuya
([`tools/fake_tuya.py`](../tools/fake_tuya.py)).

- **Discovery**: devices announce themselves every ~5 s on UDP 6666 (plain, v3.1), 6667 (AES-ECB, key
  `md5("yGAdlopoPVldABfn")`) or 7000 (v3.5), with their id, IP and protocol version. Some v3.5 devices only answer a
  question broadcast on port 7000
- **Keys**: control needs a per-device `local_key` that never crosses the local network. The user links Smart Life once by
  QR code (the "device sharing" login of Tuya's `tuya-device-sharing-sdk`):
  [`tuya/cloud.ts`](../src/core/tuya/cloud.ts). The access is given back right after; only the keys stay, on the phone
- **Control**: TCP 6668, protocols 3.3, 3.4 and 3.5 (session key negotiation on one connection):
  [`tuya/session.ts`](../src/core/tuya/session.ts), settings in [`tuya/light.ts`](../src/core/tuya/light.ts)
- **Build**: set `EXPO_PUBLIC_TUYA_CLIENT_ID` and `EXPO_PUBLIC_TUYA_SCHEMA` in `.env.local`. Without them, Tuya devices
  are recognized, not controlled

## Infrared (NEC) ✅

Code: [`ir.ts`](../src/core/ir.ts), [`irSetup.ts`](../src/core/irSetup.ts).

- 38 kHz carrier. Header 9000 / 4500 µs, then 32 bits LSB first: address, address 2, command, inverted command
- Pulses of 600 µs and spaces of 550 / 1650 µs (rather than the nominal 562 / 1687): some Android IR drivers round
  durations down and run at a fixed 33 % duty cycle, which is too weak for cheap receivers
- 24-key remotes: address `00 EF`, command = key number row by row. 44-key remotes: address `00 FF`
- Some phone IR drivers (MediaTek IRTX) cut the end of a pattern. Every send is a single `transmit()` call ending with
  a “key held” repeat tail, and bursts stay under Android's 2 s limit (15 codes)
- Setup: codes are sent in bursts of up to 15 with silences between them; the user says whether the strip reacted,
  and the app halves the candidate set until one code is left, then checks it

## Warm and cool whites

Code: [`white.ts`](../src/core/white.ts). Per brand: Yeelight `set_ct_abx` (1700-6500 K), LIFX saturation 0 + kelvin,
Hue `ct` in mireds (153-500), Tasmota / OpenBeken `CT`, Govee `colorTemInKelvin`, Nanoleaf `ct`, Elgato
`temperature`. Lights without white LEDs get an RGB approximation (`kelvinToRgb`).
