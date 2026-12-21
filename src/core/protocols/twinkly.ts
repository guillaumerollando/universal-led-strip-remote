/**
 * Twinkly (guirlandes et rideaux de LED), API locale « xled ». Sources : xled-docs (protocol_details, rest_api) et
 * jschlyter/ttls (client.py, bibliothèque de Home Assistant).
 * Jeton sans secret : POST login avec un défi aléatoire, puis POST verify ; le jeton vaut ~4 h.
 */
import type { HttpCall, Rgb } from './types';

export const TWINKLY_PORT = 5555;
/** Découverte : 0x01 puis « discover », en broadcast UDP 5555. */
export const TWINKLY_PROBE = [0x01, ...Array.from('discover', (c) => c.charCodeAt(0))];

/** Réponse : IP sur 4 octets (à l'envers), « OK », nom (« Twinkly_ABC123 »), octet nul. */
export function parseTwinklyReply(bytes: ArrayLike<number>): { ip: string; name: string } | null {
  if (bytes.length < 8 || bytes[4] !== 0x4f || bytes[5] !== 0x4b) return null;
  const ip = [bytes[3], bytes[2], bytes[1], bytes[0]].join('.');
  let name = '';
  for (let i = 6; i < bytes.length && bytes[i] !== 0; i++) name += String.fromCharCode(bytes[i]);
  return name ? { ip, name } : null;
}

const base = (api: 1 | 2): string => `/xled/v${api}`;
export const twinklyGestalt = (api: 1 | 2): HttpCall => ({ method: 'GET', path: `${base(api)}/gestalt` });
export const twinklyLogin = (api: 1 | 2, challenge: string): HttpCall => ({ method: 'POST', path: `${base(api)}/login`, body: { challenge } });
export const twinklyVerify = (api: 1 | 2, token: string): HttpCall => ({ method: 'POST', path: `${base(api)}/verify`, body: {}, headers: { 'X-Auth-Token': token } });

const authed = (call: HttpCall, token: string): HttpCall => ({ ...call, headers: { ...call.headers, 'X-Auth-Token': token } });
/** Mode : « off », « color », « movie » (l'animation enregistrée)… ; l'URL change avec l'API v2. */
export const twinklyMode = (api: 1 | 2, token: string, mode: string): HttpCall =>
  authed({ method: 'POST', path: `${base(api)}/${api === 1 ? 'led/mode' : 'application/mode'}`, body: { mode } }, token);
export const twinklyRead = (api: 1 | 2, token: string): HttpCall =>
  authed({ method: 'GET', path: `${base(api)}/${api === 1 ? 'led/mode' : 'application/mode'}` }, token);
export const twinklyColor = (api: 1 | 2, token: string, { r, g, b }: Rgb): HttpCall =>
  authed({ method: 'POST', path: `${base(api)}/led/color`, body: { red: r, green: g, blue: b } }, token);
export const twinklyBrightness = (api: 1 | 2, token: string, percent: number): HttpCall =>
  authed(
    { method: 'POST', path: `${base(api)}/led/out/brightness`, body: { ...(api >= 2 ? { mode: 'enabled' } : {}), type: 'A', value: Math.max(0, Math.min(100, Math.round(percent))) } },
    token,
  );
