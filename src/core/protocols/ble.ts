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

export const TRIONES: BleProfile = { service: uuid16('ffd5'), write: uuid16('ffd9') };

export const trionesPower = (on: boolean): number[] => [0xcc, on ? 0x23 : 0x24, 0x33];
export const trionesColor = ({ r, g, b }: Rgb): number[] => [0x56, r, g, b, 0x00, 0xf0, 0xaa];
/** Effet intégré (codes 0x25 à 0x38, voir `presets.ts`) et sa vitesse. */
export const trionesEffect = (code: number, speedPercent = 55): number[] => [0xbb, code, lednetDelay(speedPercent), 0x44];

// ── Magic Home en Bluetooth : Zengge (noms LEDnetWF, LEDBLE…) ──────────────────────────
// Source : flux_led / led-ble. Service FFFF, écriture FF01. Les messages Magic Home (voir `magicHome.ts`)
// sont emballés dans une enveloppe : 00, compteur, 80 00, longueur sur 2 octets, longueur + 1, 0B, message.

export const ZENGGE: BleProfile = { service: uuid16('ffff'), write: uuid16('ff01') };

export function zenggeWrap(inner: number[], counter: number): number[] {
  const len = inner.length;
  return [0x00, counter & 0xff, 0x80, 0x00, (len >> 8) & 0xff, len & 0xff, (len + 1) & 0xff, 0x0b, ...inner];
}

/** Couleur en teinte / saturation / valeur (contrôleurs Zengge récents, commande 0x3B). À confirmer. */
export function zenggeHsv(rgb: Rgb): number[] {
  const { h, s, v } = rgbToHsv(rgb);
  const body = [0x3b, 0xa1, clamp(h / 2, 0, 180), clamp(s * 100, 0, 100), clamp(v * 100, 0, 100), 0, 0, 0, 0, 0, 0, 0];
  return [...body, checksum(body)];
}

// ── SP110E et cousins (rubans à pixels, noms SP1xxE) ──────────────────────────────────
// Source : SP110E-HASS, sp110e (npm). Service FFE0, écriture FFE1, commandes de 4 octets [a, b, c, code].

export const SP110E: BleProfile = { service: uuid16('ffe0'), write: uuid16('ffe1') };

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
