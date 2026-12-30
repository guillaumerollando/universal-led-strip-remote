/**
 * Dialogue local avec un appareil Tuya (TCP 6668), protocoles 3.3, 3.4 et 3.5. En 3.4 et 3.5, chaque connexion commence
 * par une négociation de clé de session : tout se passe sur UNE connexion maintenue (`Link`).
 * Format : tinytuya (XenonDevice.py, message_helper.py) ; vérifié contre une lampe simulée bâtie sur tinytuya
 * (`tools/fake_tuya.py`). À confirmer sur une vraie lampe.
 */
import { ecb, gcm } from '@noble/ciphers/aes.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';

import { ascii, concat, equal, fromUtf8, utf8 } from './bytes';
import { frameLength, pack55AA, pack6699, unpackFrame, type Frame } from './local';

export const TUYA_TCP_PORT = 6668;
export type TuyaVersion = '3.3' | '3.4' | '3.5';
export const TUYA_VERSIONS: TuyaVersion[] = ['3.5', '3.4', '3.3'];
/** 3.1 et 3.2 : très anciens, non gérés. */
export const asVersion = (v: string | undefined): TuyaVersion | undefined => TUYA_VERSIONS.find((x) => x === v);

const CMD = { negStart: 3, negResp: 4, negFinish: 5, control: 7, status: 8, query: 10, controlNew: 13, queryNew: 16 } as const;
/** Ces commandes ne portent pas l'en-tête de version. */
const NO_HEADER: number[] = [CMD.negStart, CMD.negResp, CMD.negFinish, CMD.query, CMD.queryNew];

/** Une connexion TCP maintenue. `read` attend au plus `ms` et renvoie ce qui est arrivé (vide : rien). */
export interface Link {
  send(bytes: Uint8Array): Promise<void>;
  read(ms: number): Promise<Uint8Array>;
  close(): void;
}

export type Dps = Record<string, string | number | boolean>;

/** L'appareil refuse notre clé : elle change à chaque réinstallation dans Smart Life. */
export class TuyaKeyError extends Error {}
/** L'appareil répond, mais refuse l'ordre. */
export class TuyaRefused extends Error {}

/**
 * Aléa des nonces et des vecteurs GCM. Hermes n'a pas de source cryptographique ; ils doivent seulement ne pas se répéter
 * (la clé de session change à chaque connexion), et rien ne quitte le réseau de la maison.
 */
const noise = (n: number): Uint8Array => Uint8Array.from({ length: n }, () => Math.floor(Math.random() * 256));

const EMPTY = new Uint8Array(0);
const startsWith = (b: Uint8Array, text: string): boolean => equal(b.slice(0, text.length), ascii(text));

export class TuyaSession {
  private seq = 1;
  private buffer: Uint8Array = EMPTY;
  private key: Uint8Array;

  private constructor(
    private readonly link: Link,
    private readonly id: string,
    private readonly localKey: Uint8Array,
    readonly version: TuyaVersion,
  ) {
    this.key = localKey;
  }

  /** Ouvre le dialogue sur une connexion déjà établie. */
  static async open(link: Link, id: string, localKey: string, version: TuyaVersion): Promise<TuyaSession> {
    const key = ascii(localKey);
    if (key.length !== 16) throw new TuyaKeyError('clé de longueur inattendue');
    const s = new TuyaSession(link, id, key, version);
    if (version !== '3.3') await s.negotiate();
    return s;
  }

  private encode(cmd: number, body: Uint8Array): Uint8Array {
    const header = NO_HEADER.includes(cmd) ? EMPTY : concat(ascii(this.version), new Uint8Array(12));
    if (this.version === '3.5') return pack6699(this.seq++, cmd, concat(header, body), this.key, noise(12));
    if (this.version === '3.4') return pack55AA(this.seq++, cmd, ecb(this.key).encrypt(concat(header, body)), this.key);
    return pack55AA(this.seq++, cmd, concat(header, ecb(this.key).encrypt(body)));
  }

  /** Contenu en clair d'une trame reçue (en-tête de version retiré). */
  private decode(frame: Frame): Uint8Array {
    let p = frame.payload;
    if (!p.length) return p;
    if (this.version === '3.3' && startsWith(p, '3.3')) p = p.slice(15);
    if (this.version !== '3.5' && p.length % 16 === 0) p = ecb(this.key).decrypt(p);
    return startsWith(p, this.version) ? p.slice(15) : p;
  }

  /** Prochaine trame complète, ou null si rien n'arrive avant `until`. */
  private async frame(until: number): Promise<Frame | null> {
    for (;;) {
      const size = frameLength(this.buffer);
      if (size !== null && size > 4096) throw new Error('Trame Tuya trop longue');
      if (size !== null && this.buffer.length >= size) {
        const raw = this.buffer.slice(0, size);
        this.buffer = this.buffer.slice(size);
        return unpackFrame(raw, this.key, { hmac: this.version === '3.4' });
      }
      const left = until - Date.now();
      if (left <= 0) return null;
      const more = await this.link.read(left);
      if (more.length) this.buffer = concat(this.buffer, more);
    }
  }

  /** Négociation de la clé de session (commandes 3, 4 et 5), signée par la clé locale. */
  private async negotiate(): Promise<void> {
    const mine = noise(16);
    await this.link.send(this.encode(CMD.negStart, mine));
    let theirs: Uint8Array;
    try {
      const reply = await this.frame(Date.now() + 2500);
      if (reply?.cmd !== CMD.negResp) throw new Error('pas de réponse à la négociation');
      const p = this.decode(reply);
      theirs = p.slice(0, 16);
      if (!equal(p.slice(16, 48), hmac(sha256, this.localKey, mine))) throw new Error('signature inattendue');
    } catch (e) {
      // Mauvaise clé : l'appareil coupe, se tait, ou sa réponse ne se déchiffre pas.
      throw new TuyaKeyError((e as Error).message);
    }
    await this.link.send(this.encode(CMD.negFinish, hmac(sha256, this.localKey, theirs)));
    const mixed = mine.map((b, i) => b ^ theirs[i]);
    this.key =
      this.version === '3.4'
        ? ecb(this.localKey, { disablePadding: true }).encrypt(mixed)
        : gcm(this.localKey, mine.slice(0, 12)).encrypt(mixed).slice(0, 16);
  }

  private json(frame: Frame): { dps?: Dps } | undefined {
    try {
      const j = JSON.parse(fromUtf8(this.decode(frame))) as { dps?: Dps; data?: { dps?: Dps } };
      return { dps: j.dps ?? j.data?.dps };
    } catch {
      return undefined;
    }
  }

  /** Change des réglages ; échoue si l'appareil refuse, et renvoie `false` s'il ne répond pas. */
  async control(dps: Dps, waitMs = 2000): Promise<boolean> {
    const now = Math.floor(Date.now() / 1000);
    const old = this.version === '3.3';
    const cmd = old ? CMD.control : CMD.controlNew;
    // Sans espaces : l'appareil ne répond pas à un JSON espacé.
    const body = old ? { devId: this.id, uid: this.id, t: String(now), dps } : { protocol: 5, t: now, data: { dps } };
    await this.link.send(this.encode(cmd, utf8(JSON.stringify(body))));
    const until = Date.now() + waitMs;
    for (let f = await this.frame(until); f; f = await this.frame(until)) {
      if (f.cmd === cmd) {
        if (f.retcode) throw new TuyaRefused(`code ${f.retcode}`);
        return true;
      }
      // Certains appareils n'accusent pas réception, mais annoncent leur nouvel état.
      if (f.cmd === CMD.status) {
        const seen = this.json(f)?.dps;
        if (seen && Object.keys(dps).some((k) => k in seen)) return true;
      }
    }
    return false;
  }

  /** Lit les réglages en cours (`undefined` : réponse illisible ou absente). */
  async query(waitMs = 2000): Promise<Dps | undefined> {
    const old = this.version === '3.3';
    const body = old ? { gwId: this.id, devId: this.id, uid: this.id, t: String(Math.floor(Date.now() / 1000)) } : {};
    await this.link.send(this.encode(old ? CMD.query : CMD.queryNew, utf8(JSON.stringify(body))));
    const until = Date.now() + waitMs;
    // Une annonce d'état (8) peut dater de l'ordre d'avant et ne dit que ce qui a changé : on attend la vraie réponse.
    for (let f = await this.frame(until); f; f = await this.frame(until)) {
      if (f.cmd === CMD.query || f.cmd === CMD.queryNew) return this.json(f)?.dps;
    }
    return undefined;
  }

  close(): void {
    this.link.close();
  }
}
