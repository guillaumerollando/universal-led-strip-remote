/**
 * Relier Smart Life par QR code (« device sharing » de Tuya, la connexion de l'intégration Home Assistant), le temps de
 * lire les lumières du compte et leur clé locale. Ensuite tout se passe sur le réseau de la maison : aucun jeton n'est
 * gardé. Format : SDK officiel `tuya-device-sharing-sdk` (user.py, customerapi.py, device.py) ; chiffrement et signature
 * vérifiés contre lui (`__tests__/cloud.test.ts`).
 */
import { gcm } from '@noble/ciphers/aes.js';
import { hmac } from '@noble/hashes/hmac.js';
import { md5 } from '@noble/hashes/legacy.js';
import { sha256 } from '@noble/hashes/sha2.js';

import { ascii, fromUtf8, hex, utf8 } from './bytes';
import { mapFromAccount, type TuyaFunction, type TuyaMap, type TuyaRelation } from './light';

const LOGIN = 'https://apigw.iotbing.com/v1.0/m/life/home-assistant/qrcode/tokens';

export interface TuyaLogin {
  endpoint: string;
  accessToken: string;
  refreshToken: string;
  terminalId: string;
}

/** Une lumière du compte, prête à être pilotée en local. */
export interface TuyaLight {
  id: string;
  name: string;
  key: string;
  product: string;
  category: string;
  /** Absente si le compte ne l'a pas donnée : on la lira sur la lampe. */
  map?: TuyaMap;
}

export class TuyaCloudError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

type Fetch = (url: string, init: { method: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

const b64 = (b: Uint8Array): string => btoa(String.fromCharCode(...b));
const unb64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

const NONCE_CHARS = 'ABCDEFGHJKMNPQRSTWXYZabcdefhijkmnprstwxyz2345678';
const pick = (n: number, from: string): string => Array.from({ length: n }, () => from[Math.floor(Math.random() * from.length)]).join('');
const uuid = (): string => 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => pick(1, '0123456789abcdef'));

export const requestKeys = (rid: string, refreshToken: string): { hashKey: string; secret: string } => {
  const hashKey = hex(md5(utf8(rid + refreshToken)));
  return { hashKey, secret: hex(hmac(sha256, utf8(rid), utf8(hashKey))).slice(0, 16) };
};
export const encryptData = (text: string, secret: string, nonce = pick(12, NONCE_CHARS)): string =>
  b64(ascii(nonce)) + b64(gcm(ascii(secret), ascii(nonce)).encrypt(utf8(text)));
export function decryptData(data: string, secret: string): string {
  const raw = unb64(data);
  return fromUtf8(gcm(ascii(secret), raw.slice(0, 12)).decrypt(raw.slice(12)));
}
export function signRequest(hashKey: string, headers: Record<string, string>, query = '', body = ''): string {
  const head = ['X-appKey', 'X-requestId', 'X-sid', 'X-time', 'X-token'].filter((h) => headers[h]).map((h) => `${h}=${headers[h]}`);
  return hex(hmac(sha256, utf8(hashKey), utf8(head.join('||') + query + body)));
}

/** Ce que le QR code contient : seul le lecteur de Smart Life (ou Tuya Smart) le comprend. */
export const qrText = (token: string): string => `tuyaSmart--qrLogin?token=${token}`;

interface Reply {
  success?: boolean;
  code?: string | number;
  t?: number;
  result?: unknown;
}

export function tuyaCloud(clientId: string, schema: string, fetchIt: Fetch) {
  const id = encodeURIComponent(clientId);

  async function call(login: TuyaLogin, method: 'GET' | 'POST', path: string, params?: Record<string, string>, body?: Record<string, string>): Promise<unknown> {
    const rid = uuid();
    const { hashKey, secret } = requestKeys(rid, login.refreshToken);
    const query = params ? encryptData(JSON.stringify(params), secret) : '';
    const sent = body ? encryptData(JSON.stringify(body), secret) : '';
    const headers: Record<string, string> = { 'X-appKey': clientId, 'X-requestId': rid, 'X-sid': '', 'X-time': String(Date.now()), 'X-token': login.accessToken };
    headers['X-sign'] = signRequest(hashKey, headers, query, sent);
    if (sent) headers['Content-Type'] = 'application/json';
    const res = await fetchIt(login.endpoint + path + (query ? `?encdata=${encodeURIComponent(query)}` : ''), {
      method,
      headers,
      body: sent ? JSON.stringify({ encdata: sent }) : undefined,
    });
    if (!res.ok) throw new TuyaCloudError('HTTP');
    const reply = (await res.json()) as Reply;
    if (!reply.success) throw new TuyaCloudError(String(reply.code ?? '?'));
    if (typeof reply.result !== 'string') return reply.result;
    const text = decryptData(reply.result, secret);
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return text;
    }
  }

  /** La correspondance des réglages ; `null` : ce n'est pas une lumière. */
  async function mapOf(login: TuyaLogin, deviceId: string): Promise<TuyaMap | null | undefined> {
    try {
      const [spec, status] = (await Promise.all([
        call(login, 'GET', `/v1.1/m/life/${deviceId}/specifications`),
        call(login, 'GET', `/v1.0/m/life/devices/${deviceId}/status`),
      ])) as [{ functions?: TuyaFunction[] }, { dpStatusRelationDTOS?: TuyaRelation[] }];
      const relations = status?.dpStatusRelationDTOS ?? [];
      return relations.length ? (mapFromAccount(spec?.functions ?? [], relations) ?? null) : undefined;
    } catch {
      return undefined;
    }
  }

  return {
    /** Demande un QR code pour ce « User Code » ; échoue avec `USERCODE_INCORRECT` s'il est faux. */
    async askQr(userCode: string): Promise<string> {
      const res = await fetchIt(`${LOGIN}?clientid=${id}&usercode=${encodeURIComponent(userCode)}&schema=${encodeURIComponent(schema)}`, { method: 'POST' });
      const reply = (await res.json()) as Reply;
      const token = (reply.result as { qrcode?: string } | undefined)?.qrcode;
      if (!reply.success || !token) throw new TuyaCloudError(String(reply.code ?? '?'));
      return token;
    },

    /** Le QR code a-t-il été accepté dans Smart Life ? `null` : pas encore. */
    async login(token: string, userCode: string): Promise<TuyaLogin | null> {
      const res = await fetchIt(`${LOGIN}/${encodeURIComponent(token)}?clientid=${id}&usercode=${encodeURIComponent(userCode)}`, { method: 'GET' });
      const reply = (await res.json()) as Reply;
      const r = reply.result as { access_token?: string; refresh_token?: string; terminal_id?: string; endpoint?: string } | undefined;
      if (!reply.success || !r?.access_token || !r.refresh_token || !r.endpoint?.startsWith('https://')) return null;
      return { endpoint: r.endpoint.replace(/\/+$/, ''), accessToken: r.access_token, refreshToken: r.refresh_token, terminalId: r.terminal_id ?? '' };
    },

    /**
     * Les lumières du compte ; `others` : les identifiants du reste (prises, capteurs, et ce qui passe par une passerelle
     * Zigbee ou Bluetooth), que l'appli ne pilote pas.
     */
    async lights(login: TuyaLogin): Promise<{ lights: TuyaLight[]; others: string[] }> {
      const homes = (await call(login, 'GET', '/v1.0/m/life/users/homes')) as { ownerId: string | number }[] | undefined;
      const found = new Map<string, TuyaLight>();
      const others = new Set<string>();
      for (const home of homes ?? []) {
        type Device = { id: string; name?: string; local_key?: string; category?: string; product_name?: string; sub?: boolean };
        const devices = ((await call(login, 'GET', '/v1.0/m/life/ha/home/devices', { homeId: String(home.ownerId) })) as Device[] | undefined) ?? [];
        await Promise.all(
          devices.map(async (d) => {
            if (!d.local_key || d.sub) return void others.add(d.id);
            const map = await mapOf(login, d.id);
            if (map === null || (!map && !LIGHT_CATEGORIES.includes(d.category ?? ''))) return void others.add(d.id);
            found.set(d.id, { id: d.id, name: d.name ?? '', key: d.local_key, product: d.product_name ?? '', category: d.category ?? '', map });
          }),
        );
      }
      return { lights: [...found.values()], others: [...others] };
    },

    /** Coupe l'accès au compte : l'appli n'en a plus besoin. */
    async logout(login: TuyaLogin): Promise<void> {
      await call(login, 'POST', '/v1.0/m/token/terminal/expire', undefined, { accessToken: login.accessToken, terminalId: login.terminalId });
    },
  };
}

/** Catégories Tuya des lumières (ampoule, ruban, guirlande, plafonnier, ambiance, plafonnier à ventilateur, extérieur…). */
const LIGHT_CATEGORIES = ['dj', 'dd', 'dc', 'xdd', 'fwd', 'fsd', 'gyd', 'tyndj', 'mbd', 'tydj', 'dsd', 'sxd'];
