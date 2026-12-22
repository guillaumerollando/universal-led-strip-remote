/**
 * Lever et coucher du soleil, calculés sur le téléphone à partir d'une position approximative (formule de l'équation du
 * lever du soleil, précise à une minute ou deux : bien assez pour allumer une lumière).
 */
export interface Place {
  lat: number;
  lon: number;
}
export interface SunTime {
  kind: 'rise' | 'set';
  /** Décalage en minutes : -30 = une demi-heure avant. */
  offset: number;
}

export const isPlace = (p: unknown): p is Place => {
  const x = p as Place | null;
  return !!x && Number.isFinite(x.lat) && Number.isFinite(x.lon) && Math.abs(x.lat) <= 90 && Math.abs(x.lon) <= 180;
};
export const isSun = (s: unknown): s is SunTime => {
  const x = s as SunTime | null;
  return !!x && (x.kind === 'rise' || x.kind === 'set') && Number.isInteger(x.offset) && Math.abs(x.offset) <= 180;
};

const RAD = Math.PI / 180;
const sin = (deg: number): number => Math.sin(deg * RAD);
const cos = (deg: number): number => Math.cos(deg * RAD);
const DAY = 86_400_000;
const UNIX_JD = 2440587.5;
const J2000 = 2451545;

/** L'instant du lever ou du coucher, le jour civil de `day` ; absent pendant la nuit ou le jour polaires. */
export function sunAt(day: Date, place: Place, kind: SunTime['kind']): number | undefined {
  const n = Math.round(Date.UTC(day.getFullYear(), day.getMonth(), day.getDate(), 12) / DAY + UNIX_JD - J2000);
  const j = n - place.lon / 360;
  const m = (357.5291 + 0.98560028 * j) % 360;
  const c = 1.9148 * sin(m) + 0.02 * sin(2 * m) + 0.0003 * sin(3 * m);
  const l = (m + c + 180 + 102.9372) % 360;
  const noon = J2000 + j + 0.0053 * sin(m) - 0.0069 * sin(2 * l);
  const decl = Math.asin(sin(l) * sin(23.4397)) / RAD;
  const cosW = (sin(-0.833) - sin(place.lat) * sin(decl)) / (cos(place.lat) * cos(decl));
  if (Math.abs(cosW) > 1) return undefined;
  const w = Math.acos(cosW) / RAD;
  return Math.round((noon + (kind === 'rise' ? -w : w) / 360 - UNIX_JD) * DAY);
}

/** L'instant visé ce jour-là, décalage compris. */
export const sunTimeAt = (day: Date, place: Place, sun: SunTime): number | undefined => {
  const at = sunAt(day, place, sun.kind);
  return at === undefined ? undefined : at + sun.offset * 60_000;
};

/** La même chose en minutes depuis minuit (heure du téléphone), pour l'afficher. */
export function sunMinutes(day: Date, place: Place, sun: SunTime): number | undefined {
  const at = sunTimeAt(day, place, sun);
  if (at === undefined) return undefined;
  const d = new Date(at);
  return d.getHours() * 60 + d.getMinutes();
}
