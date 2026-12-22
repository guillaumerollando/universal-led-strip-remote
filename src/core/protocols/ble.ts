/**
 * Contrôleurs Bluetooth à protocole documenté par la communauté (hors ELK-BLEDOM, voir `elk.ts`).
 * Tout est **à confirmer** sur un vrai appareil (sources : intégrations Home Assistant et projets open source).
 */
import { rgbToHsv } from '../color';
import { LEDNET_PRESETS, lednetDelay } from './presets';
import { checksum, clamp, uuid16, type BleProfile, type Effect, type Rgb } from './types';
import { kelvinToMired } from '../white';

// ── Triones / HappyLighting (noms Triones, QHM-, LEDBlue, Dream~, Flash) ──────────────
// Source : ha-triones, « Magic Blue » (Arduino). Service FFD5, écriture FFD9.

export const TRIONES: BleProfile = {
  service: uuid16('ffd5'),
  write: uuid16('ffd9'),
  // Certains modèles (Magic Blue, QHM) n'ont que FFE5/FFE9 (sysofwan/ha-triones, Bluetooth-Devices/led-ble).
  alternatives: [
    { service: uuid16('ffe5'), write: uuid16('ffe9') },
    { service: uuid16('ffd0'), write: uuid16('ffd4') },
  ],
  gapMs: 100,
};

export const trionesPower = (on: boolean): number[] => [0xcc, on ? 0x23 : 0x24, 0x33];
export const trionesColor = ({ r, g, b }: Rgb): number[] => [0x56, r, g, b, 0x00, 0xf0, 0xaa];
/** Effet intégré (codes 0x25 à 0x38, voir `presets.ts`) et sa vitesse. */
export const trionesEffect = (code: number, speedPercent = 55): number[] => [0xbb, code, lednetDelay(speedPercent), 0x44];

// ── Magic Home en Bluetooth : Zengge (noms LEDnetWF, LEDBLE…) ──────────────────────────
// Source : flux_led / led-ble. Service FFFF, écriture FF01. Les messages Magic Home (voir `magicHome.ts`)
// sont emballés dans une enveloppe : 00, compteur, 80 00, longueur sur 2 octets, longueur + 1, 0B, message.

// Pause : « do not follow this up with a 0x3B … the second write lands ~1ms later … cancels the colour change »
// (8none1/lednetwf_ble, device.py).
export const ZENGGE: BleProfile = { service: uuid16('ffff'), write: uuid16('ff01'), gapMs: 150 };

/** Marche / arrêt des Zengge récents (0x3B 23/24 ; lednetwf_ble : « products that are not in the database keep 0x3B »). */
export function zenggePower(on: boolean): number[] {
  const body = [0x3b, on ? 0x23 : 0x24, 0, 0, 0, 0, 0, 0, 0, 0x32, 0, 0];
  return [...body, checksum(body)];
}

export function zenggeWrap(inner: number[], counter: number): number[] {
  const len = inner.length;
  return [0x00, counter & 0xff, 0x80, 0x00, (len >> 8) & 0xff, len & 0xff, (len + 1) & 0xff, 0x0b, ...inner];
}

/** Couleur en teinte / saturation / valeur (contrôleurs Zengge récents, commande 0x3B). À confirmer. */
export function zenggeHsv(rgb: Rgb): number[] {
  const { h, s, v } = rgbToHsv(rgb);
  // Teinte sur 9 bits : les 8 de poids fort, puis le dernier en tête de l'octet de saturation (lednetwf_ble, 0x3B).
  const hue = clamp(h, 0, 359);
  const body = [0x3b, 0xa1, hue >> 1, ((hue & 1) << 7) | clamp(s * 100, 0, 100), clamp(v * 100, 0, 100), 0, 0, 0, 0, 0, 0, 0];
  return [...body, checksum(body)];
}

// ── SP110E et cousins (rubans à pixels, noms SP1xxE) ──────────────────────────────────
// Source : SP110E-HASS, sp110e (npm). Service FFE0, écriture FFE1, commandes de 4 octets [a, b, c, code].

// uniled écrit avec accusé (« Do not use! » pour l'écriture sans) et attend 0,4 s entre deux commandes (device.py).
export const SP110E: BleProfile = { service: uuid16('ffe0'), write: uuid16('ffe1'), withResponse: true, gapMs: 400 };

export const sp110ePower = (on: boolean): number[] => [0x00, 0x00, 0x00, on ? 0xaa : 0xab];
export const sp110eColor = ({ r, g, b }: Rgb): number[] => [r, g, b, 0x1e];
export const sp110eBrightness = (percent: number): number[] => [clamp((percent / 100) * 255, 0, 255), 0x00, 0x00, 0x2a];

// ── Philips Hue en Bluetooth ──────────────────────────────────────────────────────────
// Source : projets « hue-ble » (Python, Rust). Service 932C32BD-0000-…, une caractéristique par réglage.
// La lampe exige un appairage Android (écriture avec accusé). Les lampes s'annoncent avec le service FE0F (Signify).

const hueChar = (n: number): string => `932c32bd-000${n}-47a2-835a-a8d455b859dd`;
export const HUE_BLE_SERVICE = hueChar(0);
export const HUE_BLE_ADVERT = uuid16('fe0f');
export const HUE_BLE_POWER: BleProfile = { service: HUE_BLE_SERVICE, write: hueChar(2), withResponse: true };
export const HUE_BLE_BRIGHTNESS: BleProfile = { service: HUE_BLE_SERVICE, write: hueChar(3), withResponse: true };
export const HUE_BLE_COLOR: BleProfile = { service: HUE_BLE_SERVICE, write: hueChar(5), withResponse: true };
/** Blancs chaud / froid (mireds sur 16 bits, petit-boutiste). À confirmer sur une vraie lampe Hue Bluetooth. */
export const HUE_BLE_WHITE: BleProfile = { service: HUE_BLE_SERVICE, write: hueChar(4), withResponse: true };

export const hueBlePower = (on: boolean): number[] => [on ? 0x01 : 0x00];
export const hueBleBrightness = (percent: number): number[] => [clamp((percent / 100) * 254, 1, 254)];
export const hueBleWhite = (kelvin: number): number[] => {
  const m = kelvinToMired(kelvin);
  return [m & 0xff, (m >> 8) & 0xff];
};

/** Couleur → coordonnées CIE xy (sRGB, gamma retiré, matrice D65 de Philips). */
export function rgbToXy({ r, g, b }: Rgb): { x: number; y: number } {
  const lin = (c: number): number => {
    const v = c / 255;
    return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92;
  };
  const [rl, gl, bl] = [lin(r), lin(g), lin(b)];
  const X = rl * 0.4124 + gl * 0.3576 + bl * 0.1805;
  const Y = rl * 0.2126 + gl * 0.7152 + bl * 0.0722;
  const Z = rl * 0.0193 + gl * 0.1192 + bl * 0.9505;
  const sum = X + Y + Z;
  if (sum === 0) return { x: 0.3127, y: 0.329 }; // noir → point blanc
  return { x: X / sum, y: Y / sum };
}

/** xy sur 2 × 16 bits petit-boutiste (0-1 → 0-65535). */
export function hueBleColor(rgb: Rgb): number[] {
  const { x, y } = rgbToXy(rgb);
  const xx = clamp(x * 0xffff, 0, 0xffff);
  const yy = clamp(y * 0xffff, 0, 0xffff);
  return [xx & 0xff, xx >> 8, yy & 0xff, yy >> 8];
}

// ── MohuanLED (noms BJ_LED, BJ_LED_M) ─────────────────────────────────────────────────
// Sources : 8none1/bj_led (Home Assistant), sorae42/homebridge-mohuan-ble, Walkercito/MohuanLED-Bluetooth_LED.
// Service EEA0, écriture EE01 sans accusé, aucune poignée de main. En-tête 69 96, puis longueur, commande, données.
// Pas de commande de luminosité : la couleur est ramenée au niveau voulu. À confirmer sur un vrai contrôleur.

export const MOHUAN: BleProfile = { service: uuid16('eea0'), write: uuid16('ee01') };

export const mohuanPower = (on: boolean): number[] => [0x69, 0x96, 0x02, 0x01, on ? 0x01 : 0x00];
export const mohuanColor = ({ r, g, b }: Rgb): number[] => [0x69, 0x96, 0x05, 0x02, r, g, b];
/** Vitesse 0-100 % → 0x01 (rapide) à 0x0A (lent). */
export const mohuanDelay = (percent: number): number => clamp(10 - (percent / 100) * 9, 1, 10);
/** Effet intégré (0x00 à 0x15). */
export const mohuanEffect = (code: number, speedPercent = 55): number[] => [0x69, 0x96, 0x03, 0x03, code, mohuanDelay(speedPercent)];

/**
 * Les effets communs (mêmes identifiants et libellés que ceux de Magic Home / Triones, déjà traduits), avec les
 * codes du contrôleur Mohuan : 0B fondu arc-en-ciel, 01 / 03 / 07 fondus rouge / bleu / blanc, 08 / 09 fondus
 * croisés, 0C stroboscope couleurs, 13 stroboscope blanc, 14 saut de couleurs.
 */
const MOHUAN_CODES: Record<string, number> = {
  fade7: 0x0b, 'fade-red': 0x01, 'fade-blue': 0x03, 'fade-white': 0x07, 'fade-rg': 0x08, 'fade-rb': 0x09,
  blink7: 0x0c, 'blink-white': 0x13, jump7: 0x14,
};
export const MOHUAN_EFFECTS: Effect[] = LEDNET_PRESETS.filter((e) => e.id in MOHUAN_CODES).map((e) => ({ ...e, code: MOHUAN_CODES[e.id] }));

// ── Govee en Bluetooth (noms ihoment_H6xxx, Govee_H6xxx, GBK_H6xxx, Minger_H6xxx) ────────────
// Sources : Beshelmek/govee_ble_lights, wez/govee-py, chvolkmann/govee_btled, lasswellt/govee-homeassistant.
// Écriture 00010203-…-2b11 sans accusé. Trame de 20 octets : 33, commande, données, zéros, XOR des 19 premiers.
// Les modèles récents à session chiffrée ignorent ces trames sans erreur. Tout est à confirmer sur un vrai ruban.

export const GOVEE_BLE: BleProfile = {
  service: '00010203-0405-0607-0809-0a0b0c0d1910',
  write: '00010203-0405-0607-0809-0a0b0c0d2b11',
};

export function goveeBleFrame(cmd: number, data: number[]): number[] {
  const body = [0x33, cmd, ...data];
  while (body.length < 19) body.push(0);
  return [...body.slice(0, 19), body.slice(0, 19).reduce((a, b) => a ^ b, 0)];
}

/** Le modèle (« H6199 ») dans le nom Bluetooth, en majuscules. */
export const goveeBleModel = (name: string): string => /H[0-9A-F]{4}/i.exec(name)?.[0].toUpperCase() ?? '';

const GOVEE_SEGMENTS = new Set(['H6053', 'H6072', 'H6102', 'H6199']);
const GOVEE_MODE_D = new Set(['H613B', 'H613D', 'H617E', 'H6058', 'H615B', 'H6052']);
const GOVEE_PERCENT = new Set(['H613B', 'H613D', 'H617E', 'H6058', 'H6102', 'H6072']);

export const goveeBlePower = (on: boolean): number[] => goveeBleFrame(0x01, [on ? 0x01 : 0x00]);
/** Luminosité : 0-100 sur quelques modèles, 0-255 sur les autres (d'après wez/govee-py). */
export const goveeBleBrightness = (model: string, percent: number): number[] =>
  goveeBleFrame(0x04, [GOVEE_PERCENT.has(model) ? clamp(percent, 0, 100) : clamp((percent / 100) * 255, 0, 255)]);
/** Couleur : mode 0x15 (segments) sur les rubans RGBIC listés, 0x0D sur d'autres, 0x02 par défaut. */
export function goveeBleColor(model: string, { r, g, b }: Rgb): number[] {
  if (GOVEE_SEGMENTS.has(model)) return goveeBleFrame(0x05, [0x15, 0x01, r, g, b, 0, 0, 0, 0, 0, 0xff, 0x7f]);
  return goveeBleFrame(0x05, [GOVEE_MODE_D.has(model) ? 0x0d : 0x02, r, g, b]);
}

// ── SP107E (« LED Chord ») ────────────────────────────────────────────────────────────
// Source : monty68/uniled, lib/ble/led_chord.py. Mêmes trames de 4 octets que le SP110E, autres codes.

export const sp107ePower = (on: boolean): number[] => [0x00, 0x00, 0x00, on ? 0xaa : 0xbb];
/** Couleur fixe : on repasse d'abord en effet « statique » (0xB5), sinon la couleur ne s'affiche pas pendant un effet. */
export const sp107eColor = ({ r, g, b }: Rgb): number[][] => [[0xb5, 0x00, 0x00, 0x08], [r, g, b, 0x0c]];
export const sp107eBrightness = (percent: number): number[] => [clamp((percent / 100) * 255, 0, 255), 0x00, 0x00, 0x0a];

// ── BanlanX SP6xxE ────────────────────────────────────────────────────────────────────
// Source : monty68/uniled, lib/ble/banlanx2.py (SP611E, SP617E, SP620E, SP621E) et banlanx3.py (SP613E, SP614E,
// SP623E, SP624E). Même service FFE0/FFE1 que le SP110E, écriture avec accusé, 0,4 s entre deux commandes.

export type BanlanxVersion = 2 | 3;
export const banlanxVersion = (name: string): BanlanxVersion | null =>
  /^SP6(11|17|20|21)E/i.test(name) ? 2 : /^SP6(13|14|23|24)E/i.test(name) ? 3 : null;
const level255 = (percent: number): number => clamp((percent / 100) * 255, 0, 255);
export const banlanxPower = (v: BanlanxVersion, on: boolean): number[] => (v === 2 ? [0xa0, 0x62, 0x01, on ? 1 : 0] : [0x0f, 0x01, on ? 1 : 0]);
/** Couleur : d'abord l'effet « couleur unie », puis la couleur avec sa luminosité. */
export const banlanxColor = (v: BanlanxVersion, { r, g, b }: Rgb, percent: number): number[][] =>
  v === 2
    ? [[0xa0, 0x63, 0x01, 0xbe], [0xa0, 0x69, 0x04, r, g, b, level255(percent)]]
    : [[0x15, 0x01, 0x63], [0x13, 0x04, r, g, b, level255(percent)]];
export const banlanxBrightness = (v: BanlanxVersion, percent: number): number[] =>
  v === 2 ? [0xa0, 0x66, 0x01, level255(percent)] : [0x12, 0x01, level255(percent)];

// ── Keepsmile « nouvelle puce » (noms KS03~…) ─────────────────────────────────────────
// Source : themooer1/cheshire, hal/compilers/ks03_new. Service AFD0, écriture AFD1. Luminosité 0-254.

export const KEEPSMILE: BleProfile = { service: uuid16('afd0'), write: uuid16('afd1'), gapMs: 100 };
export const keepsmilePower = (on: boolean): number[] => [0x5b, on ? 0xf0 : 0x0f, 0x00, 0xb5];
export const keepsmileColor = ({ r, g, b }: Rgb, percent: number): number[] => [0x5a, 0x00, 0x01, r, g, b, 0x00, clamp((percent / 100) * 254, 0, 254), 0x00, 0xa5];

// ── Raingel / DoHome VC-BLELIGHT ──────────────────────────────────────────────────────
// Sources : agustinprod/vclights (protocole tiré de l'appli Raingel, MIT), Seventh-Void/raingel-led-hass (MIT),
// Francesco149/lucente. Annonce AF30, service AE30, écriture AE01 sans accusé, ni poignée de main ni somme de contrôle.
// Luminosité 0-100 (les deux pilotes testés ; vclights dit 0-255). À confirmer sur un vrai ruban.

export const RAINGEL: BleProfile = { service: uuid16('ae30'), write: uuid16('ae01'), gapMs: 50 };
export const raingelPower = (on: boolean): number[] => [0x01, on ? 0x01 : 0x00];
export const raingelColor = ({ r, g, b }: Rgb): number[] => [0x03, r, g, b, 0x00, 0x00, 0x00];
export const raingelBrightness = (percent: number): number[] => [0x02, clamp(percent, 0, 100)];

// ── Daybetter ─────────────────────────────────────────────────────────────────────────
// Source : grimsteel/daybetter-led-strip (MIT). Annonce C031, service E031, écriture A031. Trame A0, commande,
// longueur (3 + données), données, CRC-16/MODBUS petit-boutiste de tout ce qui précède. Luminosité 0-100. À confirmer.

export const DAYBETTER: BleProfile = { service: uuid16('e031'), write: uuid16('a031'), gapMs: 50 };

export function crc16Modbus(bytes: number[]): number {
  let crc = 0xffff;
  for (const b of bytes) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = crc & 1 ? (crc >> 1) ^ 0xa001 : crc >> 1;
  }
  return crc;
}
export function daybetterFrame(cmd: number, data: number[]): number[] {
  const body = [0xa0, cmd, 3 + data.length, ...data];
  const crc = crc16Modbus(body);
  return [...body, crc & 0xff, crc >> 8];
}
export const daybetterPower = (on: boolean): number[] => daybetterFrame(0x11, [on ? 1 : 0]);
export const daybetterColor = ({ r, g, b }: Rgb): number[] => daybetterFrame(0x15, [r, g, b]);
export const daybetterBrightness = (percent: number): number[] => daybetterFrame(0x13, [clamp(percent, 0, 100)]);

// ── Hello Fairy (guirlandes, rideaux) ─────────────────────────────────────────────────
// Sources : fil Home Assistant « Control Hello Fairy BLE string lights with esphome », nzrutman/hello_fairy_ble
// (pas de licence : protocole réécrit d'après la description, aucun code repris). Écriture sans accusé.
// Trame AA, commande, longueur, données, somme des octets précédents (mod 256). Couleur en TSV : teinte 0-359,
// saturation et valeur 0-1000, sur 2 octets gros-boutistes. Pas de commande de luminosité (c'est la valeur). À confirmer.

export const HELLO_FAIRY: BleProfile = {
  service: '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  write: '49535343-8841-43f4-a8d4-ecbe34729bb3',
  gapMs: 100,
};
function fairyFrame(cmd: number, data: number[]): number[] {
  const body = [0xaa, cmd, data.length, ...data];
  return [...body, body.reduce((a, b) => a + b, 0) & 0xff];
}
const be16 = (n: number): number[] => [(n >> 8) & 0xff, n & 0xff];
export const fairyPower = (on: boolean): number[] => fairyFrame(0x02, [on ? 1 : 0]);
/** Couleur à la luminosité voulue ; la valeur ne descend pas sous 1 % (0 n'est pas confirmé). */
export function fairyColor(rgb: Rgb, percent: number): number[] {
  const { h, s } = rgbToHsv(rgb);
  return fairyFrame(0x03, [0x01, ...be16(clamp(h, 0, 359)), ...be16(clamp(s * 1000, 0, 1000)), ...be16(clamp(percent * 10, 10, 1000))]);
}

// ── Contrôleurs sur « Nordic UART » (6e400001…) ───────────────────────────────────────
// HiLighting L7161 / L7183 (8none1/hilighting_homeassistant), DMRRBA (elkbledom, models.json), Moonside
// (laurenzse/Moonside-Lamp-BLE-Control, commandes en texte, écriture avec accusé).

const NUS_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
const NUS_WRITE = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
export const NUS: BleProfile = { service: NUS_SERVICE, write: NUS_WRITE, gapMs: 100 };
export const NUS_ACK: BleProfile = { ...NUS, withResponse: true };

export type NusKind = 'hilighting' | 'dmrrba' | 'moonside';
export const nusKind = (name: string): NusKind => (/^MOONSIDE/i.test(name) ? 'moonside' : /^DMRRBA/i.test(name) ? 'dmrrba' : 'hilighting');
const ascii = (text: string): number[] => Array.from(text, (c) => c.charCodeAt(0));
const pad3 = (n: number): string => String(clamp(n, 0, 999)).padStart(3, '0');

export function nusPower(kind: NusKind, on: boolean): number[] {
  if (kind === 'moonside') return ascii(on ? 'LEDON' : 'LEDOFF');
  return [kind === 'dmrrba' ? 0x5a : 0x55, 0x01, 0x02, on ? 1 : 0];
}
export function nusColor(kind: NusKind, { r, g, b }: Rgb): number[] {
  if (kind === 'moonside') return ascii(`COLOR${pad3(r)}${pad3(g)}${pad3(b)}`);
  return [kind === 'dmrrba' ? 0x5a : 0x55, 0x07, 0x01, r, g, b];
}
export function nusBrightness(kind: NusKind, percent: number): number[] {
  if (kind === 'moonside') return ascii(`BRIGH${pad3((percent / 100) * 120)}`);
  if (kind === 'dmrrba') return [0x5a, 0x03, 0x01, clamp(percent, 0, 100), 0x00];
  // HiLighting : 16 niveaux (0-15).
  return [0x55, 0x03, 0x01, 0xff, clamp((percent / 100) * 15, 0, 15)];
}
