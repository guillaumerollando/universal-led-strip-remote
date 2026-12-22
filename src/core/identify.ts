import type { ElkModel } from './elk';
import type { FamilyId, Transport } from './families';
import { HUE_BLE_ADVERT } from './protocols/ble';

export type Confidence = 'sure' | 'probable';

/** Un appareil vu pendant un scan, déjà rattaché à une famille. */
export interface DetectedDevice {
  /** Clé stable : `ble:<adresse>` ou `wifi:<mac ou ip>`. */
  key: string;
  family: FamilyId;
  confidence: Confidence;
  transport: Transport;
  /** Nom annoncé par l'appareil (Bluetooth) ou modèle (Wi-Fi). */
  rawName: string;
  /** Adresse Bluetooth ou IP. */
  address: string;
  rssi?: number;
  /** Modèle exact quand l'appareil le donne (ex. variante ELK, version du protocole Tuya). */
  model?: string;
  /** Identifiant Tuya (gwId), lu dans l'annonce UDP. */
  tuyaId?: string;
  /**
   * Ce que le pilote doit retenir pour joindre l'appareil : port, jeton d'un pont Hue / Nanoleaf, numéro de lampe,
   * type de Shelly, MAC LIFX… (chaînes seulement : enregistré tel quel avec l'appareil).
   */
  meta?: Record<string, string>;
}

/** Ce que le scanner Bluetooth nous donne d'une annonce. */
export interface BleAdvert {
  id: string;
  name: string | null;
  serviceUUIDs?: string[] | null;
  rssi?: number | null;
  /** Données de fabricant de l'annonce, en octets (identifiant de fabricant sur les 2 premiers, petit-boutiste). */
  manufacturer?: number[] | null;
}

/** Govee : UUID de service annoncé par ses lampes, même sans nom (Beshelmek/govee_ble_lights, manifest.json). */
const GOVEE_ADVERT = '00010203-0405-0607-0809-0a0b0c0d2b11';
/** LEDDMX (barres et rubans « LED LAMP ») : service FFB0 annoncé (gastonmorixe/LEDDMX-BLE). */
const LEDDMX_ADVERT = /^(0000)?ffb0(-0000-1000-8000-00805f9b34fb)?$/i;
/** Raingel / DoHome VC-BLELIGHT : service AF30 annoncé, fabricant 0x5958 (agustinprod/vclights, Francesco149/lucente). */
const RAINGEL_ADVERT = /^(0000)?af30(-0000-1000-8000-00805f9b34fb)?$/i;
const RAINGEL_ID = 0x5958;
/** Daybetter : service C031 annoncé (grimsteel/daybetter-led-strip). */
const DAYBETTER_ADVERT = /^(0000)?c031(-0000-1000-8000-00805f9b34fb)?$/i;
/** Hello Fairy : service « transparent UART » de Microchip, aussi utilisé par d'autres appareils (d'où « probable » sans nom). */
const HELLO_FAIRY_SERVICE = '49535343-fe7d-4ae5-8fa9-9fafd205e455';
/** BanlanX : identifiant de fabricant 0x5053 (« SP »), ou 5053 en décimal sur certains SP611E (monty68/uniled). */
const BANLANX_IDS = new Set([0x5053, 5053]);
/** BanlanX : 1ᵉʳ octet des données de fabricant → version de protocole (uniled, banlanx2.py / banlanx3.py). */
const BANLANX_V2 = new Set([0x04, 0x10, 0x11, 0x12, 0x13, 0x14, 0x15, 0x17, 0x1b, 0x0d, 0x16]);
const BANLANX_V3 = new Set([0x09, 0x0a, 0x0e, 0x0f]);

/** Reconnaissance sans le nom (données de fabricant, services annoncés) : pour les appareils renommés ou muets. */
function identifyByData(adv: BleAdvert, name: string | undefined): DetectedDevice | null {
  const base = { key: `ble:${adv.id}`, confidence: 'sure' as const, transport: 'ble' as const, address: adv.id, rssi: adv.rssi ?? undefined };
  if (adv.serviceUUIDs?.some((u) => u.toLowerCase() === GOVEE_ADVERT)) return { ...base, family: 'govee', rawName: name || 'Govee' };
  const m = adv.manufacturer;
  // Le nom de ces lampes varie (VC-BLELIGHT, Light_xxxx, TONOR…) : seuls le service et le fabricant comptent.
  if (adv.serviceUUIDs?.some((u) => RAINGEL_ADVERT.test(u)) || (m && m.length >= 2 && (m[0] | (m[1] << 8)) === RAINGEL_ID)) {
    return { ...base, family: 'raingel', rawName: name || 'Raingel' };
  }
  if (adv.serviceUUIDs?.some((u) => DAYBETTER_ADVERT.test(u))) return { ...base, family: 'daybetter', rawName: name || 'Daybetter' };
  if (m && m.length >= 3 && BANLANX_IDS.has(m[0] | (m[1] << 8))) {
    const v = BANLANX_V2.has(m[2]) ? 'v2' : BANLANX_V3.has(m[2]) ? 'v3' : undefined;
    if (v) return { ...base, family: 'banlanx', rawName: name || 'BanlanX', model: v };
  }
  // Seulement sans nom : avec un nom, les règles ci-dessous sont plus précises (retour « 3 appareils vus, aucun nom », 2026-12-16).
  if (name) return null;
  if (adv.serviceUUIDs?.some((u) => u.toLowerCase() === HELLO_FAIRY_SERVICE)) {
    return { ...base, confidence: 'probable', family: 'hello-fairy', rawName: 'Hello Fairy' };
  }
  if (adv.serviceUUIDs?.some((u) => LEDDMX_ADVERT.test(u))) {
    return { ...base, confidence: 'probable', family: 'elk-bledom', rawName: 'LEDDMX', model: elkModel('LEDDMX') };
  }
  // Zengge / Magic Home récents : identifiants de fabricant 0x5A00 à 0x5AFF (8none1/lednetwf_ble).
  if (m && m.length >= 2 && m[1] === 0x5a) return { ...base, confidence: 'probable', family: 'zengge-ble', rawName: 'LEDnet' };
  return null;
}

interface NameRule {
  family: FamilyId;
  pattern: RegExp;
  confidence: Confidence;
}

/**
 * Règles par nom Bluetooth, de la plus précise à la plus vague.
 * Sources : intégrations Home Assistant (led_ble, elkbledom, ha-triones, SP110E-HASS)
 * et appareils vus chez Guillaume (ELK-BLEDOB, « MELK-OA21   92 »).
 */
const NAME_RULES: NameRule[] = [
  { family: 'elk-bledom', pattern: /^(ELK-|MELK|ELK_|ELK~|MODELX|XSL-|LED LIGHT STRIP|KS0[34]-)/i, confidence: 'sure' },
  // Contrôleurs à trames « 7e » ou « 7b » sur FFE0/FFE1 (elkbledom, 8none1/ledble-ledlamp, leddmx-ble-homeassistant).
  { family: 'elk-bledom', pattern: /^(JACKYLED|LED-|XROCKER|LEDDMX)/i, confidence: 'probable' },
  { family: 'triones', pattern: /^(Triones|QHM-|LEDBlue|Dream~|Flash|LD-0003|Trick-)/i, confidence: 'sure' },
  { family: 'zengge-ble', pattern: /^(LEDnet|ZENGGE|IOTWF|IOTB)/i, confidence: 'sure' },
  // Même nom, protocoles différents selon les contrôleurs : le pilote choisit d'après les services trouvés.
  { family: 'zengge-ble', pattern: /^(LEDBLE|BLE-LED|AP-)/i, confidence: 'probable' },
  // SP107E et la gamme BanlanX SP6xxE parlent d'autres protocoles que le SP110E (monty68/uniled).
  { family: 'sp110e', pattern: /^SP1(0[89]|1\d)E/i, confidence: 'sure' },
  { family: 'sp107e', pattern: /^SP107E/i, confidence: 'sure' },
  { family: 'banlanx', pattern: /^SP6(1[1347]|2[0134])E/i, confidence: 'sure' },
  { family: 'mohuan', pattern: /^BJ_LED/i, confidence: 'sure' },
  { family: 'govee', pattern: /^(ihoment_|Govee_|GBK_|Minger_)/i, confidence: 'sure' },
  { family: 'keepsmile', pattern: /^(KS03~)/i, confidence: 'sure' },
  { family: 'raingel', pattern: /^VC-BLELIGHT/i, confidence: 'sure' },
  { family: 'hello-fairy', pattern: /^Hello Fairy/i, confidence: 'sure' },
  { family: 'nus-led', pattern: /^(L7161|L7183|DMRRBA|MOONSIDE)/i, confidence: 'sure' },
];

/** Préfixe de nom → variante de protocole ELK (voir `elk.ts`), du plus précis au plus vague. */
export function elkModel(name: string): ElkModel {
  const n = name.trim();
  if (/^MELK-OF21/i.test(n)) return 'melk-of21';
  if (/^MELK-OG10/i.test(n)) return 'melk-og10';
  if (/^MELK-O[AFC]10/i.test(n)) return 'melk-ox';
  if (/^(MELK|MODELX)/i.test(n)) return 'melk';
  if (/^ELK-BLEDOB|^ELK-BLEDOM0E/i.test(n)) return 'bledob';
  if (/^ELK-BLEDDM/i.test(n)) return 'bleddm';
  if (/^ELK-BULB2/i.test(n)) return 'bulb2';
  if (/^(ELK-BULB|ELK-LAMPL)/i.test(n)) return 'bulb';
  if (/^ELK-BTCW/i.test(n)) return 'btcw';
  if (/^KS0[34]-/i.test(n)) return 'ks03';
  if (/^(JACKYLED|LED-)/i.test(n)) return 'jacky';
  if (/^(XROCKER|LEDDMX)/i.test(n)) return 'xrocker';
  return 'elk';
}

/** Rattache une annonce Bluetooth à une famille connue, ou `null` si ce n'est pas un contrôleur LED connu. */
export function identifyBle(adv: BleAdvert): DetectedDevice | null {
  const name = adv.name?.trim();
  // Lampes Philips Hue récentes : reconnues au service Bluetooth de Signify (FE0F), quel que soit leur nom.
  if (adv.serviceUUIDs?.some((u) => u.toLowerCase() === HUE_BLE_ADVERT || u.toLowerCase() === 'fe0f')) {
    return {
      key: `ble:${adv.id}`,
      family: 'hue-ble',
      confidence: 'sure',
      transport: 'ble',
      rawName: name || 'Philips Hue',
      address: adv.id,
      rssi: adv.rssi ?? undefined,
    };
  }
  const byData = identifyByData(adv, name);
  if (byData) return byData;
  if (!name) return null;
  const rule = NAME_RULES.find((r) => r.pattern.test(name));
  if (!rule) return null;
  return {
    key: `ble:${adv.id}`,
    family: rule.family,
    confidence: rule.confidence,
    transport: 'ble',
    rawName: name,
    address: adv.id,
    rssi: adv.rssi ?? undefined,
    model: rule.family === 'elk-bledom' ? elkModel(name) : undefined,
  };
}

// ── Wi-Fi ────────────────────────────────────────────────────────────────

/** Message envoyé en broadcast UDP 48899 ; les contrôleurs Magic Home répondent « ip,mac,modèle ». */
export const MAGIC_HOME_PROBE = 'HF-A11ASSISTHREAD';
export const MAGIC_HOME_PORT = 48899;
/** Ports où les appareils Tuya s'annoncent d'eux-mêmes toutes les ~5 s. */
export const TUYA_PORTS = [6666, 6667, 7000] as const;
/** Govee : requête multicast sur 4001, réponses sur 4002 (si le contrôle LAN est activé dans Govee Home). */
export const GOVEE_MULTICAST = '239.255.255.250';
export const GOVEE_SCAN_PORT = 4001;
export const GOVEE_REPLY_PORT = 4002;
export const GOVEE_PROBE = JSON.stringify({ msg: { cmd: 'scan', data: { account_topic: 'reserve' } } });

/** Lit la réponse d'un contrôleur Magic Home, ex. `192.168.1.20,ACCF23A1B2C3,AK001-ZJ2101`. */
export function parseMagicHomeReply(text: string, fromIp: string): DetectedDevice | null {
  if (text === MAGIC_HOME_PROBE) return null;
  const [ip, mac, model] = text.trim().split(',');
  if (!ip || !mac || !/^[0-9A-F]{12}$/i.test(mac)) return null;
  return {
    key: `wifi:${mac.toUpperCase()}`,
    family: 'magichome-wifi',
    confidence: 'sure',
    transport: 'wifi',
    rawName: model || 'Magic Home',
    address: ip || fromIp,
    model,
  };
}

/**
 * Annonce d'un appareil Tuya (ports 6666 / 6667 / 7000). Quand elle est déchiffrée, on connaît l'identifiant
 * de l'appareil et sa version de protocole ; sinon on garde au moins son IP.
 */
export function tuyaFromBroadcast(fromIp: string, info?: { gwId: string; ip: string; version?: string; productKey?: string } | null): DetectedDevice {
  return {
    key: info ? `tuya:${info.gwId}` : `wifi:${fromIp}`,
    family: 'tuya',
    confidence: 'sure',
    transport: 'wifi',
    rawName: 'Appareil Tuya',
    address: info?.ip ?? fromIp,
    model: info?.version,
    tuyaId: info?.gwId,
  };
}

/** Lit la réponse JSON d'un appareil Govee au scan LAN. */
export function parseGoveeReply(text: string, fromIp: string): DetectedDevice | null {
  try {
    const data = (JSON.parse(text) as { msg?: { cmd?: string; data?: { ip?: string; device?: string; sku?: string } } })
      .msg?.data;
    if (!data?.device) return null;
    return {
      key: `wifi:${data.device}`,
      family: 'govee-lan',
      confidence: 'sure',
      transport: 'wifi',
      rawName: data.sku ? `Govee ${data.sku}` : 'Govee',
      address: data.ip ?? fromIp,
      model: data.sku,
    };
  } catch {
    return null;
  }
}
