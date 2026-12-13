import { Buffer } from 'buffer';
import { PermissionsAndroid, Platform } from 'react-native';
import { BleManager, ScanMode, State } from 'react-native-ble-plx';

import { ELK_SERVICE, ELK_WRITE_CHAR, elkInit, type ElkModel } from '../core/elk';
import { identifyBle, type DetectedDevice } from '../core/identify';
import type { BleProfile } from '../core/protocols/types';
import { withTimeout } from '../core/timeout';
import { t } from '../i18n';

let manager: BleManager | null = null;
const getManager = (): BleManager => (manager ??= new BleManager());

/** Demande les autorisations Bluetooth (Android 12+ : scan et connexion, sans localisation). */
export async function ensureBlePermissions(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  if (Platform.Version >= 31) {
    const res = await PermissionsAndroid.requestMultiple([
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
    ]);
    return Object.values(res).every((r) => r === PermissionsAndroid.RESULTS.GRANTED);
  }
  const res = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION);
  return res === PermissionsAndroid.RESULTS.GRANTED;
}

/** Autorisations Bluetooth déjà accordées ? (sans rien demander : pour expliquer avant la fenêtre d'Android) */
export async function hasBlePermissions(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const perms =
    Platform.Version >= 31
      ? [PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN, PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT]
      : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
  const granted = await Promise.all(perms.map((p) => PermissionsAndroid.check(p)));
  return granted.every(Boolean);
}

export async function isBluetoothOn(): Promise<boolean> {
  const manager = getManager();
  const now = await manager.state();
  if (now !== State.Unknown && now !== State.Resetting) return now === State.PoweredOn;
  // iOS : l'état reste « inconnu » un court instant après la création du gestionnaire (et pendant la demande
  // d'autorisation) : on attend le premier état connu.
  return new Promise((resolve) => {
    let done = false;
    let sub: { remove(): void } | null = null;
    const finish = (on: boolean): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      setTimeout(() => sub?.remove(), 0);
      resolve(on);
    };
    const timer = setTimeout(() => finish(false), 4000);
    sub = manager.onStateChange((state) => {
      if (state !== State.Unknown && state !== State.Resetting) finish(state === State.PoweredOn);
    }, true);
  });
}

/** Ce que la dernière recherche Bluetooth a vu (pour le rapport de bug et l'aide « rien trouvé »). */
export interface BleScanStats {
  ran: boolean;
  /** Tous les appareils Bluetooth vus, LED ou non : 0 = la recherche est bloquée par le téléphone. */
  devices: Set<string>;
  names: Set<string>;
  error?: string;
}
let bleStats: BleScanStats = { ran: false, devices: new Set(), names: new Set() };
export const lastBleScan = (): BleScanStats => bleStats;

/**
 * Scanne le Bluetooth pendant `durationMs` et signale chaque contrôleur LED reconnu.
 * Renvoie une fonction d'arrêt anticipé.
 */
export function scanBle(onDevice: (device: DetectedDevice) => void, durationMs: number, onError: (message: string) => void): () => void {
  const ble = getManager();
  const seen = new Set<string>();
  bleStats = { ran: true, devices: new Set(), names: new Set(), error: undefined };
  const stats = bleStats;
  ble
    // Mode « réactif » : par défaut Android n'écoute que ~10 % du temps (économie d'énergie) et un contrôleur loin
    // ou discret peut ne jamais apparaître en 12 s (retours « rien trouvé » du 2026-12-11 et 12).
    .startDeviceScan(null, { allowDuplicates: false, scanMode: ScanMode.LowLatency }, (error, device) => {
      if (error) {
        stats.error = error.message;
        onError(error.message);
        return;
      }
      if (!device) return;
      const name = device.localName ?? device.name;
      stats.devices.add(device.id);
      if (name && stats.names.size < 30) stats.names.add(name.trim());
      const found = identifyBle({ id: device.id, name, rssi: device.rssi, serviceUUIDs: device.serviceUUIDs });
      if (found && !seen.has(found.key)) {
        seen.add(found.key);
        onDevice(found);
      }
    })
    .catch((e: Error) => onError(e.message));
  const timer = setTimeout(() => void ble.stopDeviceScan(), durationMs);
  return () => {
    clearTimeout(timer);
    void ble.stopDeviceScan();
  };
}

// ── Envoi de trames (toutes familles) ────────────────────────────────────────────

/** Connexions ouvertes, gardées un moment pour enchaîner les réglages sans se reconnecter. */
type Session = { ready: Promise<void>; idle?: ReturnType<typeof setTimeout>; off?: { remove: () => void } };
const sessions = new Map<string, Session>();
/** Ferme une session : seulement si c'est toujours elle (une ancienne déconnexion ne doit pas effacer la nouvelle). */
function endSession(address: string, session: Session): void {
  if (session.idle) clearTimeout(session.idle);
  session.off?.remove();
  if (sessions.get(address) === session) sessions.delete(address);
}
const IDLE_MS = 20_000;
/** Au-delà, le ruban est considéré injoignable (connexion et envoi compris). */
const SEND_TIMEOUT_MS = 12_000;

function scheduleDisconnect(address: string): void {
  const session = sessions.get(address);
  if (!session) return;
  if (session.idle) clearTimeout(session.idle);
  session.idle = setTimeout(() => {
    endSession(address, session);
    void getManager().cancelDeviceConnection(address).catch(() => undefined);
  }, IDLE_MS);
}

async function writeRaw(address: string, profile: BleProfile, bytes: number[]): Promise<void> {
  const data = Buffer.from(bytes).toString('base64');
  const ble = getManager();
  if (profile.withResponse) await ble.writeCharacteristicWithResponseForDevice(address, profile.service, profile.write, data);
  else await ble.writeCharacteristicWithoutResponseForDevice(address, profile.service, profile.write, data);
}

async function connect(address: string, profile: BleProfile, session: Session): Promise<void> {
  const ble = getManager();
  await ble.connectToDevice(address, { timeout: 10_000 });
  await ble.discoverAllServicesAndCharacteristicsForDevice(address);
  for (const frame of profile.init ?? []) await writeRaw(address, profile, frame);
  // Un seul écouteur par connexion, retiré avec elle (avant : un de plus à chaque reconnexion).
  session.off = ble.onDeviceDisconnected(address, () => endSession(address, session));
}

/**
 * Envoie des trames à un contrôleur Bluetooth, en se connectant si besoin.
 * Ces contrôleurs n'acceptent qu'une connexion : si l'appli d'origine est ouverte, ça échoue.
 */
export async function sendBle(address: string, profile: BleProfile, ...frames: number[][]): Promise<void> {
  let session = sessions.get(address);
  // Un envoi commence : la déconnexion pour inactivité ne doit pas tomber au milieu.
  if (session?.idle) clearTimeout(session.idle);
  if (!session) {
    const fresh: Session = { ready: Promise.resolve() };
    fresh.ready = connect(address, profile, fresh);
    sessions.set(address, fresh);
    session = fresh;
  }
  const ready = session.ready;
  const send = async (): Promise<void> => {
    await ready;
    for (const f of frames) await writeRaw(address, profile, f);
  };
  try {
    await withTimeout(send(), SEND_TIMEOUT_MS);
  } catch {
    // Les messages de la pile Bluetooth sont techniques et en anglais : on dit simplement quoi faire.
    endSession(address, session);
    void getManager().cancelDeviceConnection(address).catch(() => undefined);
    const off = (await getManager().state().catch(() => undefined)) === State.PoweredOff;
    throw new Error(off ? t('Active le Bluetooth du téléphone.') : t('Rapproche-toi du ruban et ferme ses autres applis.'));
  }
  scheduleDisconnect(address);
}

/** Profil d'un contrôleur ELK-BLEDOM (service FFF0, trames d'ouverture selon la variante). */
const elkProfile = (model: ElkModel): BleProfile => ({ service: ELK_SERVICE, write: ELK_WRITE_CHAR, init: elkInit(model) });

export const sendElk = (address: string, model: ElkModel, ...frames: number[][]): Promise<void> =>
  sendBle(address, elkProfile(model), ...frames);
