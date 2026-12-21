/**
 * Ce que répond chaque lumière Wi-Fi quand on lui demande si elle est allumée, et ses refus déguisés en succès. L'appli
 * n'affiche « allumé » qu'après l'avoir vérifié (2026-12-21 : un ruban éteint s'affichait allumé). `undefined` : illisible.
 */
import type { HttpCall } from './types';
import { ELGATO_PORT, NANOLEAF_PORT, type ShellyKind } from './wifi';
import { twinklyRead } from './twinkly';

const get = (path: string, port?: number): HttpCall => ({ method: 'GET', path, ...(port ? { port } : {}) });
type Json = Record<string, unknown> | null | undefined;
const obj = (x: unknown): Json => (x && typeof x === 'object' ? (x as Json) : undefined);
const bool = (x: unknown): boolean | undefined => (typeof x === 'boolean' ? x : undefined);

export const WLED_STATE = get('/json/state');
export const wledOn = (j: unknown): boolean | undefined => bool(obj(j)?.on);

export const TASMOTA_STATE = get(`/cm?cmnd=${encodeURIComponent('Status 11')}`);
/** `POWER`, ou `POWER1` quand l'appareil a plusieurs sorties ; direct, ou dans `StatusSTS`. */
export function tasmotaOn(j: unknown): boolean | undefined {
  const o = obj(obj(j)?.StatusSTS) ?? obj(j);
  const v = o?.POWER ?? o?.POWER1;
  return v === 'ON' ? true : v === 'OFF' ? false : undefined;
}
/** Commande inconnue, ou mot de passe exigé : Tasmota répond quand même « 200 ». */
export const tasmotaRefused = (j: unknown): boolean => obj(j)?.WARNING !== undefined || obj(j)?.Command !== undefined;

export const shellyState = (kind: ShellyKind): HttpCall => get(kind === 'gen1' ? '/color/0' : `/rpc/${kind === 'rgb' ? 'RGB' : 'RGBW'}.GetStatus?id=0`);
export const shellyOn = (j: unknown): boolean | undefined => bool(obj(j)?.ison) ?? bool(obj(j)?.output);

export const hueLight = (user: string, id: string): HttpCall => get(`/api/${user}/lights/${id}`);
/** Lampe débranchée : le pont accepte l'ordre mais la dit « injoignable ». */
export const hueUnreachable = (j: unknown): boolean => obj(obj(j)?.state)?.reachable === false;
export const hueOn = (j: unknown): boolean | undefined => bool(obj(obj(j)?.state)?.on);
/** Le pont répond « 200 » même quand il refuse : `[{"error":{…}}]`. */
export const hueRefused = (j: unknown): boolean => Array.isArray(j) && j.length > 0 && j.every((x) => obj(x)?.error !== undefined);

export const nanoleafState = (token: string): HttpCall => get(`/api/v1/${token}/state/on`, NANOLEAF_PORT);
export const nanoleafOn = (j: unknown): boolean | undefined => bool(obj(j)?.value);

export const ELGATO_STATE = get('/elgato/lights', ELGATO_PORT);
export function elgatoOn(j: unknown): boolean | undefined {
  const lights = obj(j)?.lights;
  const on = Array.isArray(lights) ? obj(lights[0])?.on : undefined;
  return on === 1 ? true : on === 0 ? false : undefined;
}

export const esphomeState = (id: string): HttpCall => get(`/light/${encodeURIComponent(id)}`);
export function esphomeOn(j: unknown): boolean | undefined {
  const s = obj(j)?.state;
  return s === 'ON' ? true : s === 'OFF' ? false : undefined;
}

export const twinklyState = (api: 1 | 2, token: string): HttpCall => twinklyRead(api, token);
export function twinklyOn(j: unknown): boolean | undefined {
  const mode = obj(j)?.mode;
  return typeof mode === 'string' ? mode !== 'off' : undefined;
}
/** Code 1000 : accepté ; tout autre code est un refus. */
export const twinklyRefused = (j: unknown): boolean => typeof obj(j)?.code === 'number' && obj(j)!.code !== 1000;

export const YEELIGHT_STATE = '{"id":9999,"method":"get_prop","params":["power"]}\r\n';
export function yeelightOn(reply: string): boolean | undefined {
  const m = /"result"\s*:\s*\[\s*"(on|off)"/.exec(reply);
  return m ? m[1] === 'on' : undefined;
}

export const WIZ_STATE = '{"method":"getPilot","params":{}}';
/** Réponse WiZ : état lu, refus, ou autre chose (découverte, message d'un autre appareil). */
export function parseWizState(text: string): { on?: boolean; refused: boolean; method?: string } | undefined {
  try {
    const j = JSON.parse(text) as { method?: string; error?: unknown; result?: { state?: boolean; success?: boolean } };
    return { method: j.method, on: bool(j.result?.state), refused: j.error !== undefined || j.result?.success === false };
  } catch {
    return undefined;
  }
}

export const GOVEE_STATE = '{"msg":{"cmd":"devStatus","data":{}}}';
export function goveeOn(text: string): boolean | undefined {
  try {
    const m = (JSON.parse(text) as { msg?: { cmd?: string; data?: { onOff?: number } } }).msg;
    return m?.cmd === 'devStatus' && (m.data?.onOff === 1 || m.data?.onOff === 0) ? m.data.onOff === 1 : undefined;
  } catch {
    return undefined;
  }
}

/** Kasa : la réponse peut être coupée, on ne lit que ce qui compte. */
export function kasaState(text: string): { on?: boolean; refused: boolean } {
  const on = /"on_off"\s*:\s*([01])/.exec(text)?.[1];
  const err = /"err_code"\s*:\s*(-?\d+)/.exec(text)?.[1];
  return { on: on === undefined ? undefined : on === '1', refused: err !== undefined && err !== '0' };
}
