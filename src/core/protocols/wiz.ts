/**
 * Philips WiZ (et marques sous licence WiZ : Philips Smart LED, Trio…), en local : JSON sur UDP 38899.
 * Source : sbidy/pywizlight (discovery.py, bulb.py) et l'intégration WiZ de Home Assistant.
 * Les firmwares récents (« env: pro ») refusent les commandes non signées : il faudrait la clé exportée depuis l'appli
 * WiZ (pywizlight, « Signed requests »), pas encore gérée.
 */
import { clamp, type Rgb } from './types';

export const WIZ_PORT = 38899;
/** Message de découverte de pywizlight (en broadcast, toutes les secondes) ; la réponse porte `result.mac`. */
export const WIZ_PROBE = '{"method":"registration","params":{"phoneMac":"AAAAAAAAAAAA","register":false,"phoneIp":"1.2.3.4","id":"1"}}';
export const WIZ_SYSTEM_CONFIG = '{"method":"getSystemConfig","params":{}}';

export interface WizReply {
  mac?: string;
  /** Nom du module (« ESP25_SHORGB_01 » pour un ruban) : dit ce qu'est la lampe. */
  moduleName?: string;
  /** Firmware qui exige des commandes signées. */
  signed?: boolean;
}

export function parseWizReply(text: string): WizReply | null {
  try {
    const j = JSON.parse(text) as { method?: string; env?: string; result?: { mac?: string; moduleName?: string } };
    if (!j.result || (j.method !== 'registration' && j.method !== 'getSystemConfig')) return null;
    return { mac: j.result.mac?.toUpperCase(), moduleName: j.result.moduleName, signed: j.env === 'pro' };
  } catch {
    return null;
  }
}

const pilot = (params: Record<string, number | boolean>): string => JSON.stringify({ method: 'setPilot', params });
export const wizPower = (on: boolean): string => pilot({ state: on });
/** WiZ n'accepte pas une luminosité sous 10 % (DEFAULT_MIN_DIMMING de pywizlight). */
const dimming = (percent: number): number => clamp(percent, 10, 100);
export const wizColor = ({ r, g, b }: Rgb, percent = 100): string => pilot({ state: true, r, g, b, dimming: dimming(percent) });
export const wizBrightness = (percent: number): string => pilot({ state: true, dimming: dimming(percent) });
export const wizWhite = (kelvin: number, percent = 100): string => pilot({ state: true, temp: clamp(kelvin, 2200, 6500), dimming: dimming(percent) });
/** Ruban ou ampoule, d'après le nom du module (« SHORGB », « SHRGB » = ruban ; « LIGHTSTRIP » aussi). */
export const wizIsStrip = (moduleName = ''): boolean => /strip|_SHO?RGB/i.test(moduleName);
