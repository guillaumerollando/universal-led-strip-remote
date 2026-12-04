# Supported lights

The app recognizes a controller by its Bluetooth name, by its answer to a discovery message on the local network, or
by its HTTP API when added by IP address. It then drives it with the controller's own open protocol.

✅ means tested on real hardware. The others are implemented from public documentation and community integrations
(Home Assistant, flux_led, Flipper-IRDB…) and still wait for a confirmation on a real device. Reports are welcome in
the issues.

## Bluetooth

| Controller | Bluetooth names | Usual maker app | Status |
|---|---|---|---|
| ELK-BLEDOM / ELK-BLEDOB / MELK | `ELK-…`, `MELK…` | duoCo Strip, Lotus Lamp X, Keepsmile, Lotus Lantern | ✅ on/off, color, brightness |
| Triones / Magic Blue | `Triones…`, `QHM-…`, `LEDBlue…`, `Dream~…`, `Flash…` | HappyLighting | to confirm |
| Zengge / Magic Home Bluetooth | `LEDnetWF…`, `ZENGGE…`, `LEDBLE…`, `BLE-LED…` | Zengge, Magic Home Pro, LED Chord | to confirm |
| SP110E and SP1xxE (pixel strips) | `SP110E`, `SP1xxE` | LED Hue, BanlanX | to confirm |
| Philips Hue Bluetooth | service `FE0F` | Philips Hue | to confirm (needs Android pairing) |
| Govee | `ihoment_…`, `Govee_…`, `GBK_…`, `Minger_…` | Govee Home | recognized; driven over Wi-Fi when “LAN control” is on |
| Mohuan | `BJ_LED…` | MohuanLED | recognized only (undocumented protocol) |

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
| Tuya / Smart Life (stock firmware) | UDP 6666 / 6667 announcements | recognized only, see below |

Any of them can also be added by IP address (“Add by IP address” at the bottom of the search screen).

### New Wi-Fi lights

A light that has never been set up opens its own small Wi-Fi network. The app sees it in the Wi-Fi scan (Android
asks for the location permission for that) and sends it the home network: typed password, scanned QR code, or a QR
code read from an image. ✅ OpenBeken; Tasmota, WLED, ESPHome, Shelly and Magic Home to confirm.

### Why not Tuya / Smart Life?

Tuya devices only accept local commands encrypted with a per-device key, and that key can only be obtained through a
Tuya cloud account. This app never uses a maker account or cloud, so it recognizes these devices and offers two ways
out: their own app, or adding the strip as an infrared light if it has an IR receiver. Many Tuya strips with a Beken
chip can also be freed with [OpenBeken](https://github.com/openshwprojects/OpenBK7231T_App), and are then fully
supported.

## Infrared

On phones with an IR blaster (many Xiaomi, Redmi and POCO models), the app replaces the remote of strips sold with a
24 or 44-key remote (NEC protocol, 38 kHz). The setup does not ask which remote you have: it sends codes in short
bursts, watches what the strip does, and narrows it down. ✅ tested on several strips and neons.

Phone IR blasters are weak: about 30 cm of range on some models, against several meters for the original remote.
