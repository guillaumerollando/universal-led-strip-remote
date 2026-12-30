# Supported lights

The app recognizes a controller by its Bluetooth name, by its answer to a discovery message on the local network, or
by its HTTP API when added by IP address. It then drives it with the controller's own open protocol.

✅ means tested on real hardware. The others are implemented from public documentation and community integrations
(Home Assistant, flux_led, Flipper-IRDB…) and still wait for a confirmation on a real device. Reports are welcome in
the issues.

## Bluetooth

| Controller | Bluetooth names | Usual maker app | Status |
|---|---|---|---|
| ELK-BLEDOM / ELK-BLEDOB / MELK | `ELK-…`, `ELK_…`, `ELK~…`, `MELK…`, `MODELX…`, `XSL-…`, `LED LIGHT STRIP`, `KS03-…`, `KS04-…` | duoCo Strip, Lotus Lamp X, Keepsmile, Lotus Lantern | ✅ on/off, color, brightness (MELK-OA21, ELK-BLEDOB); other variants from elkbledom's `models.json` to confirm |
| ELK-like on FFE1 | `LEDBLE…` (when it has no Zengge service), `LED-…`, `JACKYLED…`, `XROCKER…`, `LEDDMX…` | LED Lamp, Lotus Lantern | to confirm |
| Triones / Magic Blue | `Triones…`, `QHM-…`, `LEDBlue…`, `Dream~…`, `Flash…`, `LD-0003`, `Trick-…` (service FFD5 or FFE5) | HappyLighting | to confirm |
| Zengge / Magic Home Bluetooth | `LEDnetWF…`, `ZENGGE…`, `IOTWF…`, `IOTB…`, `LEDBLE…`, `BLE-LED…`, `AP-…` | Zengge, Magic Home Pro | to confirm |
| SP110E (pixel strips) | `SP108E`–`SP119E` | LED Hue | to confirm |
| SP107E (pixel strips) | `SP107E` | LED Chord | to confirm |
| BanlanX SP6xxE | `SP611E`, `SP613E`, `SP614E`, `SP617E`, `SP620E`, `SP621E`, `SP623E`, `SP624E`, or manufacturer data `0x5053` | BanlanX | to confirm |
| Keepsmile (new chip) | `KS03~…` | Keepsmile | to confirm |
| Raingel (DoHome VC-BLELIGHT) | `VC-BLELIGHT`, `Light_…` (any name: matched on advertised service `AF30` or manufacturer `0x5958`) | Raingel | to confirm |
| Daybetter | any name (matched on advertised service `C031`) | DayBetter | to confirm |
| Hello Fairy (fairy lights, curtains) | `Hello Fairy-…` (or no name with service `49535343-FE7D…`) | Hello Fairy | to confirm |
| HiLighting, DMRRBA, Moonside | `L7161`, `L7183`, `DMRRBA…`, `MOONSIDE…` | HiLighting, Moonside | to confirm |
| Philips Hue Bluetooth | service `FE0F` | Philips Hue | to confirm (make the lamp discoverable in the Hue app first) |
| Govee | `ihoment_…`, `Govee_…`, `GBK_…`, `Minger_…`, or service `…2b11` | Govee Home | to confirm; also driven over Wi-Fi when “LAN control” is on |
| Mohuan | `BJ_LED…` | MohuanLED | to confirm |

When the same name hides several protocols (`LEDBLE`, ELK-BLEDOM “new chip”), the app picks the protocol from the
services the controller exposes once connected.

These controllers accept a single Bluetooth connection: close the maker app before using this one.

## Wi-Fi (local network)

| Device | Discovery | Status |
|---|---|---|
| Tuya strips freed with OpenBeken | HTTP sweep of the local network | ✅ on/off, color, brightness, built-in animations, LED-by-LED patterns |
| WLED | mDNS `_wled._tcp` | to confirm |
| Philips Hue bridge | mDNS `_hue._tcp` (press the bridge button once) | to confirm |
| Yeelight | SSDP-like search on UDP 1982 (“LAN control” on) | to confirm |
| LIFX | UDP 56700 broadcast | to confirm |
| Govee | multicast 239.255.255.250:4001 (“LAN control” on) | to confirm |
| Shelly (RGBW2, Duo RGBW, Plus RGBW PM) | mDNS | to confirm |
| Tasmota | mDNS or HTTP sweep | to confirm |
| ESPHome (web server enabled) | mDNS `_esphomelib._tcp` | to confirm |
| Nanoleaf | mDNS `_nanoleafapi._tcp` (hold the power button 5-7 s once) | to confirm |
| Elgato Light Strip | mDNS `_elg._tcp` | to confirm |
| Magic Home / Zengge Wi-Fi | UDP 48899 | to confirm |
| WiZ (incl. Philips Smart LED Wi-Fi) | UDP 38899 broadcast | to confirm; recent “pro” firmware rejects unsigned commands |
| Twinkly | UDP 5555 broadcast, local “xled” API | to confirm |
| TP-Link Kasa (KL4xx strips, KL1xx bulbs) | UDP 9999 broadcast (legacy protocol) | to confirm; KLAP firmware and Tapo need the TP-Link account, not supported |
| Tuya / Smart Life (stock firmware) | UDP 6666 / 6667 / 7000 announcements | needs a client id, to confirm on a real light, see below |

Any of them can also be added by IP address (“Add by IP address” at the bottom of the search screen).

### New Wi-Fi lights

A light that has never been set up opens its own small Wi-Fi network. The app sees it in the Wi-Fi scan (Android
asks for the location permission for that) and sends it the home network: typed password, scanned QR code, or a QR
code read from an image. ✅ OpenBeken; Tasmota, WLED, ESPHome, Shelly and Magic Home to confirm.

### Tuya / Smart Life

Tuya devices only accept local commands encrypted with a per-device key, and that key can only be obtained through a
Smart Life account. When the app is built with a Tuya client id (see [protocols](protocols.md#tuya)), the user links
Smart Life once by QR code; the app receives the keys of their Wi-Fi lights, signs out, and then controls the lights
directly on the local network. Lights behind a Zigbee or Bluetooth gateway are not supported. Tested against a simulated
light only, to be confirmed on a real one.

Without a client id (the default when you build from source), these devices are recognized only: use their own app, or add
the strip as an infrared light if it has an IR receiver. Many Tuya strips with a Beken chip can also be freed with
[OpenBeken](https://github.com/openshwprojects/OpenBK7231T_App), and are then fully supported.

## Infrared

On phones with an IR blaster (many Xiaomi, Redmi and POCO models), the app replaces the remote of strips sold with a
24 or 44-key remote (NEC protocol, 38 kHz). The setup does not ask which remote you have: it sends codes in short
bursts, watches what the strip does, and narrows it down. ✅ tested on several strips and neons.

Phone IR blasters are weak: about 30 cm of range on some models, against several meters for the original remote.
