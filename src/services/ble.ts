import { Buffer } from 'buffer';
import { Linking, PermissionsAndroid, Platform } from 'react-native';
import { BleManager, ScanMode, State } from 'react-native-ble-plx';

import { ELK_SPECS, elkInit, resolveElk, type ElkModel } from '../core/elk';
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

/**
 * Bluetooth éteint (Android) : la fenêtre du système « Autoriser l'appli à activer le Bluetooth ? », sinon ses réglages.
 * true dès que le Bluetooth est allumé (on attend jusqu'à une minute). Retour nubia du 2026-12-22 : « rien trouvé »,
 * le Bluetooth du téléphone était éteint.
 */
export async function askBluetoothOn(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  await Linking.sendIntent('android.bluetooth.adapter.action.REQUEST_ENABLE').catch(() =>
    Linking.sendIntent('android.settings.BLUETOOTH_SETTINGS').catch(() => undefined),
  );
  const manager = getManager();
  if ((await manager.state().catch(() => undefined)) === State.PoweredOn) return true;
  return new Promise((resolve) => {
    let sub: { remove(): void } | null = null;
    const finish = (on: boolean): void => {
      clearTimeout(timer);
      setTimeout(() => sub?.remove(), 0);
      resolve(on);
    };
    const timer = setTimeout(() => finish(false), 60_000);
    sub = manager.onStateChange((state) => {
      if (state === State.PoweredOn) finish(true);
    }, true);
  });
}

/** Ce que la dernière recherche Bluetooth a vu (pour le rapport de bug et l'aide « rien trouvé »). */
export interface BleScanStats {
  ran: boolean;
  /** Tous les appareils Bluetooth vus, LED ou non : 0 = la recherche est bloquée par le téléphone. */
  devices: Set<string>;
  names: Set<string>;
  /** Appareils sans nom : services annoncés et identifiant de fabricant, pour reconnaître un ruban muet (jamais l'adresse). */
  unnamed: Set<string>;
  error?: string;
}
let bleStats: BleScanStats = { ran: false, devices: new Set(), names: new Set(), unnamed: new Set() };
export const lastBleScan = (): BleScanStats => bleStats;

/**
 * Scanne le Bluetooth pendant `durationMs` et signale chaque contrôleur LED reconnu.
 * Renvoie une fonction d'arrêt anticipé.
 */
export function scanBle(onDevice: (device: DetectedDevice) => void, durationMs: number, onError: (message: string) => void): () => void {
  const ble = getManager();
  const seen = new Set<string>();
  bleStats = { ran: true, devices: new Set(), names: new Set(), unnamed: new Set(), error: undefined };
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
      const manufacturer = device.manufacturerData ? [...Buffer.from(device.manufacturerData, 'base64')] : null;
      if (!name && stats.unnamed.size < 10) {
        const maker = manufacturer && manufacturer.length >= 2 ? `#${(manufacturer[0] | (manufacturer[1] << 8)).toString(16).padStart(4, '0')}` : '';
        const trace = [...(device.serviceUUIDs ?? []).map((u) => shortUuid(u.toLowerCase())), maker].filter(Boolean).join(' ');
        if (trace) stats.unnamed.add(trace);
      }
      const found = identifyBle({ id: device.id, name, rssi: device.rssi, serviceUUIDs: device.serviceUUIDs, manufacturer });
      if (found && !seen.has(found.key)) {
        seen.add(found.key);
        onDevice(found);
      }
    })
    .catch((e: Error) => {
      // Sans ça, une recherche qui n'a jamais démarré se lit « 0 appareil vu » dans le rapport (retours du 2026-12-16).
      stats.error = e.message;
      onError(e.message);
    });
  const timer = setTimeout(() => void ble.stopDeviceScan(), durationMs);
  return () => {
    clearTimeout(timer);
    void ble.stopDeviceScan();
  };
}

// ── Envoi de trames (toutes familles) ────────────────────────────────────────────

/** Ce qu'on sait d'un contrôleur une fois connecté : ses services et ce que permet chaque caractéristique. */
export interface BleLink {
  /** UUID longs, en minuscules. */
  services: Set<string>;
  /** `service|caractéristique` → modes d'écriture permis. */
  chars: Map<string, { withResponse: boolean; withoutResponse: boolean }>;
}

/** Connexions ouvertes, gardées un moment pour enchaîner les réglages sans se reconnecter. */
type Session = {
  ready: Promise<BleLink>;
  idle?: ReturnType<typeof setTimeout>;
  off?: { remove: () => void };
  /** Profils dont les trames d'ouverture sont déjà parties sur cette connexion. */
  opened: Set<string>;
  /** Fin de la dernière écriture et pause demandée après elle (contrôleurs qui perdent les trames trop rapprochées). */
  lastWrite: number;
  lastGap: number;
  /** Envois en file : deux réglages rapprochés ne s'entremêlent pas. */
  queue: Promise<void>;
};
const sessions = new Map<string, Session>();
/** Ce qu'a montré la dernière connexion (pour le rapport de bug : services de l'appareil, erreur). */
let lastLink: { name?: string; services: string[]; error?: string } | undefined;
export const lastBleLink = (): typeof lastLink => lastLink;

/** Ferme une session : seulement si c'est toujours elle (une ancienne déconnexion ne doit pas effacer la nouvelle). */
function endSession(address: string, session: Session): void {
  if (session.idle) clearTimeout(session.idle);
  session.off?.remove();
  if (sessions.get(address) === session) sessions.delete(address);
}
const IDLE_MS = 20_000;
/** Au-delà, le ruban est considéré injoignable (connexion et envoi compris). */
const SEND_TIMEOUT_MS = 18_000;
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

function scheduleDisconnect(address: string): void {
  const session = sessions.get(address);
  if (!session) return;
  if (session.idle) clearTimeout(session.idle);
  session.idle = setTimeout(() => {
    endSession(address, session);
    void getManager().cancelDeviceConnection(address).catch(() => undefined);
  }, IDLE_MS);
}

const charKey = (service: string, write: string): string => `${service.toLowerCase()}|${write.toLowerCase()}`;

/** Le couple service / caractéristique du profil qui existe vraiment sur l'appareil (ou le premier, à défaut). */
function target(link: BleLink, profile: BleProfile): { service: string; write: string } {
  const all = [{ service: profile.service, write: profile.write }, ...(profile.alternatives ?? [])];
  return all.find((c) => link.chars.has(charKey(c.service, c.write))) ?? all[0];
}

async function writeRaw(address: string, link: BleLink, profile: BleProfile, bytes: number[]): Promise<void> {
  const { service, write } = target(link, profile);
  const data = Buffer.from(bytes).toString('base64');
  const ble = getManager();
  // Le profil donne la préférence ; l'appareil dit ce qu'il accepte vraiment (elkbledom #111, #114, #173).
  const modes = link.chars.get(charKey(service, write));
  const withResponse = modes ? (profile.withResponse ? modes.withResponse || !modes.withoutResponse : !modes.withoutResponse) : !!profile.withResponse;
  if (withResponse) await ble.writeCharacteristicWithResponseForDevice(address, service, write, data);
  else await ble.writeCharacteristicWithoutResponseForDevice(address, service, write, data);
}

async function discover(address: string): Promise<BleLink> {
  const ble = getManager();
  await ble.discoverAllServicesAndCharacteristicsForDevice(address);
  const link: BleLink = { services: new Set(), chars: new Map() };
  for (const service of await ble.servicesForDevice(address)) {
    const uuid = service.uuid.toLowerCase();
    link.services.add(uuid);
    for (const c of await ble.characteristicsForDevice(address, service.uuid).catch(() => [])) {
      link.chars.set(charKey(uuid, c.uuid), { withResponse: c.isWritableWithResponse, withoutResponse: c.isWritableWithoutResponse });
    }
  }
  return link;
}

/**
 * Connexion avec un second essai : sur Android, l'erreur 133 au premier essai est fréquente, et le cache des services
 * peut garder ceux d'un ancien appareil (led-ble et elkbledom réessaient et vident ce cache).
 */
async function connect(address: string, session: Session): Promise<BleLink> {
  const ble = getManager();
  let link: BleLink | undefined;
  for (let attempt = 0; ; attempt++) {
    try {
      const device = await ble.connectToDevice(address, {
        timeout: 6_000,
        // Les trames Zengge 0x3B font 21 octets, plus que la taille par défaut (20) sur Android ≤ 13. Au second essai,
        // on s'en passe : un contrôleur qui répondrait mal à cette demande ferait échouer toute la connexion.
        requestMTU: attempt === 0 ? 185 : undefined,
        refreshGatt: attempt > 0 ? 'OnConnected' : undefined,
      });
      link = await discover(address);
      lastLink = { name: device.localName ?? device.name ?? undefined, services: [...link.services].map(shortUuid) };
      break;
    } catch (e) {
      await ble.cancelDeviceConnection(address).catch(() => undefined);
      if (attempt >= 1) {
        lastLink = { services: [], error: (e as Error)?.message };
        throw e;
      }
      await pause(400);
    }
  }
  // Un seul écouteur par connexion, retiré avec elle.
  session.off = ble.onDeviceDisconnected(address, () => endSession(address, session));
  return link;
}

/** UUID court (« fff0 ») pour les UUID Bluetooth standard, sinon le début de l'UUID long. */
const shortUuid = (u: string): string => (/^0000[0-9a-f]{4}-0000-1000-8000-00805f9b34fb$/.test(u) ? u.slice(4, 8) : u.slice(0, 8));

async function writeAll(address: string, session: Session, link: BleLink, profile: BleProfile, frames: number[][]): Promise<void> {
  const key = charKey(profile.service, profile.write);
  if (profile.init?.length && !session.opened.has(key)) {
    session.opened.add(key);
    for (const frame of profile.init) {
      await writeOne(address, session, link, profile, frame, profile.initGapMs ?? profile.gapMs ?? 0);
    }
  }
  for (const frame of frames) await writeOne(address, session, link, profile, frame, profile.gapMs ?? 0);
}

async function writeOne(address: string, session: Session, link: BleLink, profile: BleProfile, frame: number[], gapAfter: number): Promise<void> {
  const wait = session.lastWrite + session.lastGap - Date.now();
  if (wait > 0) await pause(wait);
  await writeRaw(address, link, profile, frame);
  session.lastWrite = Date.now();
  session.lastGap = gapAfter;
}

/** Ce qu'il faut envoyer, choisi d'après les services trouvés à la connexion. */
export type BlePlan = { profile: BleProfile; frames: number[][] };

/**
 * Envoie des trames à un contrôleur Bluetooth, en se connectant si besoin. `plan` choisit le protocole une fois les
 * services connus (même nom, protocoles différents : LEDBLE, ELK « nouvelle puce »…).
 * Ces contrôleurs n'acceptent qu'une connexion : si l'appli d'origine est ouverte, ça échoue.
 */
export async function sendBlePlan(address: string, plan: (link: BleLink) => BlePlan): Promise<void> {
  let session = sessions.get(address);
  // Un envoi commence : la déconnexion pour inactivité ne doit pas tomber au milieu.
  if (session?.idle) clearTimeout(session.idle);
  if (!session) {
    const fresh: Session = { ready: Promise.resolve({ services: new Set(), chars: new Map() }), opened: new Set(), lastWrite: 0, lastGap: 0, queue: Promise.resolve() };
    fresh.ready = connect(address, fresh);
    sessions.set(address, fresh);
    session = fresh;
  }
  const s = session;
  const send = async (): Promise<void> => {
    const link = await s.ready;
    const { profile, frames } = plan(link);
    await writeAll(address, s, link, profile, frames);
  };
  const run = s.queue.then(send, send);
  s.queue = run.catch(() => undefined);
  try {
    await withTimeout(run, SEND_TIMEOUT_MS);
  } catch (e) {
    if (lastLink && !lastLink.error) lastLink.error = (e as Error)?.message;
    // Les messages de la pile Bluetooth sont techniques et en anglais : on dit simplement quoi faire.
    endSession(address, s);
    void getManager().cancelDeviceConnection(address).catch(() => undefined);
    const off = (await getManager().state().catch(() => undefined)) === State.PoweredOff;
    throw new Error(off ? t('Active le Bluetooth du téléphone.') : t('Rapproche-toi du ruban et ferme ses autres applis.'));
  }
  scheduleDisconnect(address);
}

export const sendBle = (address: string, profile: BleProfile, ...frames: number[][]): Promise<void> =>
  sendBlePlan(address, () => ({ profile, frames }));

/** Profil d'un contrôleur de la famille ELK (service, trames d'ouverture et pauses selon la variante). */
export const elkProfile = (model: ElkModel): BleProfile => {
  const spec = ELK_SPECS[model];
  return { service: spec.service, write: spec.write, init: elkInit(model), initGapMs: spec.initGapMs, gapMs: spec.gapMs };
};

/** Envoie à un contrôleur ELK : la variante exacte est fixée une fois les services connus (« nouvelle puce »). */
export const sendElk = (address: string, model: ElkModel, frames: (model: ElkModel) => number[][]): Promise<void> =>
  sendBlePlan(address, (link) => {
    const m = resolveElk(model, link.services);
    return { profile: elkProfile(m), frames: frames(m) };
  });
