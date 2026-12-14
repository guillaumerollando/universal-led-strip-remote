/**
 * Protocole des contrôleurs Bluetooth ELK-BLEDOM (duoCo Strip, Lotus Lamp, Keepsmile…).
 *
 * Trames de 9 octets `7e .. .. .. .. .. .. .. ef` écrites sans réponse sur la caractéristique FFF3
 * du service FFF0. Ces contrôleurs ne renvoient pas leur état (essai du 2026-10-08 sur MELK-OA21 :
 * aucune notification sur FFF4 ; la lecture de FFF3 donne l'identifiant de firmware « P30V32_SHY_R1510 »).
 *
 * Variantes : voir `ElkModel` plus bas.
 *
 * MELK-OA21 chez Guillaume : marche/arrêt vérifiés le 2026-10-07, et « Bluetooth impeccable » au premier essai de l'appli
 * le 2026-10-08 (couleurs, luminosité). Variante `bledob` et effets : à confirmer.
 */

/**
 * Variante de protocole, choisie d'après le nom annoncé (`elkModel` dans identify.ts) puis, après connexion, d'après
 * les services trouvés (`resolveElk`). Toutes les trames viennent de `models.json` d'elkbledom (copie du 2026-12-14),
 * sauf mention contraire.
 * - `elk`       : ELK-BLEDOM et cousins (2ᵉ octet à 00) ; tant qu'on ne sait pas quelle puce c'est, on envoie aussi
 *                 les trames de la « nouvelle puce » (voir plus bas) ;
 * - `elk13`     : ELK-BLEDOM « nouvelle puce » (entrée « handle 13 »), reconnue au service 5833ff01 ;
 * - `bledob`    : ELK-BLEDOB / ELK-BLEDOM0E ;
 * - `bleddm`    : ELK-BLEDDM (perd une trame envoyée moins de 300 ms après la précédente, #157) ;
 * - `bulb`      : ELK-BULB, ELK-LAMPL (« allumer » = 7e 00 04 01) ; `bulb2` : ELK-BULB2 (« éteindre » = 7e 00 04 01, #102) ;
 * - `btcw`      : ELK-BTCW, blancs seulement ;
 * - `ks03`      : Keepsmile KS03- / KS04- anciens (source : themooer1/cheshire, ks03_old) ;
 * - `melk`      : MELK-OA21 (celui de Guillaume) et MELK inconnus ; `melk-ox` : MELK-OF10 / OC10 / OA10 (autres effets) ;
 *   `melk-og10` : autre « allumer » (#114) ; `melk-of21` : ouverture avec l'heure, sans rallumage (#172) ;
 * - `ledble`    : LEDBLE / BLE-LED sur FFE0/FFE1, deux dialectes `7e 00` et `7e ff` (elkbledom, 8none1/ledble-ledlamp) ;
 * - `jacky`     : LED- / JACKYLED (puce Telink, couleurs dans l'ordre R B G) ;
 * - `xrocker`   : XROCKER / LEDDMX, trames `7b … bf` (elkbledom ; PUMPKIN97-svg/leddmx-ble-homeassistant).
 */
export type ElkModel =
  | 'elk'
  | 'elk13'
  | 'bledob'
  | 'bleddm'
  | 'bulb'
  | 'bulb2'
  | 'btcw'
  | 'ks03'
  | 'melk'
  | 'melk-ox'
  | 'melk-og10'
  | 'melk-of21'
  | 'ledble'
  | 'jacky'
  | 'xrocker';

export const ELK_SERVICE = '0000fff0-0000-1000-8000-00805f9b34fb';
export const ELK_WRITE_CHAR = '0000fff3-0000-1000-8000-00805f9b34fb';
export const FFE0_SERVICE = '0000ffe0-0000-1000-8000-00805f9b34fb';
export const FFE1_CHAR = '0000ffe1-0000-1000-8000-00805f9b34fb';
/** Service de mise à jour présent sur la « nouvelle puce » ELK-BLEDOM (elkbledom #111). */
export const ELK_NEW_CHIP_SERVICE = '5833ff01-9b8b-5191-6142-22a4536ef123';

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

const byte = (n: number): number => Math.max(0, Math.min(255, Math.round(n)));
const pct = (n: number): number => Math.max(0, Math.min(100, Math.round(n)));

type EffectTable = 'classic' | 'stripx' | 'ox' | 'none';

export interface ElkSpec {
  service: string;
  write: string;
  /** Pause minimale entre deux trames (ms) : ces contrôleurs perdent une trame qui suit la précédente de trop près. */
  gapMs: number;
  /** Pause après chaque trame d'ouverture (elkbledom attend 1 s pour les MELK). */
  initGapMs?: number;
  init?: () => number[][];
  power: (on: boolean) => number[][];
  color?: (c: Rgb) => number[][];
  brightness: (p: number) => number[][];
  effect?: (code: number) => number[][];
  speed?: (p: number) => number[][];
  effects: EffectTable;
}

const f = (...bytes: number[]): number[] => bytes;
const rgbOf = ({ r, g, b }: Rgb): [number, number, number] => [byte(r), byte(g), byte(b)];

// Jeux de trames réutilisés.
const classicPower = (on: boolean): number[] => (on ? f(0x7e, 0x00, 0x04, 0xf0, 0x00, 0x01, 0xff, 0x00, 0xef) : f(0x7e, 0x00, 0x04, 0x00, 0x00, 0x00, 0xff, 0x00, 0xef));
const classicColor = (c: Rgb): number[] => f(0x7e, 0x00, 0x05, 0x03, ...rgbOf(c), 0x00, 0xef);
const classicBrightness = (p: number): number[] => f(0x7e, 0x00, 0x01, pct(p), 0x00, 0x00, 0x00, 0x00, 0xef);
const classicEffect = (code: number): number[] => f(0x7e, 0x00, 0x03, byte(code), 0x03, 0x00, 0x00, 0x00, 0xef);
const classicSpeed = (p: number): number[] => f(0x7e, 0x00, 0x02, pct(p), 0x00, 0x00, 0x00, 0x00, 0xef);
const powerOn44 = (on: boolean): number[] => (on ? f(0x7e, 0x04, 0x04, 0xf0, 0x00, 0x01, 0xff, 0x00, 0xef) : f(0x7e, 0x04, 0x04, 0x00, 0x00, 0x00, 0xff, 0x00, 0xef));
const power0704 = (on: boolean, offLast = 0x01): number[] => (on ? f(0x7e, 0x07, 0x04, 0xff, 0x00, 0x01, 0x02, 0x01, 0xef) : f(0x7e, 0x07, 0x04, 0x00, 0x00, 0x00, 0x02, offLast, 0xef));
const color07 = (c: Rgb, last = 0x0a): number[] => f(0x7e, 0x07, 0x05, 0x03, ...rgbOf(c), last, 0xef);
const brightness04 = (p: number): number[] => f(0x7e, 0x04, 0x01, pct(p), 0x01, 0xff, 0x02, 0x01, 0xef);
const effect07 = (code: number, kind = 0x03): number[] => f(0x7e, 0x07, 0x03, byte(code), kind, 0xff, 0xff, 0x00, 0xef);
const speed07 = (p: number): number[] => f(0x7e, 0x07, 0x02, pct(p), 0x00, 0x00, 0x00, 0x00, 0xef);
const melkEffect = (code: number): number[] => f(0x7e, 0x05, 0x03, byte(code), 0x06, 0xff, 0xff, 0x00, 0xef);
const melkSpeed = (p: number): number[] => f(0x7e, 0x04, 0x02, pct(p), 0xff, 0xff, 0xff, 0x00, 0xef);
/** Ouverture MELK : la seconde trame **éteint** le ruban (elkbledom renvoie « allumer » juste après ; vu par Guillaume le 2026-11-27). */
const melkHandshake = (on: number[]): number[][] => [f(0x7e, 0x07, 0x83), f(0x7e, 0x04, 0x04), on];

const MELK: ElkSpec = {
  service: ELK_SERVICE,
  write: ELK_WRITE_CHAR,
  gapMs: 150,
  // elkbledom attend 1 s après chaque trame d’ouverture ; l’OA21 de Guillaume marchait sans pause : 300 ms suffisent.
  initGapMs: 300,
  init: () => melkHandshake(powerOn44(true)),
  power: (on) => [powerOn44(on)],
  color: (c) => [classicColor(c)],
  brightness: (p) => [brightness04(p)],
  effect: (code) => [melkEffect(code)],
  speed: (p) => [melkSpeed(p)],
  effects: 'stripx',
};

const LEDBLE_FF = {
  power: (on: boolean): number[] => f(0x7e, 0xff, 0x04, on ? 0x01 : 0x00, 0xff, 0xff, 0xff, 0xff, 0xef),
  color: (c: Rgb): number[] => f(0x7e, 0xff, 0x05, 0x03, ...rgbOf(c), 0xff, 0xef),
  brightness: (p: number): number[] => f(0x7e, 0xff, 0x01, pct(p), 0x00, 0xff, 0xff, 0xff, 0xef),
  effect: (code: number): number[] => f(0x7e, 0xff, 0x03, byte(code), 0x03, 0xff, 0xff, 0xff, 0xef),
  speed: (p: number): number[] => f(0x7e, 0xff, 0x02, pct(p), 0x00, 0xff, 0xff, 0xff, 0xef),
};

export const ELK_SPECS: Record<ElkModel, ElkSpec> = {
  // ELK-BLEDOM dont on ne connaît pas encore la puce : les deux jeux, espacés (#111, #157).
  elk: {
    service: ELK_SERVICE,
    write: ELK_WRITE_CHAR,
    gapMs: 150,
    power: (on) => [classicPower(on), powerOn44(on)],
    color: (c) => [classicColor(c), color07(c)],
    brightness: (p) => [classicBrightness(p), brightness04(p)],
    effect: (code) => [classicEffect(code)],
    speed: (p) => [classicSpeed(p)],
    effects: 'classic',
  },
  elk13: {
    service: ELK_SERVICE,
    write: ELK_WRITE_CHAR,
    gapMs: 150,
    power: (on) => [powerOn44(on)],
    color: (c) => [color07(c)],
    brightness: (p) => [brightness04(p)],
    effect: (code) => [effect07(code)],
    speed: (p) => [speed07(p)],
    effects: 'classic',
  },
  bledob: {
    service: ELK_SERVICE,
    write: ELK_WRITE_CHAR,
    gapMs: 150,
    power: (on) => [power0704(on)],
    color: (c) => [color07(c)],
    brightness: (p) => [brightness04(p)],
    effect: (code) => [effect07(code)],
    speed: (p) => [speed07(p)],
    effects: 'classic',
  },
  bleddm: {
    service: ELK_SERVICE,
    write: ELK_WRITE_CHAR,
    gapMs: 300,
    power: (on) => [powerOn44(on)],
    color: (c) => [classicColor(c)],
    brightness: (p) => [f(0x7e, 0x04, 0x01, pct(p), 0xff, 0x00, 0xff, 0x00, 0xef)],
    effect: (code) => [f(0x7e, 0x05, 0x03, byte(code), 0x03, 0xff, 0xff, 0x00, 0xef)],
    speed: (p) => [melkSpeed(p)],
    effects: 'classic',
  },
  bulb: {
    service: ELK_SERVICE,
    write: ELK_WRITE_CHAR,
    gapMs: 150,
    power: (on) => [on ? f(0x7e, 0x00, 0x04, 0x01, 0x00, 0x00, 0x00, 0x00, 0xef) : classicPower(false)],
    color: (c) => [classicColor(c)],
    brightness: (p) => [f(0x7e, 0x04, 0x01, pct(p), 0xff, 0x00, 0xff, 0x00, 0xef)],
    effect: (code) => [classicEffect(code)],
    speed: (p) => [classicSpeed(p)],
    effects: 'classic',
  },
  bulb2: {
    service: ELK_SERVICE,
    write: ELK_WRITE_CHAR,
    gapMs: 150,
    power: (on) => [on ? classicPower(true) : f(0x7e, 0x00, 0x04, 0x01, 0x00, 0x00, 0x00, 0x00, 0xef)],
    color: (c) => [classicColor(c)],
    brightness: (p) => [f(0x7e, 0x04, 0x01, pct(p), 0xff, 0x00, 0xff, 0x00, 0xef)],
    effect: (code) => [classicEffect(code)],
    speed: (p) => [classicSpeed(p)],
    effects: 'classic',
  },
  btcw: {
    service: ELK_SERVICE,
    write: ELK_WRITE_CHAR,
    gapMs: 150,
    power: (on) => [classicPower(on)],
    brightness: (p) => [classicBrightness(p)],
    effects: 'none',
  },
  ks03: {
    service: ELK_SERVICE,
    write: ELK_WRITE_CHAR,
    gapMs: 150,
    power: (on) => [on ? f(0x7e, 0x04, 0x04, 0xf0, 0x01, 0x01, 0xff, 0x00, 0xef) : f(0x7e, 0x04, 0x04, 0x10, 0x01, 0x00, 0xff, 0x00, 0xef)],
    color: (c) => [f(0x7e, 0x07, 0x05, 0x03, ...rgbOf(c), 0x00, 0xef)],
    brightness: (p) => [f(0x7e, 0x04, 0x01, pct(p), 0xff, 0xff, 0xff, 0x00, 0xef)],
    effects: 'none',
  },
  melk: MELK,
  'melk-ox': { ...MELK, effects: 'ox' },
  'melk-og10': {
    ...MELK,
    init: () => melkHandshake(power0704(true)),
    power: (on) => [power0704(on, 0x00)],
    effects: 'ox',
  },
  'melk-of21': {
    ...MELK,
    init: () => {
      const now = new Date();
      const dow = now.getDay() === 0 ? 7 : now.getDay();
      return [f(0x7e, 0x06, 0x83, now.getHours(), now.getMinutes(), now.getSeconds(), dow, 0x00, 0xef), f(0x7e, 0x07, 0x37, 0xff, 0xff, 0xff, 0x00, 0xff, 0xef)];
    },
    power: (on) => [power0704(on)],
    color: (c) => [color07(c, 0x10)],
    effect: (code) => [effect07(code, 0x06)],
    speed: undefined,
    effects: 'ox',
  },
  // Sans moyen de savoir lequel des deux dialectes parle le contrôleur : les deux, espacés.
  ledble: {
    service: FFE0_SERVICE,
    write: FFE1_CHAR,
    gapMs: 150,
    power: (on) => [on ? f(0x7e, 0x00, 0x04, 0x01, 0x00, 0x00, 0x00, 0x00, 0xef) : classicPower(false), LEDBLE_FF.power(on)],
    color: (c) => [classicColor(c), LEDBLE_FF.color(c)],
    brightness: (p) => [classicBrightness(p), LEDBLE_FF.brightness(p)],
    effect: (code) => [classicEffect(code), LEDBLE_FF.effect(code)],
    speed: (p) => [classicSpeed(p), LEDBLE_FF.speed(p)],
    effects: 'classic',
  },
  jacky: {
    service: FFE0_SERVICE,
    write: FFE1_CHAR,
    gapMs: 150,
    power: (on) => [on ? f(0x7e, 0x04, 0x04, 0x01, 0xff, 0xff, 0xff, 0x00, 0xef) : f(0x7e, 0x04, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00, 0xef)],
    color: ({ r, g, b }) => [f(0x7e, 0x07, 0x05, 0x03, byte(r), byte(b), byte(g), 0x00, 0xef)],
    brightness: (p) => [f(0x7e, 0x04, 0x01, pct(p), 0xff, 0xff, 0xff, 0x00, 0xef)],
    effect: (code) => [f(0x7e, 0x05, 0x03, byte(code), 0x03, 0xff, 0xff, 0x00, 0xef)],
    speed: (p) => [classicSpeed(p)],
    effects: 'classic',
  },
  // XROCKER (elkbledom) et LEDDMX (leddmx-ble-homeassistant) : même marche/arrêt, deux formes de couleur.
  xrocker: {
    service: FFE0_SERVICE,
    write: FFE1_CHAR,
    gapMs: 150,
    power: (on) => [f(0x7b, 0xff, 0x04, on ? 0x01 : 0x00, 0xff, 0xff, 0xff, 0xff, 0xbf)],
    color: (c) => [f(0x7b, 0xff, 0x05, 0x03, ...rgbOf(c), 0xff, 0xbf), f(0x7b, 0xff, 0x07, ...rgbOf(c), 0x00, 0xff, 0xbf)],
    brightness: (p) => [f(0x7b, 0x04, 0x01, pct(p), 0xff, 0xff, 0xff, 0xff, 0xbf)],
    effects: 'none',
  },
};

/** La variante à utiliser une fois les services connus (la « nouvelle puce » se trahit par son service de mise à jour). */
export function resolveElk(model: ElkModel, services: ReadonlySet<string>): ElkModel {
  return model === 'elk' && services.has(ELK_NEW_CHIP_SERVICE) ? 'elk13' : model;
}

export const elkInit = (model: ElkModel): number[][] => ELK_SPECS[model].init?.() ?? [];
export const elkPowerFrames = (model: ElkModel, on: boolean): number[][] => ELK_SPECS[model].power(on);
export const elkColorFrames = (model: ElkModel, rgb: Rgb): number[][] => ELK_SPECS[model].color?.(rgb) ?? [];
export const elkBrightnessFrames = (model: ElkModel, percent: number): number[][] => ELK_SPECS[model].brightness(percent);
export const elkEffectFrames = (model: ElkModel, code: number): number[][] => ELK_SPECS[model].effect?.(code) ?? [];
export const elkSpeedFrames = (model: ElkModel, percent: number): number[][] => ELK_SPECS[model].speed?.(percent) ?? [];
export const elkHasColor = (model: ElkModel): boolean => !!ELK_SPECS[model].color;
export const elkIsMelk = (model: ElkModel): boolean => model.startsWith('melk');

/** Première trame de chaque jeu (compatibilité : tests et appels qui n'envoient qu'une trame). */
export const elkPower = (model: ElkModel, on: boolean): number[] => elkPowerFrames(model, on)[0];
export const elkColor = (model: ElkModel, rgb: Rgb): number[] => elkColorFrames(model, rgb)[0] ?? [];
export const elkBrightness = (model: ElkModel, percent: number): number[] => elkBrightnessFrames(model, percent)[0];
export const elkEffect = (model: ElkModel, code: number): number[] => elkEffectFrames(model, code)[0] ?? [];
export const elkSpeed = (model: ElkModel, percent: number): number[] => elkSpeedFrames(model, percent)[0] ?? [];

// ── Effets ───────────────────────────────────────────────────────────────

export interface ElkEffect {
  id: string;
  label: string;
  code: number;
  /** Couleurs de l'aperçu animé dans l'appli. */
  preview: Rgb[];
}

const R = { r: 255, g: 0, b: 0 };
const G = { r: 0, g: 255, b: 0 };
const B = { r: 0, g: 0, b: 255 };
const Y = { r: 255, g: 220, b: 0 };
const C = { r: 0, g: 230, b: 255 };
const M = { r: 255, g: 0, b: 200 };
const W = { r: 255, g: 255, b: 255 };
const O = { r: 255, g: 100, b: 0 };
const RAINBOW = [R, O, Y, G, C, B, M];

/** Effets intégrés des ELK-BLEDOM classiques (codes 0x87 à 0x9c). */
const CLASSIC_EFFECTS: ElkEffect[] = [
  { id: 'jump7', label: 'Saut 7 couleurs', code: 0x88, preview: RAINBOW },
  { id: 'jump3', label: 'Saut RVB', code: 0x87, preview: [R, G, B] },
  { id: 'fade7', label: 'Fondu 7 couleurs', code: 0x8a, preview: RAINBOW },
  { id: 'fade3', label: 'Fondu RVB', code: 0x89, preview: [R, G, B] },
  { id: 'fade-red', label: 'Respiration rouge', code: 0x8b, preview: [R, { r: 40, g: 0, b: 0 }] },
  { id: 'fade-blue', label: 'Respiration bleue', code: 0x8d, preview: [B, { r: 0, g: 0, b: 40 }] },
  { id: 'fade-white', label: 'Respiration blanche', code: 0x91, preview: [W, { r: 40, g: 40, b: 40 }] },
  { id: 'fade-rg', label: 'Fondu rouge-vert', code: 0x92, preview: [R, G] },
  { id: 'fade-rb', label: 'Fondu rouge-bleu', code: 0x93, preview: [R, B] },
  { id: 'blink7', label: 'Clignote 7 couleurs', code: 0x95, preview: RAINBOW },
  { id: 'blink-white', label: 'Clignote blanc', code: 0x9c, preview: [W, { r: 0, g: 0, b: 0 }] },
];

/**
 * Effets des MELK (catalogue « STRIPX » de elkbledom, identifiants 1 à 220 regroupés par famille) :
 * on en garde un représentant par famille. À confirmer à l'œil sur le MELK-OA21.
 */
const MELK_EFFECTS: ElkEffect[] = [
  { id: 'rainbow', label: 'Arc-en-ciel', code: 1, preview: RAINBOW },
  { id: 'chase', label: 'Poursuite', code: 3, preview: [R, { r: 0, g: 0, b: 0 }, B] },
  { id: 'chase-pulse', label: 'Poursuite pulsée', code: 11, preview: [M, { r: 0, g: 0, b: 0 }, C] },
  { id: 'chase-flow', label: 'Flot', code: 23, preview: [B, C, G] },
  { id: 'pulse', label: 'Flash', code: 53, preview: [W, { r: 0, g: 0, b: 0 }] },
  { id: 'curtain', label: 'Rideau', code: 55, preview: [Y, O, R] },
  { id: 'fire', label: 'Feu', code: 61, preview: [R, O, Y] },
  { id: 'fade', label: 'Fondu', code: 74, preview: RAINBOW },
];

/**
 * Effets des MELK-OF10 / OC10 / OA10 / OG10 / OF21 (table « EFFECTS_MELK_Ox » de elkbledom) : ceux dont le nom dit
 * clairement ce qu'ils font, avec des libellés déjà traduits.
 */
const MELK_OX_EFFECTS: ElkEffect[] = [
  { id: 'rainbow', label: 'Arc-en-ciel', code: 16, preview: RAINBOW },
  { id: 'chase-flow', label: 'Flot', code: 32, preview: [B, C, G] },
  { id: 'pulse', label: 'Flash', code: 64, preview: [W, { r: 0, g: 0, b: 0 }] },
  { id: 'jump3', label: 'Saut RVB', code: 128, preview: [R, G, B] },
  { id: 'fade3', label: 'Fondu RVB', code: 144, preview: [R, G, B] },
];

export function elkEffects(model: ElkModel): ElkEffect[] {
  switch (ELK_SPECS[model].effects) {
    case 'stripx':
      return MELK_EFFECTS;
    case 'ox':
      return MELK_OX_EFFECTS;
    case 'none':
      return [];
    default:
      return CLASSIC_EFFECTS;
  }
}

/** Code ELK classique d'un effet commun (mêmes identifiants que les préréglages Magic Home / Triones). */
export const classicEffectCode = (id: string): number | undefined => CLASSIC_EFFECTS.find((e) => e.id === id)?.code;


