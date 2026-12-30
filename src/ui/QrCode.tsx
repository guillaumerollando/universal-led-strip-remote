import { useMemo } from 'react';
import Svg, { Path } from 'react-native-svg';

import { qrPath } from '../core/qr';

/** QR code noir, à poser sur un fond blanc avec une marge (sans elle, il se lit mal). */
export function QrCode({ text, size }: { text: string; size: number }) {
  const { path, side } = useMemo(() => qrPath(text), [text]);
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${side} ${side}`}>
      <Path d={path} fill="#000000" />
    </Svg>
  );
}
