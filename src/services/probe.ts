import { classifyProbe } from '../core/probe';
import { MAGIC_HOME_TCP_PORT, MH_QUERY } from '../core/protocols/magicHome';
import { ELGATO_INFO, SHELLY_INFO, TASMOTA_STATUS, WLED_INFO } from '../core/protocols/wifi';
import type { DetectedDevice } from '../core/identify';
import { http, tcp } from './net';
import { obkPixelMeta } from './openbeken';

/** Interroge toutes les API locales connues à cette adresse, Tasmota d'abord, puis les autres en parallèle (5 s max). */
export async function probeIp(ip: string): Promise<DetectedDevice | null> {
  const ask = <T,>(p: Promise<T>): Promise<T | undefined> => p.catch(() => undefined);
  // Seul d'abord : OpenBeken ne traite qu'une demande à la fois, chacune des suivantes attend ~1 s de plus (2026-12-21).
  const tasmota = await ask(http(ip, TASMOTA_STATUS, 2500));
  const [wled, shelly, elgato, magicHome] = classifyProbe(ip, { tasmota }) ? [] : await Promise.all([
    ask(http(ip, WLED_INFO, 2500)),
    ask(http(ip, SHELLY_INFO, 2500)),
    ask(http(ip, ELGATO_INFO, 2500)),
    ask(tcp(ip, MAGIC_HOME_TCP_PORT, MH_QUERY, 14, 2500)),
  ]);
  const found = classifyProbe(ip, { wled, shelly, tasmota, elgato, magicHome });
  // Ruban libéré (OpenBeken) : est-ce un ruban à pixels, et combien de LED ?
  return found?.family === 'openbeken' ? { ...found, meta: { ...found.meta, ...(await obkPixelMeta(ip)) } } : found;
}
