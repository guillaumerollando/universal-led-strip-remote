/**
 * Un pilote par famille : comment allumer, colorer, varier et lancer un effet. Le cœur (`src/core/protocols`)
 * fabrique les trames ; ici on les envoie par le bon canal (Bluetooth, HTTP, TCP, UDP).
 * `control.ts` reste la seule porte d'entrée pour l'interface.
 */
import { classicEffectCode, ELK_SPECS, elkBrightnessFrames, elkColorFrames, elkEffectFrames, elkEffects, elkHasColor, elkPowerFrames, elkSpeedFrames, type ElkModel } from '../core/elk';
import type { FamilyId } from '../core/families';
import { elkModel } from '../core/identify';
import {
  HUE_BLE_BRIGHTNESS,
  HUE_BLE_COLOR,
  HUE_BLE_POWER,
  hueBleBrightness,
  hueBleColor,
  hueBlePower,
  SP110E,
  sp110eBrightness,
  sp110eColor,
  sp110ePower,
  TRIONES,
  trionesColor,
  trionesEffect,
  trionesPower,
  ZENGGE,
  zenggeHsv,
  zenggePower,
  zenggeWrap,
  sp107eBrightness,
  sp107eColor,
  sp107ePower,
  banlanxBrightness,
  banlanxColor,
  banlanxPower,
  banlanxVersion,
  type BanlanxVersion,
  KEEPSMILE,
  RAINGEL,
  DAYBETTER,
  daybetterBrightness,
  daybetterColor,
  daybetterPower,
  HELLO_FAIRY,
  fairyColor,
  fairyPower,
  raingelBrightness,
  raingelColor,
  raingelPower,
  keepsmileColor,
  keepsmilePower,
  NUS,
  NUS_ACK,
  nusBrightness,
  nusColor,
  nusKind,
  nusPower,
  HUE_BLE_WHITE,
  hueBleWhite,
  GOVEE_BLE,
  goveeBleBrightness,
  goveeBleColor,
  goveeBleModel,
  goveeBlePower,
  MOHUAN,
  MOHUAN_EFFECTS,
  mohuanColor,
  mohuanEffect,
  mohuanPower,
} from '../core/protocols/ble';
import { MAGIC_HOME_TCP_PORT, MH_QUERY, mhColor, mhEffect, mhNineBytes, mhPower, parseMhState } from '../core/protocols/magicHome';
import { BUILTIN_AMBIANCES } from '../core/ambiances';
import { elkScheduleFrames, type LightSchedule } from '../core/schedule';
import { motifScript } from '../core/obkScripts';
import { creationScript, decodeCreation, type Creation } from '../core/creations';
import { AMBIANCE_EFFECT_PREFIX, CREATION_EFFECT_ID, COLORED_ANIMS, decodeMotif, MOTIF_EFFECT_ID, OBK_ANIMS, OBK_START_MOTIF, obkIsBlack, type Motif } from '../core/protocols/openbeken';
import { LEDNET_PRESETS } from '../core/protocols/presets';
import { ELK_CATALOG, LEDNET_CATALOG, MELK_CATALOG } from '../core/effectCatalog';
import { dim, uuid16, type BleProfile, type Effect, type Rgb } from '../core/protocols/types';
import { twinklyBrightness, twinklyColor, twinklyGestalt, twinklyLogin, twinklyMode, twinklyVerify } from '../core/protocols/twinkly';
import { WIZ_PORT, wizBrightness, wizColor, wizPower, wizWhite } from '../core/protocols/wiz';
import { KASA_PORT, KASA_PROBE, kasaBrightness, kasaColor, kasaDecrypt, kasaPower, kasaTcpFrame, kasaWhite } from '../core/protocols/kasa';
import { LIFX_PORT, LIFX_TYPE, lifxColor, lifxGetPower, lifxOn, lifxPower, lifxWhite, macBytes, parseLifx, yeelightBrightness, yeelightColor, yeelightPower, yeelightWhite } from '../core/protocols/udp';
import {
  elgatoBrightness,
  elgatoColor,
  elgatoPower,
  esphomeBrightness,
  esphomeColor,
  esphomePower,
  GOVEE_CONTROL_PORT,
  goveeBrightness,
  goveeColor,
  goveePower,
  hueBrightness,
  hueColor,
  huePower,
  nanoleafBrightness,
  nanoleafColor,
  nanoleafPower,
  parseEsphomeLights,
  shellyBrightness,
  shellyColor,
  shellyPower,
  tasmotaBrightness,
  tasmotaColor,
  tasmotaPower,
  wledBrightness,
  wledColor,
  wledEffect,
  WLED_EFFECTS,
  wledPower,
  type ShellyKind,
  elgatoWhite,
  goveeWhite,
  hueWhite,
  nanoleafWhite,
  tasmotaWhite,
} from '../core/protocols/wifi';
import type { HttpCall } from '../core/protocols/types';
import {
  ELGATO_STATE,
  elgatoOn,
  esphomeOn,
  esphomeState,
  GOVEE_STATE,
  goveeOn,
  hueLight,
  hueOn,
  hueRefused,
  hueUnreachable,
  kasaState,
  nanoleafOn,
  nanoleafState,
  parseWizState,
  shellyOn,
  shellyState,
  TASMOTA_STATE,
  tasmotaOn,
  tasmotaRefused,
  twinklyOn,
  twinklyRefused,
  twinklyState,
  WIZ_STATE,
  WLED_STATE,
  wledOn,
  YEELIGHT_STATE,
  yeelightOn,
} from '../core/protocols/state';
import { GOVEE_REPLY_PORT } from '../core/identify';
import { elkProfile, sendBle, sendBlePlan, sendElk, type BleLink } from './ble';
import { exclusive, obkAnim, obkRun, obkScript, obkScriptNow, obkStopEffectsNow } from './openbeken';
import { bytesToText, http, noAnswer, readEvents, tcp, udpAsk } from './net';
import type { LightState } from './store';
import { tuyaSend } from './tuya';
import { NEW_MAP, readMap, tuyaBrightness, tuyaColor, tuyaOn, tuyaPower, tuyaWhite, type TuyaMap } from '../core/tuya/light';
import type { Dps } from '../core/tuya/session';
import { t as tr } from '../i18n';

/** Ce qu'un pilote sait d'un appareil. */
export interface DriverTarget {
  key: string;
  family: string;
  address: string;
  rawName: string;
  model?: string;
  meta?: Record<string, string>;
  state?: LightState;
}

export interface Driver {
  power(t: DriverTarget, on: boolean): Promise<void>;
  /** Lit sur la lumière si elle est allumée (`undefined` : réponse illisible). Absent : elle ne sait pas le dire. */
  isOn?(t: DriverTarget): Promise<boolean | undefined>;
  /** `power` lit déjà la réponse : inutile de redemander après un ordre. */
  powerChecked?: boolean;
  color?(t: DriverTarget, rgb: Rgb): Promise<void>;
  brightness?(t: DriverTarget, percent: number): Promise<void>;
  effects?(t: DriverTarget): Effect[];
  /** Tous les effets intégrés du contrôleur (section « Tous les effets », pour les bidouilleurs). */
  catalog?(t: DriverTarget): Effect[];
  /** `rgb` : couleur des animations qui en prennent une (comète, étoile filante, poursuite d'OpenBeken). */
  effect?(t: DriverTarget, effect: Effect, speedPercent: number, rgb?: Rgb): Promise<void>;
  /** Motif dessiné pixel par pixel qui défile le long du ruban (rubans à pixels OpenBeken). */
  motif?(t: DriverTarget, motif: Motif, speedPercent: number): Promise<void>;
  /** Création de l'utilisateur (« Créer mon ambiance »), jouée par le ruban lui-même. */
  creation?(t: DriverTarget, c: Creation): Promise<void>;
  /** Ambiance de l'appli (identifiant de `BUILTIN_AMBIANCES`), jouée par le ruban lui-même. */
  ambiance?(t: DriverTarget, id: string): Promise<void>;
  /**
   * Blanc chaud / froid avec les LED blanches de la lumière (kelvins). Absent : l'appli envoie la couleur qui s'en
   * approche (`kelvinToRgb`).
   */
  white?(t: DriverTarget, kelvin: number): Promise<void>;
  /** Cette lumière a-t-elle vraiment des blancs réglables ? (absent : oui, si `white` existe) */
  hasWhite?(t: DriverTarget): boolean;
  /** La luminosité s'envoie comme une couleur (pas de vraie commande) : elle remplace l'effet en cours. */
  brightnessIsColor?: boolean;
  /** La luminosité peut-elle suivre le doigt en direct ? (absent : oui) */
  liveBrightness?(t: DriverTarget): boolean;
  /** Les ambiances de l'appli que ce ruban sait jouer (identifiants de `BUILTIN_AMBIANCES`). */
  ambiances?(t: DriverTarget): string[];
  hasMotif?(t: DriverTarget): boolean;
  speed?(t: DriverTarget, percent: number): Promise<void>;
  /** Horaire gardé par la lumière elle-même : il marche téléphone éteint. */
  schedule?(t: DriverTarget, s: LightSchedule): Promise<void>;
  hasSchedule?(t: DriverTarget): boolean;
  /** Le réglage de couleur est-il disponible ? (par défaut oui si `color` existe) */
  hasColor?(t: DriverTarget): boolean;
}

const WHITE: Rgb = { r: 255, g: 255, b: 255 };
/** La couleur actuelle, ramenée à une luminosité : pour les contrôleurs qui n'ont pas de commande de luminosité. */
const dimmed = (t: DriverTarget, percent: number): Rgb => dim(t.state?.rgb ?? WHITE, percent);
/** Une nouvelle couleur garde la luminosité choisie (contrôleurs sans commande de luminosité). */
const keepLevel = (t: DriverTarget, rgb: Rgb): Rgb => dim(rgb, t.state?.brightness ?? 100);
const currentEffect = (t: DriverTarget, list: Effect[]): Effect | undefined => list.find((e) => e.id === t.state?.effect);

// ── Bluetooth ──────────────────────────────────────────────────────────────────────

/** Variantes dont l'appli d'origine propose des horaires (duoCo Strip, Lotus Lamp) ; trames à confirmer sur chacune. */
const ELK_WITH_CLOCK: ElkModel[] = ['elk', 'elk13', 'bledob', 'bleddm', 'melk', 'melk-ox', 'melk-og10', 'melk-of21'];
const elkOf = (t: DriverTarget): ElkModel => elkModel(t.rawName);
const elk: Driver = {
  schedule: (t, s) => sendElk(t.address, elkOf(t), () => elkScheduleFrames(s, new Date())),
  hasSchedule: (t) => ELK_WITH_CLOCK.includes(elkOf(t)),
  power: (t, on) => sendElk(t.address, elkOf(t), (m) => elkPowerFrames(m, on)),
  color: (t, rgb) => sendElk(t.address, elkOf(t), (m) => elkColorFrames(m, rgb)),
  brightness: (t, p) => sendElk(t.address, elkOf(t), (m) => elkBrightnessFrames(m, p)),
  hasColor: (t) => elkHasColor(elkOf(t)),
  effects: (t) => elkEffects(elkOf(t)),
  catalog: (t) => (elkOf(t) === 'melk' ? MELK_CATALOG : ELK_SPECS[elkOf(t)].effects === 'classic' ? ELK_CATALOG : []),
  effect: (t, e) => sendElk(t.address, elkOf(t), (m) => elkEffectFrames(m, e.code)),
  speed: (t, p) => sendElk(t.address, elkOf(t), (m) => elkSpeedFrames(m, p)),
  // MELK-OA21 : les ambiances choisies parmi ses effets intégrés (couleurs fixes) ; les autres n'en ont pas.
  ambiances: (t) => (elkOf(t) === 'melk' ? BUILTIN_AMBIANCES.filter((a) => a.melk).map((a) => a.id) : []),
  ambiance: async (t, id) => {
    const m = elkOf(t) === 'melk' ? BUILTIN_AMBIANCES.find((a) => a.id === id)?.melk : undefined;
    if (!m) return;
    if ('color' in m) return sendElk(t.address, 'melk', (v) => elkColorFrames(v, m.color));
    await sendElk(t.address, 'melk', (v) => [...elkSpeedFrames(v, m.speed), ...elkEffectFrames(v, m.effect)]);
  },
};

const triones: Driver = {
  power: (t, on) => sendBle(t.address, TRIONES, trionesPower(on)),
  color: (t, rgb) => sendBle(t.address, TRIONES, trionesColor(keepLevel(t, rgb))),
  brightness: (t, p) => sendBle(t.address, TRIONES, trionesColor(dimmed(t, p))),
  brightnessIsColor: true,
  effects: () => LEDNET_PRESETS,
  catalog: () => LEDNET_CATALOG,
  effect: (t, e, s) => sendBle(t.address, TRIONES, trionesEffect(e.code, s)),
  speed: async (t, p) => {
    const e = currentEffect(t, [...LEDNET_PRESETS, ...LEDNET_CATALOG]);
    if (e) await sendBle(t.address, TRIONES, trionesEffect(e.code, p));
  },
};

/**
 * Zengge et les noms ambigus (LEDBLE, BLE-LED, AP-) : le même nom cache trois protocoles selon les contrôleurs
 * (led-ble, elkbledom, ledble-ledlamp). On choisit d'après les services trouvés à la connexion :
 * FFFF → Zengge (messages emballés) ; FFD5 / FFE5 → trames Triones ; FFE0 seul → trames ELK sur FFE1.
 */
type ZenggeWay = 'zengge' | 'triones' | 'elk';
const zenggeWay = (link: BleLink): ZenggeWay => {
  const has = (short: string): boolean => link.services.has(uuid16(short));
  if (has('ffff') || link.services.size === 0) return 'zengge';
  if (has('ffd5') || has('ffe5') || has('ffd0')) return 'triones';
  if (has('ffe0')) return 'elk';
  return 'zengge';
};
let zenggeCounter = 0;
const wrap = (...inner: number[][]): number[][] => inner.map((m) => zenggeWrap(m, ++zenggeCounter));
interface ZenggeFrames {
  zengge: () => number[][];
  triones: () => number[][];
  elk: () => number[][];
}
const zenggeSend = (t: DriverTarget, f: ZenggeFrames): Promise<void> =>
  sendBlePlan(t.address, (link) => {
    const way = zenggeWay(link);
    if (way === 'triones') return { profile: TRIONES, frames: f.triones() };
    if (way === 'elk') return { profile: elkProfile('ledble'), frames: f.elk() };
    return { profile: ZENGGE, frames: f.zengge() };
  });
const zenggeColor = (t: DriverTarget, rgb: Rgb): Promise<void> =>
  zenggeSend(t, {
    // Deux formes de couleur, espacées : les anciens modèles comprennent 0x31 (9 octets), les récents 0x3B.
    zengge: () => wrap(mhColor(rgb, true), zenggeHsv(rgb)),
    triones: () => [trionesColor(rgb)],
    elk: () => elkColorFrames('ledble', rgb),
  });
const zenggeEffect = (t: DriverTarget, e: Effect, s: number): Promise<void> =>
  zenggeSend(t, {
    zengge: () => wrap(mhEffect(e.code, s)),
    triones: () => [trionesEffect(e.code, s)],
    elk: () => [...elkEffectFrames('ledble', classicEffectCode(e.id) ?? e.code), ...elkSpeedFrames('ledble', s)],
  });
const zenggeBle: Driver = {
  power: (t, on) =>
    zenggeSend(t, {
      // 0x71 pour les anciens, 0x3B pour les récents (lednetwf_ble) : les deux, espacés.
      zengge: () => wrap(mhPower(on), zenggePower(on)),
      triones: () => [trionesPower(on)],
      elk: () => elkPowerFrames('ledble', on),
    }),
  color: (t, rgb) => zenggeColor(t, keepLevel(t, rgb)),
  brightness: (t, p) => zenggeColor(t, dimmed(t, p)),
  brightnessIsColor: true,
  effects: () => LEDNET_PRESETS,
  catalog: () => LEDNET_CATALOG,
  effect: (t, e, s) => zenggeEffect(t, e, s),
  speed: async (t, p) => {
    const e = currentEffect(t, [...LEDNET_PRESETS, ...LEDNET_CATALOG]);
    if (e) await zenggeEffect(t, e, p);
  },
};

// MohuanLED et Govee en Bluetooth : protocoles communautaires, à confirmer sur un vrai ruban.
const mohuan: Driver = {
  power: (t, on) => sendBle(t.address, MOHUAN, mohuanPower(on)),
  color: (t, rgb) => sendBle(t.address, MOHUAN, mohuanColor(keepLevel(t, rgb))),
  brightness: (t, p) => sendBle(t.address, MOHUAN, mohuanColor(dimmed(t, p))),
  brightnessIsColor: true,
  effects: () => MOHUAN_EFFECTS,
  effect: (t, e, s) => sendBle(t.address, MOHUAN, mohuanEffect(e.code, s)),
  speed: async (t, p) => {
    const e = currentEffect(t, MOHUAN_EFFECTS);
    if (e) await sendBle(t.address, MOHUAN, mohuanEffect(e.code, p));
  },
};

const goveeBle: Driver = {
  power: (t, on) => sendBle(t.address, GOVEE_BLE, goveeBlePower(on)),
  color: (t, rgb) => sendBle(t.address, GOVEE_BLE, goveeBleColor(goveeBleModel(t.rawName), rgb)),
  brightness: (t, p) => sendBle(t.address, GOVEE_BLE, goveeBleBrightness(goveeBleModel(t.rawName), p)),
};

const sp110e: Driver = {
  power: (t, on) => sendBle(t.address, SP110E, sp110ePower(on)),
  color: (t, rgb) => sendBle(t.address, SP110E, sp110eColor(rgb)),
  brightness: (t, p) => sendBle(t.address, SP110E, sp110eBrightness(p)),
};

const sp107e: Driver = {
  power: (t, on) => sendBle(t.address, SP110E, sp107ePower(on)),
  color: (t, rgb) => sendBle(t.address, SP110E, ...sp107eColor(rgb)),
  brightness: (t, p) => sendBle(t.address, SP110E, sp107eBrightness(p)),
};

const banlanxOf = (t: DriverTarget): BanlanxVersion => (t.model === 'v3' ? 3 : t.model === 'v2' ? 2 : banlanxVersion(t.rawName) ?? 2);
const banlanx: Driver = {
  power: (t, on) => sendBle(t.address, SP110E, banlanxPower(banlanxOf(t), on)),
  color: (t, rgb) => sendBle(t.address, SP110E, ...banlanxColor(banlanxOf(t), rgb, t.state?.brightness ?? 100)),
  brightness: (t, p) => sendBle(t.address, SP110E, banlanxBrightness(banlanxOf(t), p)),
};

const keepsmile: Driver = {
  power: (t, on) => sendBle(t.address, KEEPSMILE, keepsmilePower(on)),
  color: (t, rgb) => sendBle(t.address, KEEPSMILE, keepsmileColor(rgb, t.state?.brightness ?? 100)),
  brightness: (t, p) => sendBle(t.address, KEEPSMILE, keepsmileColor(t.state?.rgb ?? WHITE, p)),
};

const raingel: Driver = {
  power: (t, on) => sendBle(t.address, RAINGEL, raingelPower(on)),
  color: (t, rgb) => sendBle(t.address, RAINGEL, raingelColor(rgb), raingelBrightness(t.state?.brightness ?? 100)),
  brightness: (t, p) => sendBle(t.address, RAINGEL, raingelBrightness(p)),
};

const daybetter: Driver = {
  power: (t, on) => sendBle(t.address, DAYBETTER, daybetterPower(on)),
  color: (t, rgb) => sendBle(t.address, DAYBETTER, daybetterColor(rgb)),
  brightness: (t, p) => sendBle(t.address, DAYBETTER, daybetterBrightness(p)),
};

const helloFairy: Driver = {
  power: (t, on) => sendBle(t.address, HELLO_FAIRY, fairyPower(on)),
  color: (t, rgb) => sendBle(t.address, HELLO_FAIRY, fairyColor(rgb, t.state?.brightness ?? 100)),
  brightness: (t, p) => sendBle(t.address, HELLO_FAIRY, fairyColor(t.state?.rgb ?? WHITE, p)),
};

const nusProfile = (t: DriverTarget): BleProfile => (nusKind(t.rawName) === 'moonside' ? NUS_ACK : NUS);
const nusLed: Driver = {
  power: (t, on) => sendBle(t.address, nusProfile(t), nusPower(nusKind(t.rawName), on)),
  color: (t, rgb) => sendBle(t.address, nusProfile(t), nusColor(nusKind(t.rawName), rgb)),
  brightness: (t, p) => sendBle(t.address, nusProfile(t), nusBrightness(nusKind(t.rawName), p)),
};

/**
 * Hue en Bluetooth : la lampe n'accepte un téléphone qu'en mode « visible » (HueBLE, usage.rst ; diyHue appaire
 * d'abord). Un échec veut presque toujours dire ça, pas « trop loin ».
 */
const hueSend = (address: string, profile: BleProfile, frame: number[]): Promise<void> =>
  sendBle(address, profile, frame).catch((e: Error) => {
    if (e.message === tr('Active le Bluetooth du téléphone.')) throw e;
    throw new Error(tr('Dans l’appli Hue, rends la lampe visible (Réglages › Assistants vocaux), puis réessaie.'));
  });
const hueBle: Driver = {
  white: (t, k) => hueSend(t.address, HUE_BLE_WHITE, hueBleWhite(k)),
  power: (t, on) => hueSend(t.address, HUE_BLE_POWER, hueBlePower(on)),
  color: (t, rgb) => hueSend(t.address, HUE_BLE_COLOR, hueBleColor(rgb)),
  brightness: (t, p) => hueSend(t.address, HUE_BLE_BRIGHTNESS, hueBleBrightness(p)),
};

// ── Wi-Fi ──────────────────────────────────────────────────────────────────────────

/** Magic Home : le modèle (lu une fois par l'état) dit si la couleur tient sur 8 ou 9 octets. */
const mhModels = new Map<string, number>();
async function mhNine(t: DriverTarget): Promise<boolean> {
  if (!mhModels.has(t.address)) {
    const reply = await tcp(t.address, MAGIC_HOME_TCP_PORT, MH_QUERY, 14).catch(() => []);
    const model = parseMhState(reply)?.model;
    // Retenu seulement si la lecture a réussi : un ruban occupé sera relu au prochain envoi.
    if (model !== undefined) mhModels.set(t.address, model);
    return mhNineBytes(model ?? 0);
  }
  return mhNineBytes(mhModels.get(t.address) ?? 0);
}
const mh = (t: DriverTarget, bytes: number[]): Promise<unknown> => tcp(t.address, MAGIC_HOME_TCP_PORT, bytes);
const magicHome: Driver = {
  isOn: async (t) => parseMhState(await tcp(t.address, MAGIC_HOME_TCP_PORT, MH_QUERY, 14))?.on,
  power: async (t, on) => void (await mh(t, mhPower(on))),
  color: async (t, rgb) => void (await mh(t, mhColor(keepLevel(t, rgb), await mhNine(t)))),
  brightness: async (t, p) => void (await mh(t, mhColor(dimmed(t, p), await mhNine(t)))),
  brightnessIsColor: true,
  effects: () => LEDNET_PRESETS,
  catalog: () => LEDNET_CATALOG,
  effect: async (t, e, s) => void (await mh(t, mhEffect(e.code, s))),
  speed: async (t, p) => {
    const e = currentEffect(t, [...LEDNET_PRESETS, ...LEDNET_CATALOG]);
    if (e) await mh(t, mhEffect(e.code, p));
  },
};

/** Govee ne répond à aucun ordre : on lui demande son état juste après, seule preuve qu'elle l'a reçu. */
const goveeAsk = (t: DriverTarget, ...msgs: string[]): Promise<boolean> =>
  udpAsk(t.address, GOVEE_CONTROL_PORT, [...msgs, GOVEE_STATE], (b) => goveeOn(bytesToText([...b])), GOVEE_REPLY_PORT);
const govee = (t: DriverTarget, msg: string): Promise<void> => goveeAsk(t, msg).then(() => undefined);
const goveeLan: Driver = {
  isOn: (t) => goveeAsk(t),
  power: (t, on) => govee(t, goveePower(on)),
  color: (t, rgb) => govee(t, goveeColor(rgb)),
  brightness: (t, p) => govee(t, goveeBrightness(p)),
  white: (t, k) => govee(t, goveeWhite(k)),
};

const call = (t: DriverTarget, c: HttpCall): Promise<void> => http(t.address, c).then(() => undefined);

const wled: Driver = {
  isOn: async (t) => wledOn(await http(t.address, WLED_STATE)),
  power: (t, on) => call(t, wledPower(on)),
  color: (t, rgb) => call(t, wledColor(rgb)),
  brightness: (t, p) => call(t, wledBrightness(p)),
  effects: () => WLED_EFFECTS,
  effect: (t, e, s) => call(t, wledEffect(e.code, s)),
  speed: async (t, p) => {
    const e = currentEffect(t, WLED_EFFECTS);
    if (e) await call(t, wledEffect(e.code, p));
  },
};

/** Shelly 2e génération : profil RGBW par défaut, RGB si l'appareil refuse. */
async function shellyCall(t: DriverTarget, make: (kind: ShellyKind) => HttpCall): Promise<void> {
  const kind = (t.meta?.shelly as ShellyKind | undefined) ?? 'gen1';
  try {
    await call(t, make(kind));
  } catch (e) {
    if (kind !== 'rgbw') throw e;
    await call(t, make('rgb'));
  }
}
const shelly: Driver = {
  isOn: async (t) => {
    const kind = (t.meta?.shelly as ShellyKind | undefined) ?? 'gen1';
    const read = (k: ShellyKind): Promise<unknown> => http(t.address, shellyState(k));
    return shellyOn(await read(kind).catch((e: Error) => (kind === 'rgbw' ? read('rgb') : Promise.reject(e))));
  },
  power: (t, on) => shellyCall(t, (k) => shellyPower(k, on)),
  color: (t, rgb) => shellyCall(t, (k) => shellyColor(k, rgb)),
  brightness: (t, p) => shellyCall(t, (k) => shellyBrightness(k, p)),
};

const notFollowed = (): Error => new Error(tr('La lumière n’a pas suivi. Réessaie.'));
/** Tasmota et OpenBeken disent dans leur réponse s'ils sont allumés, ou s'ils refusent l'ordre. */
async function tasmotaDo(t: DriverTarget, c: HttpCall, want?: boolean): Promise<unknown> {
  const reply = await http(t.address, c);
  const on = tasmotaOn(reply);
  if (tasmotaRefused(reply) || (want !== undefined && on !== undefined && on !== want)) throw notFollowed();
  return reply;
}
const tasmotaCall = (t: DriverTarget, c: HttpCall): Promise<void> => tasmotaDo(t, c).then(() => undefined);
const tasmotaRead = async (t: DriverTarget): Promise<boolean | undefined> => tasmotaOn(await http(t.address, TASMOTA_STATE));
const tasmota: Driver = {
  isOn: tasmotaRead,
  powerChecked: true,
  power: async (t, on) => void (await tasmotaDo(t, tasmotaPower(on), on)),
  color: (t, rgb) => tasmotaCall(t, tasmotaColor(rgb)),
  brightness: (t, p) => tasmotaCall(t, tasmotaBrightness(p)),
  // Seulement si l'état annonce des blancs (CT) : sinon, la couleur approchée.
  white: (t, k) => tasmotaCall(t, tasmotaWhite(k)),
  hasWhite: (t) => t.meta?.ct === '1',
};

/**
 * OpenBeken (ruban Tuya libéré) : commandes Tasmota, plus, pour un ruban à pixels, les animations intégrées et un
 * motif qui défile grâce à un petit script exécuté dans le ruban (il continue téléphone éteint).
 */
const pixelsOf = (t: DriverTarget): number => Number(t.meta?.pixels ?? 0);
const ctxOf = (t: DriverTarget, level = t.state?.brightness ?? 100) => ({ n: pixelsOf(t) || 100, level });
/**
 * Longueur réelle du ruban (`meta.length`, réglée dans « Créer mon ambiance ») : la configuration peut annoncer plus de
 * LED qu'il n'y en a (Guillaume : 200 annoncées, 84 réelles). Les dessins s'y calent ; les ambiances livrées gardent
 * la longueur de la configuration, avec laquelle elles ont été validées.
 */
export const stripLength = (t: { meta?: Record<string, string> }): number => Number(t.meta?.length) || Number(t.meta?.pixels) || 100;
const drawCtx = (t: DriverTarget, level = t.state?.brightness ?? 100) => ({ n: stripLength(t), level });
/** Ce qui tourne en ce moment dans le ruban : un motif dessiné ou une ambiance de l'appli (à reconstruire si la luminosité change). */
function runningScript(t: DriverTarget, level?: number, speed = t.state?.speed ?? 55): string[] | undefined {
  const effect = t.state?.effect ?? '';
  if (effect === MOTIF_EFFECT_ID) {
    const motif = decodeMotif(t.meta?.motif);
    return motif ? motifScript(motif, ctxOf(t, level), speed) : undefined;
  }
  if (effect === CREATION_EFFECT_ID) {
    const c = decodeCreation(t.meta?.creation);
    // La création garde sa propre vitesse (choisie dans l'éditeur).
    return c ? creationScript(c, drawCtx(t, level)) : undefined;
  }
  if (effect.startsWith(AMBIANCE_EFFECT_PREFIX)) {
    return BUILTIN_AMBIANCES.find((a) => a.id === effect.slice(AMBIANCE_EFFECT_PREFIX.length))?.build?.(ctxOf(t, level));
  }
  return undefined;
}
/** Allumé mais noir, sans effet connu de l'appli : un script oublié tenait le ruban. On l'arrête et on remet une couleur. */
async function leaveBlack(t: DriverTarget, reply: unknown): Promise<void> {
  if (t.state?.effect || !obkIsBlack(reply)) return;
  if (pixelsOf(t)) await obkStopEffectsNow(t.address);
  await call(t, tasmotaColor(t.state?.rgb ?? WHITE));
}
const openbeken: Driver = {
  isOn: (t) => exclusive(t.address, () => tasmotaRead(t)),
  powerChecked: true,
  // Tout passe par la file du ruban (`exclusive`) : une commande ne double jamais une réécriture de script en cours.
  power: (t, on) =>
    exclusive(t.address, async () => {
      const running = !!runningScript(t);
      // Le script redessine les pixels : il faut l'arrêter pour éteindre, le relancer pour rallumer. Toujours l'arrêter :
      // il peut tourner sans que l'appli le sache (réinstallée, lancé par un autre téléphone).
      if (!on && pixelsOf(t)) await obkRun(t.address, ['stopAllScripts']);
      const reply = await tasmotaDo(t, tasmotaPower(on), on);
      if (on && running) await obkRun(t.address, OBK_START_MOTIF);
      else if (on) await leaveBlack(t, reply);
    }),
  color: (t, rgb) =>
    exclusive(t.address, async () => {
      // Toujours arrêter les effets d'un ruban à pixels : une ambiance peut être en route sans être encore retenue.
      if (pixelsOf(t)) await obkStopEffectsNow(t.address);
      await call(t, tasmotaColor(rgb));
    }),
  brightness: (t, p) =>
    exclusive(t.address, async () => {
      const script = runningScript(t, p);
      // Les pixels d'un script sont posés un à un : la luminosité est dans le script, on le réécrit.
      if (script) await obkScriptNow(t.address, script);
      else await leaveBlack(t, await http(t.address, tasmotaBrightness(p)));
    }),
  // Ampoule OpenBeken à LED blanches (CT annoncé, pas un ruban à pixels) : vrai blanc chaud / froid.
  white: (t, k) =>
    exclusive(t.address, async () => {
      await obkStopEffectsNow(t.address);
      await call(t, tasmotaWhite(k));
    }),
  hasWhite: (t) => t.meta?.ct === '1' && !pixelsOf(t),
  // Script en cours (ambiance, dessin) : changer la luminosité réécrit tout le script (~1 s) ; seulement au lâcher.
  liveBrightness: (t) => !runningScript(t),
  effects: (t) => (pixelsOf(t) ? OBK_ANIMS : []),
  effect: (t, e, s, rgb) => obkAnim(t.address, e.code, s, COLORED_ANIMS.includes(e.id) ? (rgb ?? t.state?.rgb) : undefined),
  speed: async (t, p) => {
    if (t.state?.effect === MOTIF_EFFECT_ID) {
      const script = runningScript(t, undefined, p);
      if (script) return obkScript(t.address, script);
    }
    const anim = currentEffect(t, OBK_ANIMS);
    if (anim) await obkAnim(t.address, anim.code, p, COLORED_ANIMS.includes(anim.id) ? t.state?.rgb : undefined);
  },
  motif: (t, motif, s) => obkScript(t.address, motifScript(motif, ctxOf(t), s)),
  creation: (t, c) => obkScript(t.address, creationScript(c, drawCtx(t))),
  ambiance: async (t, id) => {
    const lines = BUILTIN_AMBIANCES.find((a) => a.id === id)?.build?.(ctxOf(t));
    if (lines) await obkScript(t.address, lines);
  },
  hasMotif: (t) => pixelsOf(t) > 0,
  ambiances: (t) => (pixelsOf(t) > 0 ? BUILTIN_AMBIANCES.filter((a) => a.build).map((a) => a.id) : []),
};

/** ESPHome : le nom de la lumière se lit une fois dans le flux `/events`. */
const esphomeIds = new Map<string, string>();
async function esphomeLight(t: DriverTarget): Promise<string> {
  const known = t.meta?.light ?? esphomeIds.get(t.address);
  if (known) return known;
  const id = parseEsphomeLights(await readEvents(`http://${t.address}/events`))[0];
  if (!id) throw new Error(tr('Pas de réponse : vérifie qu’il est allumé et sur le même Wi-Fi.'));
  esphomeIds.set(t.address, id);
  return id;
}
const esphome: Driver = {
  isOn: async (t) => esphomeOn(await http(t.address, esphomeState(await esphomeLight(t)))),
  power: async (t, on) => call(t, esphomePower(await esphomeLight(t), on)),
  color: async (t, rgb) => call(t, esphomeColor(await esphomeLight(t), rgb)),
  brightness: async (t, p) => call(t, esphomeBrightness(await esphomeLight(t), p)),
};

async function yee(t: DriverTarget, cmd: string): Promise<void> {
  const reply = bytesToText(await tcp(t.address, Number(t.meta?.port ?? 55443), cmd, -1));
  // Une annonce de la lampe peut arriver avant sa réponse : seul un refus net est une erreur, `isOn` vérifie le reste.
  if (/"error"\s*:/.test(reply)) throw new Error(tr('Pas de réponse : vérifie qu’il est allumé et sur le même Wi-Fi.'));
}
const yeelight: Driver = {
  isOn: async (t) => yeelightOn(bytesToText(await tcp(t.address, Number(t.meta?.port ?? 55443), YEELIGHT_STATE, -1))),
  power: (t, on) => yee(t, yeelightPower(on)),
  color: (t, rgb) => yee(t, yeelightColor(rgb)),
  brightness: (t, p) => yee(t, yeelightBrightness(p)),
  white: (t, k) => yee(t, yeelightWhite(k)),
  hasColor: (t) => t.meta?.color !== '0',
};

/** WiZ répond à chaque ordre ; les modèles à commandes signées répondent un refus. */
const wizSend = async (t: DriverTarget, msg: string): Promise<void> => {
  const reply = await udpAsk(t.address, WIZ_PORT, [msg], (b) => {
    const r = parseWizState(bytesToText([...b]));
    return r && (r.refused || r.method === 'setPilot') ? r : undefined;
  });
  if (reply.refused) throw notFollowed();
};
const wizDriver: Driver = {
  isOn: (t) => udpAsk(t.address, WIZ_PORT, [WIZ_STATE], (b) => parseWizState(bytesToText([...b]))?.on),
  power: (t, on) => wizSend(t, wizPower(on)),
  color: (t, rgb) => wizSend(t, wizColor(rgb, t.state?.brightness ?? 100)),
  brightness: (t, p) => wizSend(t, wizBrightness(p)),
  white: (t, k) => wizSend(t, wizWhite(k, t.state?.brightness ?? 100)),
};

const kasaStrip = (t: DriverTarget): boolean => t.meta?.strip === '1';
/** La réponse (longueur sur 4 octets, puis texte chiffré) dit si la lampe a accepté et si elle est allumée. */
const kasaAsk = async (t: DriverTarget, msg: string, bytes: number, timeoutMs?: number): Promise<ReturnType<typeof kasaState>> =>
  kasaState(kasaDecrypt((await tcp(t.address, KASA_PORT, kasaTcpFrame(msg), bytes, timeoutMs)).slice(4)));
const kasaSend = async (t: DriverTarget, msg: string): Promise<void> => {
  if ((await kasaAsk(t, msg, 5)).refused) throw notFollowed();
};
const kasaDriver: Driver = {
  // État complet : plusieurs paquets, de taille inconnue ; on lit pendant un court instant.
  isOn: async (t) => (await kasaAsk(t, KASA_PROBE, 4096, 700)).on,
  power: (t, on) => kasaSend(t, kasaPower(kasaStrip(t), on)),
  color: (t, rgb) => kasaSend(t, kasaColor(kasaStrip(t), rgb, t.state?.brightness ?? 100)),
  brightness: (t, p) => kasaSend(t, kasaBrightness(kasaStrip(t), p)),
  white: (t, k) => kasaSend(t, kasaWhite(kasaStrip(t), k, t.state?.brightness ?? 100)),
  hasColor: (t) => t.meta?.color !== '0',
};

/** Twinkly : version d'API et jeton par adresse, gardés en mémoire (le jeton dure ~4 h ; renouvelé avant). */
const twinklySessions = new Map<string, { api: 1 | 2; token: string; until: number }>();
async function twinklySession(t: DriverTarget): Promise<{ api: 1 | 2; token: string }> {
  const known = twinklySessions.get(t.address);
  if (known && known.until > Date.now()) return known;
  const api: 1 | 2 = (await http(t.address, twinklyGestalt(1), 2500).then(() => true, () => false)) ? 1 : 2;
  const challenge = btoa(String.fromCharCode(...Array.from({ length: 32 }, () => Math.floor(Math.random() * 256))));
  const login = (await http(t.address, twinklyLogin(api, challenge))) as { authentication_token?: string; authentication_token_expires_in?: number };
  if (!login?.authentication_token) throw new Error(tr('Pas de réponse : vérifie qu’il est allumé et sur le même Wi-Fi.'));
  await http(t.address, twinklyVerify(api, login.authentication_token));
  const session = { api, token: login.authentication_token, until: Date.now() + Math.max(60, (login.authentication_token_expires_in ?? 14400) - 300) * 1000 };
  twinklySessions.set(t.address, session);
  return session;
}
/** Une commande Twinkly ; si le jeton a expiré entre-temps (401), on en refait un et on réessaie une fois. */
async function twinklyDo(t: DriverTarget, calls: (s: { api: 1 | 2; token: string }) => HttpCall[]): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    const s = await twinklySession(t);
    try {
      for (const call of calls(s)) if (twinklyRefused(await http(t.address, call))) throw noAnswer();
      return;
    } catch (e) {
      twinklySessions.delete(t.address);
      if (attempt) throw e;
    }
  }
}
const twinklyDriver: Driver = {
  isOn: async (t) => {
    const s = await twinklySession(t);
    return twinklyOn(await http(t.address, twinklyState(s.api, s.token)));
  },
  // Rallumer : la couleur choisie dans l'appli, sinon l'animation enregistrée dans la guirlande (comme ttls).
  power: (t, on) => twinklyDo(t, (s) => [twinklyMode(s.api, s.token, on ? (t.state?.rgb ? 'color' : 'movie') : 'off')]),
  // API v1 : la couleur puis le mode ; v2 : l'inverse (ttls, set_static_colour).
  color: (t, rgb) =>
    twinklyDo(t, (s) => (s.api === 1 ? [twinklyColor(1, s.token, rgb), twinklyMode(1, s.token, 'color')] : [twinklyMode(2, s.token, 'color'), twinklyColor(2, s.token, rgb)])),
  brightness: (t, p) => twinklyDo(t, (s) => [twinklyBrightness(s.api, s.token, p)]),
};

const lifxMac = (t: DriverTarget): number[] => macBytes(t.meta?.mac ?? '');
/** L'accusé de réception de la lampe : sans lui, elle est débranchée ou hors de portée. */
const lifxSend = (t: DriverTarget, frame: number[]): Promise<void> =>
  udpAsk(t.address, LIFX_PORT, [frame], (b) => (parseLifx([...b])?.type === LIFX_TYPE.Acknowledgement ? true : undefined)).then(() => undefined);
const lifx: Driver = {
  isOn: (t) => udpAsk(t.address, LIFX_PORT, [lifxGetPower(lifxMac(t))], (b) => lifxOn(parseLifx([...b]))),
  power: (t, on) => lifxSend(t, lifxPower(lifxMac(t), on)),
  color: (t, rgb) => lifxSend(t, lifxColor(lifxMac(t), rgb, t.state?.brightness)),
  brightness: (t, p) =>
    lifxSend(t, t.state?.kelvin ? lifxWhite(lifxMac(t), t.state.kelvin, p) : lifxColor(lifxMac(t), t.state?.rgb ?? WHITE, p)),
  white: (t, k) => lifxSend(t, lifxWhite(lifxMac(t), k, t.state?.brightness)),
};

const token = (t: DriverTarget): string => t.meta?.token ?? '';
const nanoleaf: Driver = {
  isOn: async (t) => nanoleafOn(await http(t.address, nanoleafState(token(t)))),
  power: (t, on) => call(t, nanoleafPower(token(t), on)),
  color: (t, rgb) => call(t, nanoleafColor(token(t), rgb)),
  brightness: (t, p) => call(t, nanoleafBrightness(token(t), p)),
  white: (t, k) => call(t, nanoleafWhite(token(t), k)),
};

const elgato: Driver = {
  isOn: async (t) => elgatoOn(await http(t.address, ELGATO_STATE)),
  power: (t, on) => call(t, elgatoPower(on)),
  color: (t, rgb) => call(t, elgatoColor(rgb)),
  brightness: (t, p) => call(t, elgatoBrightness(p)),
  white: (t, k) => call(t, elgatoWhite(k)),
  hasColor: (t) => t.meta?.color !== '0',
};

const hueUser = (t: DriverTarget): string => t.meta?.user ?? '';
const hueId = (t: DriverTarget): string => t.meta?.light ?? '';
/** Le pont répond « 200 » même quand il refuse. */
const hueCall = async (t: DriverTarget, c: HttpCall): Promise<void> => {
  if (hueRefused(await http(t.address, c))) throw notFollowed();
};
const hue: Driver = {
  isOn: async (t) => {
    const light = await http(t.address, hueLight(hueUser(t), hueId(t)));
    return hueUnreachable(light) ? false : hueOn(light);
  },
  power: (t, on) => hueCall(t, huePower(hueUser(t), hueId(t), on)),
  color: (t, rgb) => hueCall(t, hueColor(hueUser(t), hueId(t), rgb)),
  brightness: (t, p) => hueCall(t, hueBrightness(hueUser(t), hueId(t), p)),
  white: (t, k) => hueCall(t, hueWhite(hueUser(t), hueId(t), k)),
  // Lampes ajoutées avant : on suppose des blancs sur une lampe couleur.
  hasWhite: (t) => t.meta?.ct !== '0',
  hasColor: (t) => t.meta?.color !== '0',
};

// Tuya : en direct sur le Wi-Fi, avec la clé donnée une fois par Smart Life. À confirmer sur une vraie lumière.
const tuyaMap = (t: DriverTarget): TuyaMap | undefined => readMap(t.meta?.map);
const tuyaDo = (t: DriverTarget, dps: (m: TuyaMap) => Dps): Promise<void> => tuyaSend(t, async (s) => {
  if (!(await s.control(dps(tuyaMap(t) ?? NEW_MAP)))) throw noAnswer();
});
const tuyaDriver: Driver = {
  isOn: (t) => tuyaSend(t, async (s) => tuyaOn(tuyaMap(t) ?? NEW_MAP, await s.query())),
  power: (t, on) => tuyaDo(t, (m) => tuyaPower(m, on)),
  color: (t, rgb) => tuyaDo(t, (m) => tuyaColor(m, rgb, t.state?.brightness ?? 100)),
  brightness: (t, p) => tuyaDo(t, (m) => tuyaBrightness(m, p, t.state?.kelvin ? undefined : t.state?.rgb)),
  white: (t, k) => tuyaDo(t, (m) => tuyaWhite(m, k, t.state?.brightness ?? 100)),
  hasColor: (t) => !!tuyaMap(t)?.color,
  hasWhite: (t) => !!tuyaMap(t)?.temp,
};

const DRIVERS: Partial<Record<FamilyId, Driver>> = {
  'elk-bledom': elk,
  triones,
  'zengge-ble': zenggeBle,
  sp110e,
  mohuan,
  govee: goveeBle,
  'hue-ble': hueBle,
  sp107e,
  banlanx,
  keepsmile,
  raingel,
  daybetter,
  'hello-fairy': helloFairy,
  'nus-led': nusLed,
  'magichome-wifi': magicHome,
  'govee-lan': goveeLan,
  wled,
  shelly,
  tasmota,
  openbeken,
  esphome,
  yeelight,
  lifx,
  wiz: wizDriver,
  twinkly: twinklyDriver,
  kasa: kasaDriver,
  tuya: tuyaDriver,
  nanoleaf,
  elgato,
  hue,
};

/** Le pilote d'un appareil, ou undefined si l'appli ne sait pas (encore) le piloter. */
export function driverOf(t: { family: string; meta?: Record<string, string> }): Driver | undefined {
  const d = DRIVERS[t.family as FamilyId];
  // Nanoleaf : rien à faire tant que le bouton n'a pas donné de jeton.
  if (t.family === 'nanoleaf' && !t.meta?.token) return undefined;
  if (t.family === 'hue' && !t.meta?.user) return undefined;
  // Tuya : rien à faire tant que Smart Life n'est pas relié.
  if (t.family === 'tuya' && !t.meta?.localKey) return undefined;
  return d;
}
