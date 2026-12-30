/**
 * Lumières Tuya (Smart Life) : on relie le compte une fois par QR code pour recevoir leurs clés, puis l'appli leur parle
 * directement sur le Wi-Fi. Les clés restent sur le téléphone ; l'accès au compte est rendu aussitôt.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import type { DetectedDevice } from '../core/identify';
import { tuyaCloud, TuyaCloudError, type TuyaLight, type TuyaLogin } from '../core/tuya/cloud';
import { TUYA_CLIENT_ID, TUYA_SCHEMA } from '../core/tuya/config';
import { mapFromDps } from '../core/tuya/light';
import { asVersion, TuyaKeyError, TuyaRefused, TuyaSession, TUYA_TCP_PORT } from '../core/tuya/session';
import { t as tr } from '../i18n';
import { noAnswer, tcpLink } from './net';
import { getDevice, updateDevice } from './store';

// ── Les clés reçues ────────────────────────────────────────────────────────────────

const KEYS = 'ledstrip.tuya.v1';
interface Known {
  lights: Record<string, TuyaLight>;
  /** Le reste du compte (prises, capteurs) : on ne propose plus de les relier. */
  others: string[];
}
let known: Known | null = null;

async function load(): Promise<Known> {
  if (!known) {
    const raw = await AsyncStorage.getItem(KEYS).catch(() => null);
    known = raw ? (JSON.parse(raw) as Known) : { lights: {}, others: [] };
  }
  return known;
}

const metaOf = (l: TuyaLight): Record<string, string> => ({
  localKey: l.key,
  product: l.product,
  category: l.category,
  ...(l.map ? { map: JSON.stringify(l.map) } : {}),
});

/** L'appareil trouvé sur le réseau, avec son nom et sa clé si Smart Life les a déjà donnés. */
export async function withTuyaKey(d: DetectedDevice): Promise<DetectedDevice> {
  const id = d.tuyaId;
  if (!id) return d;
  const all = await load();
  const light = all.lights[id];
  if (!light) return all.others.includes(id) ? { ...d, meta: { ...d.meta, notLight: '1' } } : d;
  const full: DetectedDevice = { ...d, rawName: light.name || d.rawName, meta: { ...d.meta, ...metaOf(light) } };
  if (light.map) return full;
  // Le compte n'a pas dit comment la régler : on le lit sur la lumière.
  const map = await tuyaSend(full, async (s) => mapFromDps((await s.query()) ?? {})).catch(() => undefined);
  if (!map) return full;
  light.map = map;
  await AsyncStorage.setItem(KEYS, JSON.stringify(all));
  return { ...full, meta: { ...full.meta, ...metaOf(light) } };
}

// ── Relier Smart Life ──────────────────────────────────────────────────────────────

const inTime = async (url: string, init: RequestInit): Promise<Response> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
};
const cloud = tuyaCloud(TUYA_CLIENT_ID, TUYA_SCHEMA, inTime);

/** Demande le QR code à faire lire à Smart Life ; `wrong-code` : ce code n'existe pas. */
export async function askSmartLifeQr(userCode: string): Promise<{ token: string } | 'wrong-code'> {
  try {
    return { token: await cloud.askQr(userCode) };
  } catch (e) {
    if (e instanceof TuyaCloudError && e.code === 'USERCODE_INCORRECT') return 'wrong-code';
    throw new Error(tr('Smart Life ne répond pas. Vérifie ta connexion Internet et réessaie.'));
  }
}

/** Le QR code a-t-il été accepté ? `null` : pas encore (ou pas de réseau à cet instant). */
export const smartLifeAccepted = (token: string, userCode: string): Promise<TuyaLogin | null> => cloud.login(token, userCode).catch(() => null);

/** Reçoit les lumières du compte, garde leurs clés, rend l'accès. Renvoie combien il y en a. */
export async function receiveLights(login: TuyaLogin): Promise<number> {
  const got = await cloud.lights(login).catch(() => {
    throw new Error(tr('Smart Life ne répond pas. Vérifie ta connexion Internet et réessaie.'));
  });
  void cloud.logout(login).catch(() => undefined);
  const all = await load();
  known = {
    lights: { ...all.lights, ...Object.fromEntries(got.lights.map((l) => [l.id, l])) },
    others: [...new Set([...all.others, ...got.others])].filter((id) => !got.lights.some((l) => l.id === id)),
  };
  await AsyncStorage.setItem(KEYS, JSON.stringify(known));
  // Lumières déjà ajoutées : leur clé a pu changer (réinstallées dans Smart Life).
  for (const l of got.lights) {
    const saved = getDevice(`tuya:${l.id}`);
    if (saved) await updateDevice(saved.key, { meta: { ...saved.meta, ...metaOf(l) } });
  }
  return got.lights.length;
}

// ── Leur parler ────────────────────────────────────────────────────────────────────

/** La lumière n'accepte plus notre clé : il faut relier Smart Life à nouveau. */
export class SmartLifeExpired extends Error {}

interface Open {
  session: TuyaSession;
  timer?: ReturnType<typeof setTimeout>;
}
const opened = new Map<string, Open>();
const queues = new Map<string, Promise<unknown>>();
/** Une lumière Tuya n'accepte souvent qu'une connexion : on la garde le temps d'un geste, puis on la rend. */
const KEEP_MS = 4000;

type TuyaTarget = { key: string; address: string; model?: string; meta?: Record<string, string> };

function drop(slot: string): void {
  const o = opened.get(slot);
  if (!o) return;
  clearTimeout(o.timer);
  opened.delete(slot);
  o.session.close();
}

async function connect(d: TuyaTarget): Promise<TuyaSession> {
  // Sans version annoncée, la plus répandue ; trop ancienne (3.1) : l'appli ne sait pas lui parler.
  const version = asVersion(d.model ?? '3.3');
  if (!version) throw new Error(tr('L’appli ne sait pas encore allumer cet appareil.'));
  const link = await tcpLink(d.address, TUYA_TCP_PORT);
  try {
    return await TuyaSession.open(link, d.key.replace(/^tuya:/, ''), d.meta?.localKey ?? '', version);
  } catch (e) {
    link.close();
    throw e;
  }
}

/** Fait un échange avec la lumière, un à la fois, sur la connexion en cours ou sur une neuve. */
export function tuyaSend<T>(d: TuyaTarget, job: (s: TuyaSession) => Promise<T>): Promise<T> {
  // Adresse, version ou clé changées : autre connexion.
  const slot = [d.key, d.address, d.model, d.meta?.localKey].join('|');
  const run = async (): Promise<T> => {
    for (;;) {
      const reused = opened.get(slot);
      clearTimeout(reused?.timer);
      try {
        const o: Open = reused ?? { session: await connect(d) };
        opened.set(slot, o);
        const result = await job(o.session);
        o.timer = setTimeout(() => drop(slot), KEEP_MS);
        return result;
      } catch (e) {
        drop(slot);
        if (e instanceof TuyaRefused) throw new Error(tr('La lumière n’a pas suivi. Réessaie.'));
        // Connexion gardée mais coupée entre-temps par la lumière : on recommence une fois avec une neuve.
        if (reused) continue;
        if (e instanceof TuyaKeyError) throw new SmartLifeExpired(tr('La lumière ne reconnaît plus l’appli. Relie Smart Life à nouveau.'));
        throw noAnswer();
      }
    }
  };
  const before = queues.get(d.key) ?? Promise.resolve();
  const next = before.catch(() => undefined).then(run);
  queues.set(d.key, next.catch(() => undefined));
  return next;
}
