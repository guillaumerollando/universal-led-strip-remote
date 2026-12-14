import * as Network from 'expo-network';

import type { DetectedDevice } from '../core/identify';
import { classifyProbe } from '../core/probe';
import { TASMOTA_STATUS, WLED_INFO } from '../core/protocols/wifi';
import { http } from './net';
import { obkPixelMeta } from './openbeken';

/**
 * Tasmota, OpenBeken et WLED ne s'annoncent pas toujours sur le réseau (OpenBeken jamais) : on frappe à chaque adresse
 * du sous-réseau (/24) avec « Status 0 », quelques-unes à la fois, délai court. ~10 s pour tout le réseau.
 * Renvoie une fonction d'arrêt.
 */
export function sweepSubnet(onDevice: (d: DetectedDevice) => void, concurrency = 24, timeoutMs = 1500): () => void {
  let stopped = false;
  void (async () => {
    const ip = await Network.getIpAddressAsync().catch(() => null);
    if (!ip || !/^\d+\.\d+\.\d+\.\d+$/.test(ip) || ip === '0.0.0.0') return;
    const prefix = ip.replace(/\.\d+$/, '.');
    const hosts = Array.from({ length: 254 }, (_, i) => `${prefix}${i + 1}`).filter((h) => h !== ip);
    const worker = async (): Promise<void> => {
      for (let host = hosts.shift(); host && !stopped; host = hosts.shift()) {
        const started = Date.now();
        const status = await http(host, TASMOTA_STATUS, timeoutMs).catch(() => undefined);
        if (stopped) continue;
        // Une réponse rapide qui n'est pas Tasmota (404…) : l'adresse est vivante. On demande aussi à WLED, qui ne
        // s'annonce pas quand son nom mDNS est vide (une requête de plus, seulement pour les adresses qui répondent).
        const alive = status !== undefined || Date.now() - started < timeoutMs * 0.8;
        if (!alive) continue;
        const wled = status === undefined ? await http(host, WLED_INFO, timeoutMs).catch(() => undefined) : undefined;
        if (stopped) continue;
        const found = classifyProbe(host, { tasmota: status, wled });
        if (!found) continue;
        onDevice(found.family === 'openbeken' ? { ...found, meta: { ...found.meta, ...(await obkPixelMeta(host)) } } : found);
      }
    };
    await Promise.all(Array.from({ length: concurrency }, worker));
  })();
  return () => {
    stopped = true;
  };
}
