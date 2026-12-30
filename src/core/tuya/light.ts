/**
 * Une lumière Tuya : quels numéros de réglage (« DP ») commandent la marche, le mode, la luminosité, le blanc et la
 * couleur, et dans quel format. Le compte Smart Life donne la correspondance exacte ; à défaut, les deux jeux habituels
 * (tinytuya, BulbDevice.py) : ancien (1 à 5) et récent (20 à 24).
 */
import { rgbToHsv } from '../color';
import { clamp, dim, type Rgb } from '../protocols/types';
import type { Dps } from './session';

export interface TuyaMap {
  power: string;
  mode?: string;
  /** [numéro, minimum, maximum] */
  bright?: [string, number, number];
  /** [numéro, maximum] : 0 = le plus chaud. */
  temp?: [string, number];
  /** [numéro, format] : `hsv16` = HHHHSSSSVVVV (0-360, 0-1000, 0-1000) ; `rgb8` = RRGGBBHHHHSSVV. */
  color?: [string, 'hsv16' | 'rgb8'];
}

export const OLD_MAP: TuyaMap = { power: '1', mode: '2', bright: ['3', 25, 255], temp: ['4', 255], color: ['5', 'rgb8'] };
export const NEW_MAP: TuyaMap = { power: '20', mode: '21', bright: ['22', 10, 1000], temp: ['23', 1000], color: ['24', 'hsv16'] };

/** Une fonction d'un appareil, telle que le compte la décrit (`values` : bornes en JSON). */
export interface TuyaFunction {
  code: string;
  values?: string;
}
export interface TuyaRelation {
  dpId: number;
  statusCode: string;
}

const bounds = (f?: TuyaFunction): Record<string, unknown> => {
  try {
    const j: unknown = JSON.parse(f?.values || '{}');
    return j && typeof j === 'object' ? (j as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};
const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** Correspondance lue sur le compte ; `undefined` si ce n'est pas une lumière (pas de `switch_led`). */
export function mapFromAccount(functions: TuyaFunction[], relations: TuyaRelation[]): TuyaMap | undefined {
  const find = (...codes: string[]): { id: string; fn?: TuyaFunction; code: string } | undefined => {
    for (const code of codes) {
      const r = relations.find((x) => x.statusCode === code);
      if (r) return { id: String(r.dpId), code, fn: functions.find((f) => f.code === code) };
    }
    return undefined;
  };
  const power = find('switch_led');
  if (!power) return undefined;
  const mode = find('work_mode');
  const bright = find('bright_value_v2', 'bright_value');
  const temp = find('temp_value_v2', 'temp_value');
  const color = find('colour_data_v2', 'colour_data');
  const recent = Number(power.id) >= 20;
  const base = recent ? NEW_MAP : OLD_MAP;
  const map: TuyaMap = { power: power.id };
  if (mode) map.mode = mode.id;
  if (bright) {
    const b = bounds(bright.fn);
    map.bright = [bright.id, num(b.min, base.bright![1]), num(b.max, base.bright![2])];
  }
  if (temp) map.temp = [temp.id, num(bounds(temp.fn).max, base.temp![1])];
  if (color) {
    const s = bounds(color.fn).s as { max?: unknown } | undefined;
    map.color = [color.id, num(s?.max, color.code === 'colour_data_v2' || recent ? 1000 : 255) > 255 ? 'hsv16' : 'rgb8'];
  }
  return map;
}

/** Correspondance devinée d'après les réglages lus sur la lampe. */
export function mapFromDps(dps: Dps): TuyaMap | undefined {
  const base = typeof dps['20'] === 'boolean' ? NEW_MAP : typeof dps['1'] === 'boolean' && typeof dps['2'] === 'string' ? OLD_MAP : undefined;
  if (!base) return undefined;
  const map: TuyaMap = { power: base.power };
  if (base.mode! in dps) map.mode = base.mode;
  if (base.bright![0] in dps) map.bright = base.bright;
  if (base.temp![0] in dps) map.temp = base.temp;
  const color = dps[base.color![0]];
  if (typeof color === 'string') map.color = [base.color![0], color.length === 14 ? 'rgb8' : color.length === 12 ? 'hsv16' : base.color![1]];
  return map;
}

/** Relit la correspondance gardée avec l'appareil. */
export function readMap(text: string | undefined): TuyaMap | undefined {
  try {
    const m = JSON.parse(text ?? '') as TuyaMap;
    return m && typeof m.power === 'string' ? m : undefined;
  } catch {
    return undefined;
  }
}

const hex = (v: number, digits: number): string => Math.round(v).toString(16).padStart(digits, '0');

function colorValue(format: 'hsv16' | 'rgb8', rgb: Rgb, percent: number): string {
  const { h, s, v } = rgbToHsv(rgb);
  // Jamais au noir : la lampe serait « allumée » sans éclairer.
  const level = Math.max(0.01, (v * clamp(percent, 1, 100)) / 100);
  if (format === 'hsv16') return hex(h, 4) + hex(s * 1000, 4) + hex(level * 1000, 4);
  const c = dim(rgb, percent);
  return hex(c.r, 2) + hex(c.g, 2) + hex(c.b, 2) + hex(h, 4) + hex(s * 255, 2) + hex(level * 255, 2);
}

const brightValue = ([, min, max]: [string, number, number], percent: number): number => Math.round(min + ((max - min) * (clamp(percent, 1, 100) - 1)) / 99);

export const tuyaPower = (m: TuyaMap, on: boolean): Dps => ({ [m.power]: on });
export function tuyaColor(m: TuyaMap, rgb: Rgb, percent = 100): Dps {
  if (!m.color) return {};
  return { [m.power]: true, ...(m.mode ? { [m.mode]: 'colour' } : {}), [m.color[0]]: colorValue(m.color[1], rgb, percent) };
}
export const WARMEST = 2700;
export const COLDEST = 6500;
export function tuyaWhite(m: TuyaMap, kelvin: number, percent = 100): Dps {
  const cold = (Math.min(COLDEST, Math.max(WARMEST, kelvin)) - WARMEST) / (COLDEST - WARMEST);
  return {
    [m.power]: true,
    ...(m.mode ? { [m.mode]: 'white' } : {}),
    ...(m.bright ? { [m.bright[0]]: brightValue(m.bright, percent) } : {}),
    ...(m.temp ? { [m.temp[0]]: Math.round(cold * m.temp[1]) } : {}),
  };
}
/** Luminosité : en couleur, elle fait partie de la couleur ; en blanc, c'est un réglage à part. */
export function tuyaBrightness(m: TuyaMap, percent: number, rgb?: Rgb): Dps {
  if (m.color && (rgb || !m.bright)) return tuyaColor(m, rgb ?? { r: 255, g: 255, b: 255 }, percent);
  return m.bright ? { [m.power]: true, ...(m.mode ? { [m.mode]: 'white' } : {}), [m.bright[0]]: brightValue(m.bright, percent) } : {};
}
export const tuyaOn = (m: TuyaMap, dps: Dps | undefined): boolean | undefined => {
  const v = dps?.[m.power];
  return typeof v === 'boolean' ? v : undefined;
};
