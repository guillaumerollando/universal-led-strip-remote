/**
 * Les familles de contrôleurs LED connues de l'appli.
 *
 * Une « famille » = une puce et un protocole. Des dizaines de marques et d'applis
 * différentes vendent la même famille sous leur propre nom : c'est tout le problème
 * que l'appli résout.
 */
import { TUYA_LINKABLE } from './tuya/config';


export type Transport = 'ble' | 'wifi' | 'ir';

export type FamilyId =
  | 'elk-bledom'
  | 'triones'
  | 'zengge-ble'
  | 'sp110e'
  | 'mohuan'
  | 'govee'
  | 'hue-ble'
  | 'sp107e'
  | 'banlanx'
  | 'keepsmile'
  | 'raingel'
  | 'daybetter'
  | 'hello-fairy'
  | 'nus-led'
  | 'magichome-wifi'
  | 'govee-lan'
  | 'wled'
  | 'shelly'
  | 'tasmota'
  | 'openbeken'
  | 'esphome'
  | 'yeelight'
  | 'lifx'
  | 'wiz'
  | 'kasa'
  | 'twinkly'
  | 'nanoleaf'
  | 'elgato'
  | 'hue-bridge'
  | 'hue'
  | 'tuya'
  | 'ir-nec';

/** Ce que l'appli sait faire elle-même avec la famille (sans l'appli d'origine). */
export interface Capabilities {
  power: boolean;
  color: boolean;
  brightness: boolean;
}

export interface OfficialApp {
  name: string;
  /** Recherche Play Store : les identifiants de paquet de ces applis changent souvent. */
  playQuery: string;
}

export interface Family {
  id: FamilyId;
  label: string;
  transport: Transport;
  /** Les applis d'origine, la plus répandue en premier. */
  apps: OfficialApp[];
  capabilities: Capabilities;
  /** Une phrase pour les développeurs : pourquoi ou comment on la reconnaît. */
  note: string;
  /**
   * Marque connue du public (« Philips Hue », « Govee »…) : affichée telle quelle, elle dit quelque chose à
   * l'utilisateur. Absente pour les contrôleurs sans marque d'AliExpress (on n'affiche jamais le nom de puce).
   */
  brand?: string;
  /** Autorisation à donner une fois sur l'appareil (bouton à presser) avant de pouvoir le piloter. */
  pairing?: 'hue-button' | 'nanoleaf-button' | 'smart-life';
  /** Système fermé : reconnu, jamais piloté. */
  closed?: boolean;
}

const NONE: Capabilities = { power: false, color: false, brightness: false };
const FULL: Capabilities = { power: true, color: true, brightness: true };

export const FAMILIES: Record<FamilyId, Family> = {
  'elk-bledom': {
    id: 'elk-bledom',
    label: 'ELK-BLEDOM',
    transport: 'ble',
    apps: [
      { name: 'duoCo Strip', playQuery: 'duoCo Strip' },
      { name: 'Lotus Lamp X', playQuery: 'Lotus Lamp X' },
      { name: 'Keepsmile', playQuery: 'Keepsmile' },
      { name: 'Lotus Lantern', playQuery: 'Lotus Lantern' },
    ],
    capabilities: FULL,
    note: 'Contrôleur Bluetooth le plus courant sur AliExpress (noms ELK-BLEDOM, ELK-BLEDOB, MELK…).',
  },
  triones: {
    id: 'triones',
    label: 'Triones',
    transport: 'ble',
    apps: [{ name: 'HappyLighting', playQuery: 'HappyLighting' }],
    capabilities: FULL,
    note: 'Contrôleur Bluetooth Triones / Magic Blue (noms Triones, QHM, LEDBlue, Dream…).',
  },
  'zengge-ble': {
    id: 'zengge-ble',
    label: 'Zengge (Bluetooth)',
    transport: 'ble',
    apps: [
      { name: 'Zengge', playQuery: 'Zengge' },
      { name: 'Magic Home Pro', playQuery: 'Magic Home Pro' },
      { name: 'LED Chord', playQuery: 'LED Chord' },
    ],
    capabilities: FULL,
    note: 'Contrôleur Zengge / Magic Home en Bluetooth (noms LEDnetWF, LEDBLE…).',
  },
  sp110e: {
    id: 'sp110e',
    label: 'SP110E',
    transport: 'ble',
    apps: [
      { name: 'LED Hue', playQuery: 'LED Hue SP110E' },
      { name: 'BanlanX', playQuery: 'BanlanX' },
    ],
    capabilities: FULL,
    note: 'Contrôleur pour rubans adressables (pixels) de la gamme SP1xxE.',
  },
  mohuan: {
    id: 'mohuan',
    label: 'Mohuan (BJ_LED)',
    transport: 'ble',
    apps: [{ name: 'MohuanLED', playQuery: 'MohuanLED' }],
    capabilities: FULL,
    note: 'Contrôleur Bluetooth vendu sous le nom BJ_LED (protocole de 8none1/bj_led, à confirmer).',
  },
  govee: {
    id: 'govee',
    label: 'Govee',
    transport: 'ble',
    apps: [{ name: 'Govee Home', playQuery: 'Govee Home' }],
    capabilities: FULL,
    note: 'Produit Govee vu en Bluetooth (ihoment, Govee, GBK…). Trames de 20 octets (à confirmer) ; les modèles récents chiffrés ne répondent pas : le Wi-Fi local reste possible.',
    brand: 'Govee',
  },
  'hue-ble': {
    id: 'hue-ble',
    label: 'Philips Hue (Bluetooth)',
    transport: 'ble',
    apps: [{ name: 'Philips Hue', playQuery: 'Philips Hue' }],
    capabilities: FULL,
    note: 'Lampe Hue récente en Bluetooth (service FE0F de Signify). Demande un appairage Android.',
    brand: 'Philips Hue',
  },
  sp107e: {
    id: 'sp107e',
    label: 'SP107E',
    transport: 'ble',
    apps: [{ name: 'LED Chord', playQuery: 'LED Chord SP107E' }],
    capabilities: FULL,
    note: 'Contrôleur pour rubans à pixels et matrices (protocole de monty68/uniled, led_chord.py).',
  },
  banlanx: {
    id: 'banlanx',
    label: 'BanlanX SP6xxE',
    transport: 'ble',
    apps: [{ name: 'BanlanX', playQuery: 'BanlanX' }],
    capabilities: FULL,
    note: 'Contrôleurs SP611E, SP617E, SP620E, SP621E, SP613E, SP614E, SP623E, SP624E (monty68/uniled), aussi reconnus à leurs données de fabricant (0x5053).',
  },
  keepsmile: {
    id: 'keepsmile',
    label: 'Keepsmile (KS03~)',
    transport: 'ble',
    apps: [{ name: 'Keepsmile', playQuery: 'Keepsmile' }],
    capabilities: FULL,
    note: 'Nouvelle puce Keepsmile / Tenmiro (service AFD0, protocole de themooer1/cheshire). Les KS03- anciens sont des ELK.',
  },
  raingel: {
    id: 'raingel',
    label: 'Raingel (VC-BLELIGHT)',
    transport: 'ble',
    apps: [{ name: 'Raingel', playQuery: 'Raingel' }],
    capabilities: FULL,
    note: 'Lampes et rubans DoHome (noms VC-BLELIGHT, Light_xxxx…), reconnus au service AF30 ou au fabricant 0x5958 (agustinprod/vclights, MIT).',
  },
  daybetter: {
    id: 'daybetter',
    label: 'Daybetter',
    transport: 'ble',
    apps: [{ name: 'DayBetter', playQuery: 'DayBetter' }],
    capabilities: FULL,
    brand: 'Daybetter',
    note: 'Rubans Daybetter Bluetooth, reconnus au service annoncé C031 (grimsteel/daybetter-led-strip, MIT).',
  },
  'hello-fairy': {
    id: 'hello-fairy',
    label: 'Hello Fairy',
    transport: 'ble',
    apps: [{ name: 'Hello Fairy', playQuery: 'Hello Fairy' }],
    capabilities: FULL,
    note: 'Guirlandes et rideaux lumineux (noms « Hello Fairy-… »), service 49535343-FE7D (fil Home Assistant « Hello Fairy BLE »).',
  },
  'nus-led': {
    id: 'nus-led',
    label: 'Lampe Bluetooth (UART)',
    transport: 'ble',
    apps: [
      { name: 'HiLighting', playQuery: 'HiLighting' },
      { name: 'Moonside', playQuery: 'Moonside Lighting' },
    ],
    capabilities: FULL,
    note: 'Lampes HiLighting (L7161, L7183), DMRRBA et Moonside, sur le service « Nordic UART ».',
  },
  'magichome-wifi': {
    id: 'magichome-wifi',
    label: 'Magic Home (Wi-Fi)',
    transport: 'wifi',
    apps: [
      { name: 'Magic Home Pro', playQuery: 'Magic Home Pro' },
      { name: 'Zengge', playQuery: 'Zengge' },
    ],
    capabilities: FULL,
    note: 'Contrôleur Wi-Fi Magic Home / Zengge : il a répondu à la sonde du port 48899 ; piloté en TCP 5577.',
    brand: 'Magic Home',
  },
  'govee-lan': {
    id: 'govee-lan',
    label: 'Govee (Wi-Fi)',
    transport: 'wifi',
    apps: [{ name: 'Govee Home', playQuery: 'Govee Home' }],
    capabilities: FULL,
    note: 'Produit Govee dont le contrôle local (LAN) est activé : UDP 4003.',
    brand: 'Govee',
  },
  wled: {
    id: 'wled',
    label: 'WLED',
    transport: 'wifi',
    apps: [{ name: 'WLED', playQuery: 'WLED' }],
    capabilities: FULL,
    note: 'Contrôleur ESP flashé avec WLED (mDNS _wled._tcp, API JSON).',
    brand: 'WLED',
  },
  shelly: {
    id: 'shelly',
    label: 'Shelly',
    transport: 'wifi',
    apps: [{ name: 'Shelly Smart Control', playQuery: 'Shelly Smart Control' }],
    capabilities: FULL,
    note: 'Shelly RGBW2, Duo RGBW, Plus RGBW PM : API HTTP locale.',
    brand: 'Shelly',
  },
  tasmota: {
    id: 'tasmota',
    label: 'Tasmota',
    transport: 'wifi',
    apps: [],
    capabilities: FULL,
    note: 'Micrologiciel libre Tasmota : commandes HTTP /cm.',
    brand: 'Tasmota',
  },
  openbeken: {
    id: 'openbeken',
    label: 'OpenBeken',
    transport: 'wifi',
    apps: [],
    capabilities: FULL,
    note: 'Micrologiciel libre OpenBeken (puces Beken des appareils Tuya libérés) : commandes Tasmota, animations et scripts de pixels.',
  },
  esphome: {
    id: 'esphome',
    label: 'ESPHome',
    transport: 'wifi',
    apps: [],
    capabilities: FULL,
    note: 'Micrologiciel libre ESPHome avec le serveur web activé (mDNS _esphomelib._tcp).',
    brand: 'ESPHome',
  },
  yeelight: {
    id: 'yeelight',
    label: 'Yeelight',
    transport: 'wifi',
    apps: [{ name: 'Yeelight', playQuery: 'Yeelight' }],
    capabilities: FULL,
    note: 'Yeelight avec « contrôle LAN » activé : découverte UDP 1982, commandes TCP 55443.',
    brand: 'Yeelight',
  },
  lifx: {
    id: 'lifx',
    label: 'LIFX',
    transport: 'wifi',
    apps: [{ name: 'LIFX', playQuery: 'LIFX' }],
    capabilities: FULL,
    note: 'Protocole LAN public de LIFX (UDP 56700).',
    brand: 'LIFX',
  },
  wiz: {
    id: 'wiz',
    label: 'WiZ',
    transport: 'wifi',
    apps: [{ name: 'WiZ', playQuery: 'WiZ Connected' }],
    capabilities: FULL,
    note: 'Lampes et rubans WiZ (dont Philips Smart LED Wi-Fi) : UDP 38899 en JSON (pywizlight). Les firmwares « pro » exigent des commandes signées.',
    brand: 'WiZ',
  },
  kasa: {
    id: 'kasa',
    label: 'TP-Link Kasa',
    transport: 'wifi',
    apps: [{ name: 'Kasa Smart', playQuery: 'Kasa Smart TP-Link' }],
    capabilities: FULL,
    note: 'Rubans et ampoules Kasa au protocole local historique (XOR, port 9999, python-kasa). Les Tapo et Kasa récents (KLAP) demandent le compte TP-Link.',
    brand: 'TP-Link Kasa',
  },
  twinkly: {
    id: 'twinkly',
    label: 'Twinkly',
    transport: 'wifi',
    apps: [{ name: 'Twinkly', playQuery: 'Twinkly' }],
    capabilities: FULL,
    note: 'Guirlandes Twinkly : découverte UDP 5555, API locale « xled » avec jeton sans secret (xled-docs, ttls).',
    brand: 'Twinkly',
  },
  nanoleaf: {
    id: 'nanoleaf',
    label: 'Nanoleaf',
    transport: 'wifi',
    apps: [{ name: 'Nanoleaf', playQuery: 'Nanoleaf' }],
    capabilities: FULL,
    note: 'Open API locale de Nanoleaf (port 16021), jeton obtenu en tenant le bouton marche.',
    brand: 'Nanoleaf',
    pairing: 'nanoleaf-button',
  },
  elgato: {
    id: 'elgato',
    label: 'Elgato',
    transport: 'wifi',
    apps: [{ name: 'Elgato Control Center', playQuery: 'Elgato Control Center' }],
    capabilities: FULL,
    note: 'Elgato Light Strip : API locale (port 9123).',
    brand: 'Elgato',
  },
  'hue-bridge': {
    id: 'hue-bridge',
    label: 'Pont Philips Hue',
    transport: 'wifi',
    apps: [{ name: 'Philips Hue', playQuery: 'Philips Hue' }],
    capabilities: NONE,
    note: 'Pont Hue (mDNS _hue._tcp) : autorisation en appuyant sur son bouton, puis ses lampes apparaissent.',
    brand: 'Philips Hue',
    pairing: 'hue-button',
  },
  hue: {
    id: 'hue',
    label: 'Philips Hue',
    transport: 'wifi',
    apps: [{ name: 'Philips Hue', playQuery: 'Philips Hue' }],
    capabilities: FULL,
    note: 'Lampe reliée à un pont Hue autorisé (API locale v1).',
    brand: 'Philips Hue',
  },
  tuya: {
    id: 'tuya',
    label: 'Tuya',
    transport: 'wifi',
    apps: [
      { name: 'Smart Life', playQuery: 'Smart Life' },
      { name: 'Tuya Smart', playQuery: 'Tuya Smart' },
    ],
    capabilities: TUYA_LINKABLE ? FULL : NONE,
    note: 'Appareil Tuya : sa clé de pilotage local vient du compte Smart Life, relié une fois par QR code (`core/tuya`). Sans identifiant client à la construction : seulement reconnu.',
    ...(TUYA_LINKABLE ? { pairing: 'smart-life' as const, brand: 'Smart Life' } : { closed: true }),
  },
  'ir-nec': {
    id: 'ir-nec',
    label: 'Télécommande infrarouge',
    transport: 'ir',
    apps: [],
    capabilities: { power: true, color: true, brightness: true },
    note: 'Rubans à télécommande infrarouge 24 ou 44 touches (protocole NEC).',
  },
};

/** Lien Play Store vers la recherche de l'appli d'origine. */
export function playStoreUrl(app: OfficialApp): string {
  return `https://play.google.com/store/search?q=${encodeURIComponent(app.playQuery)}&c=apps`;
}

/** Lien App Store (iPhone) vers la recherche de l'appli d'origine. */
export function appStoreUrl(app: OfficialApp): string {
  return `itms-apps://search.itunes.apple.com/WebObjects/MZSearch.woa/wa/search?media=software&term=${encodeURIComponent(app.playQuery)}`;
}

/** Lien vers l'appli d'origine dans le magasin du téléphone. */
export function storeSearchUrl(app: OfficialApp, os: string): string {
  return os === 'ios' ? appStoreUrl(app) : playStoreUrl(app);
}
