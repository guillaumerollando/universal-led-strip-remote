/**
 * TP-Link Kasa, protocole « historique » (rubans KL400/KL420/KL430, ampoules KL1xx) : JSON chiffré en XOR.
 * Source : python-kasa (discover.py, transports/xortransport.py, iot/iotlightstrip.py, iot/iotbulb.py).
 * Les appareils récents passés au chiffrement KLAP (compte TP-Link) ne répondent pas à ce protocole.
 */
import type { Rgb } from './types';
import { rgbToHsv } from '../color';

export const KASA_PORT = 9999;

/** UTF-8 sans Buffer (le cœur reste pur) : même procédé que `tcp()` dans services/net.ts. */
const utf8 = (text: string): number[] => Array.from(unescape(encodeURIComponent(text)), (c) => c.charCodeAt(0));
const fromUtf8 = (bytes: number[]): string => {
  const raw = String.fromCharCode(...bytes);
  try {
    return decodeURIComponent(escape(raw));
  } catch {
    return raw;
  }
};

/** Chiffrement XOR à clé roulante : clé initiale 171, chaque octet chiffré devient la clé du suivant. */
export function kasaEncrypt(text: string): number[] {
  let key = 171;
  return utf8(text).map((b) => {
    key = key ^ b;
    return key;
  });
}
export function kasaDecrypt(bytes: ArrayLike<number>): string {
  let key = 171;
  const out: number[] = [];
  for (let i = 0; i < bytes.length; i++) {
    out.push(key ^ bytes[i]);
    key = bytes[i];
  }
  return fromUtf8(out);
}
/** En TCP, chaque message est précédé de sa longueur (4 octets, gros-boutiste). */
export function kasaTcpFrame(text: string): number[] {
  const body = kasaEncrypt(text);
  const n = body.length;
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff, ...body];
}

export const KASA_PROBE = '{"system":{"get_sysinfo":{}}}';

export interface KasaInfo {
  id: string;
  alias: string;
  model: string;
  strip: boolean;
  color: boolean;
}

/** Réponse à la découverte (UDP, sans longueur) : seulement les lumières (pas les prises). */
export function parseKasaReply(bytes: ArrayLike<number>): KasaInfo | null {
  try {
    const j = JSON.parse(kasaDecrypt(bytes)) as {
      system?: { get_sysinfo?: { alias?: string; model?: string; mic_type?: string; is_color?: number; light_state?: unknown; deviceId?: string; mic_mac?: string; mac?: string } };
    };
    const s = j.system?.get_sysinfo;
    if (!s) return null;
    const type = s.mic_type ?? '';
    if (!s.light_state && !/BULB|LIGHTSTRIP/i.test(type)) return null;
    return {
      id: (s.deviceId ?? s.mic_mac ?? s.mac ?? '').replace(/[:-]/g, '').toUpperCase(),
      alias: s.alias ?? 'Kasa',
      model: (s.model ?? '').replace(/\(.*\)/, ''),
      strip: /LIGHTSTRIP/i.test(type) || /^KL4/i.test(s.model ?? ''),
      color: s.is_color === 1,
    };
  } catch {
    return null;
  }
}

/** Commande d'état lumineux : service et méthode diffèrent entre rubans et ampoules. */
function lightState(strip: boolean, state: Record<string, number>): string {
  return JSON.stringify(
    strip
      ? { 'smartlife.iot.lightStrip': { set_light_state: state } }
      : { 'smartlife.iot.smartbulb.lightingservice': { transition_light_state: { ...state, transition_period: 0 } } },
  );
}
export const kasaPower = (strip: boolean, on: boolean): string => lightState(strip, { on_off: on ? 1 : 0 });
export function kasaColor(strip: boolean, rgb: Rgb, percent = 100): string {
  const { h, s } = rgbToHsv(rgb);
  return lightState(strip, { on_off: 1, hue: Math.round(h) % 360, saturation: Math.round(s * 100), brightness: Math.max(1, Math.round(percent)), color_temp: 0 });
}
export const kasaBrightness = (strip: boolean, percent: number): string => lightState(strip, { on_off: 1, brightness: Math.max(1, Math.round(percent)) });
export const kasaWhite = (strip: boolean, kelvin: number, percent = 100): string =>
  lightState(strip, { on_off: 1, color_temp: Math.round(Math.min(6500, Math.max(2500, kelvin))), brightness: Math.max(1, Math.round(percent)) });
