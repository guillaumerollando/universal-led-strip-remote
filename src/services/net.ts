import { Buffer } from 'buffer';
import dgram from 'react-native-udp';

import type { HttpCall } from '../core/protocols/types';
import type { Link } from '../core/tuya/session';
import native from '../../modules/led-strip-native/src';
import { t } from '../i18n';

export const noAnswer = (): Error => new Error(t('Pas de réponse : vérifie qu’il est allumé et sur le même Wi-Fi.'));

/**
 * Trace des ordres Tasmota / OpenBeken et de leur réponse dans le journal du téléphone (rien ne part ailleurs) : le
 * 2026-12-21, impossible de savoir ce que le ruban avait répondu. Seulement `/cm` : les autres chemins portent des clés.
 */
function note(ip: string, call: HttpCall, started: number, result: string): void {
  if (!call.path.startsWith('/cm?') || call.path.includes('Status')) return;
  console.info(`[ruban] ${ip} ${decodeURIComponent(call.path.slice(9))} → ${Date.now() - started} ms ${result}`);
}

/** Requête HTTP locale avec délai court ; renvoie le JSON (ou le texte) de la réponse. */
export async function http(ip: string, call: HttpCall, timeoutMs = 4000): Promise<unknown> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`http://${ip}${call.port ? `:${call.port}` : ''}${call.path}`, {
      method: call.method,
      // Un texte part tel quel (fichier écrit dans un ruban OpenBeken), le reste en JSON.
      headers: {
        ...(call.body === undefined ? {} : { 'Content-Type': typeof call.body === 'string' ? 'text/plain' : 'application/json' }),
        ...call.headers,
      },
      body: call.body === undefined ? undefined : typeof call.body === 'string' ? call.body : JSON.stringify(call.body),
      signal: controller.signal,
    });
    const text = await res.text();
    note(ip, call, started, text.slice(0, 160));
    // 403 : seulement l'association Nanoleaf, tant que le bouton n'est pas tenu. Partout ailleurs, c'est un refus.
    if (!res.ok && !(res.status === 403 && call.path === '/api/v1/new')) throw new Error(`HTTP ${res.status}`);
    try {
      return text ? (JSON.parse(text) as unknown) : null;
    } catch {
      return text;
    }
  } catch (e) {
    note(ip, call, started, `ÉCHEC ${String(e).slice(0, 80)}`);
    // Délai dépassé, appareil absent, réponse illisible : les messages bruts sont techniques et en anglais.
    throw noAnswer();
  } finally {
    clearTimeout(timer);
  }
}

/** Requête TCP courte (module natif). `replyBytes` : 0 = ne rien lire, -1 = jusqu'au saut de ligne. */
export async function tcp(ip: string, port: number, payload: number[] | string, replyBytes = 0, timeoutMs = 3000): Promise<number[]> {
  if (!native) throw new Error(t('L’appli ne sait pas encore allumer cet appareil.'));
  const bytes = typeof payload === 'string' ? [...unescape(encodeURIComponent(payload))].map((c) => c.charCodeAt(0)) : payload;
  try {
    return await native.tcpRequest(ip, port, bytes, replyBytes, timeoutMs);
  } catch {
    throw noAnswer();
  }
}

/** Connexion TCP maintenue, pour un dialogue en plusieurs échanges (Tuya). */
export async function tcpLink(ip: string, port: number, timeoutMs = 3000): Promise<Link> {
  if (!native?.tcpOpen) throw new Error(t('L’appli ne sait pas encore allumer cet appareil.'));
  const id = await native.tcpOpen(ip, port, timeoutMs).catch(() => {
    throw noAnswer();
  });
  return {
    send: (bytes) => native!.tcpSend!(id, [...bytes]),
    read: async (ms) => Uint8Array.from(await native!.tcpRead!(id, ms)),
    close: () => native!.tcpClose!(id),
  };
}

export const bytesToText = (bytes: number[]): string => String.fromCharCode(...bytes);

/** Envoie un datagramme UDP (sans attendre de réponse). */
export function udpSend(ip: string, port: number, payload: number[] | string): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket({ type: 'udp4' });
    socket.on('error', (e: Error) => {
      socket.close();
      reject(e);
    });
    socket.bind(0, () => {
      const data = typeof payload === 'string' ? payload : Buffer.from(payload);
      socket.send(data, undefined, undefined, port, ip, (err?: Error) => {
        socket.close();
        if (err) reject(err);
        else resolve();
      });
    });
  });
}

/** Ceux qui attendent une réponse UDP ; `lan.ts` y verse aussi ce qu'il entend (Govee répond toujours sur le port 4002). */
type Hear = (bytes: Uint8Array, ip: string) => void;
const waiting = new Set<Hear>();
export const heardUdp: Hear = (bytes, ip) => waiting.forEach((w) => w(bytes, ip));

/**
 * Envoie en UDP et attend la réponse de la lumière (`read` la reconnaît). Trois essais, l'UDP se perd ; sans réponse,
 * c'est une erreur : rien d'autre ne dirait que la lumière est débranchée. `replyPort` : port où elle répond, s'il est fixe.
 */
export function udpAsk<T>(ip: string, port: number, payloads: (number[] | string)[], read: (bytes: Uint8Array) => T | undefined, replyPort = 0): Promise<T> {
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket({ type: 'udp4', reusePort: true });
    const timers: ReturnType<typeof setTimeout>[] = [];
    let over = false;
    const end = (result?: { value: T }): void => {
      if (over) return;
      over = true;
      timers.forEach(clearTimeout);
      waiting.delete(hear);
      try {
        socket.close();
      } catch {
        // déjà fermé
      }
      if (result) resolve(result.value);
      else reject(noAnswer());
    };
    const hear: Hear = (bytes, from) => {
      if (from !== ip) return;
      const value = read(bytes);
      if (value !== undefined) end({ value });
    };
    waiting.add(hear);
    socket.on('message', (msg: Buffer, from: { address: string }) => heardUdp(new Uint8Array(msg), from.address));
    socket.on('error', () => end());
    const send = (): void => {
      for (const p of payloads) if (!over) socket.send(typeof p === 'string' ? p : Buffer.from(p), undefined, undefined, port, ip);
    };
    socket.bind(replyPort, () => {
      send();
      timers.push(setTimeout(send, 600), setTimeout(send, 1300));
    });
    timers.push(setTimeout(() => end(), 2200));
  });
}

/**
 * Lit un flux d'évènements (Server-Sent Events) pendant `ms`, puis coupe : sert à trouver le nom
 * des lumières d'un appareil ESPHome (`/events`). Renvoie le texte reçu.
 */
export function readEvents(url: string, ms = 2500): Promise<string> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    let text = '';
    const done = (): void => {
      try {
        xhr.abort();
      } catch {
        // déjà fermé
      }
      resolve(text);
    };
    xhr.onprogress = () => {
      text = xhr.responseText;
    };
    xhr.onerror = done;
    xhr.onload = () => {
      text = xhr.responseText;
      done();
    };
    xhr.open('GET', url);
    xhr.send();
    setTimeout(done, ms);
  });
}
