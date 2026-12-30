import { toQR } from 'toqr';

/** Niveau de correction « Q », celui du QR code de Smart Life dans l'intégration Home Assistant. */
const LEVEL_Q = 3;

/** Dessin SVG d'un QR code : un carré d'une unité par module noir, sans marge. */
export function qrPath(text: string): { path: string; side: number } {
  const cells = toQR(text, LEVEL_Q);
  const side = Math.sqrt(cells.length);
  let path = '';
  cells.forEach((on, i) => {
    if (on) path += `M${i % side} ${Math.floor(i / side)}h1v1h-1z`;
  });
  return { path, side };
}
