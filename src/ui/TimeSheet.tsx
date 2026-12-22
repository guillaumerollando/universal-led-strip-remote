import * as Haptics from 'expo-haptics';
import { useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import type { SunTime } from '../core/sun';
import { t } from '../i18n';
import { canLocate, getPlace, locate } from '../services/place';
import { Button, Muted } from './kit';
import { Chip } from './light';
import { Sheet } from './Sheet';
import { colors, radius, space } from './theme';
import { minuteText, offsetText, sunToday } from './timeText';

const OFFSETS = [-60, -30, 0, 30, 60];
type Mode = 'clock' | SunTime['kind'];

/** Choix d'une heure, de cinq en cinq minutes, ou du lever / coucher du soleil avec un décalage. */
export function TimeSheet({ title, initial, sun, onClose, onDone }: { title: string; initial: number; sun?: SunTime; onClose: () => void; onDone: (minutes: number, sun?: SunTime) => void }) {
  const [hour, setHour] = useState(Math.floor(initial / 60));
  const [step, setStep] = useState(Math.floor((initial % 60) / 5));
  const [mode, setMode] = useState<Mode>(sun?.kind ?? 'clock');
  const [offset, setOffset] = useState(sun?.offset ?? 0);
  const [place, setPlace] = useState(getPlace());
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string>();

  const picked: SunTime | undefined = mode === 'clock' ? undefined : { kind: mode, offset };
  const today = picked && place ? sunToday(picked) : undefined;
  const minutes = mode === 'clock' ? hour * 60 + step * 5 : today;
  const ask = async (): Promise<void> => {
    setAsking(true);
    setProblem(undefined);
    const res = await locate();
    setAsking(false);
    if (res === 'ok') setPlace(getPlace());
    else setProblem(res === 'denied' ? t('Sans ta position, garde une heure fixe.') : t('Position introuvable : active la localisation, puis réessaie.'));
  };

  return (
    <Sheet visible title={minutes === undefined ? title : `${title} ${minuteText(minutes)}`} items={[]} onClose={onClose}>
      {canLocate && (
        <View style={{ flexDirection: 'row', backgroundColor: colors.surfaceHigh, borderRadius: radius.md, padding: 3, gap: 3, marginBottom: space.lg }}>
          {([['clock', t('Heure')], ['set', t('Coucher')], ['rise', t('Lever')]] as const).map(([m, label]) => (
            <Pressable
              key={m}
              accessibilityRole="button"
              accessibilityState={{ selected: mode === m }}
              onPress={() => setMode(m)}
              style={{ flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm, backgroundColor: mode === m ? colors.accent : 'transparent' }}
            >
              <Text numberOfLines={1} adjustsFontSizeToFit style={{ color: mode === m ? colors.accentText : colors.textDim, fontWeight: '600' }}>
                {m === 'clock' ? label : `${m === 'set' ? '🌇' : '🌅'} ${label}`}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
      {mode === 'clock' ? (
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: space.xl, marginBottom: space.lg }}>
          <Wheel count={24} label={(i) => String(i).padStart(2, '0')} value={hour} onChange={setHour} />
          <Wheel count={12} label={(i) => String(i * 5).padStart(2, '0')} value={step} onChange={setStep} />
        </View>
      ) : !place ? (
        <View style={{ gap: space.md, marginBottom: space.lg }}>
          <Muted>{t('Pour suivre le soleil, l’appli lit ta position approximative une seule fois. Elle reste sur ton téléphone.')}</Muted>
          {problem && <Text style={{ color: colors.accent }}>{problem}</Text>}
          <Button label={t('Autoriser')} onPress={() => void ask()} disabled={asking} />
        </View>
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginBottom: space.lg }}>
          {OFFSETS.map((o) => (
            <Chip key={o} label={offsetText(o)} selected={offset === o} onPress={() => setOffset(o)} />
          ))}
        </View>
      )}
      {(mode === 'clock' || place) && <Button label={t('Terminé')} onPress={() => onDone(minutes ?? initial, picked)} />}
    </Sheet>
  );
}
const ITEM = 48;
/** Roulette : on fait glisser, ou on touche un nombre. */
function Wheel({ count, label, value, onChange }: { count: number; label: (i: number) => string; value: number; onChange: (i: number) => void }) {
  const ref = useRef<ScrollView>(null);
  const start = useRef(value * ITEM);
  return (
    <View style={{ height: ITEM * 3, width: 96 }}>
      <View pointerEvents="none" style={{ position: 'absolute', top: ITEM, left: 0, right: 0, height: ITEM, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.accent, backgroundColor: 'rgba(255,181,71,0.12)' }} />
      <ScrollView
        ref={ref}
        showsVerticalScrollIndicator={false}
        snapToInterval={ITEM}
        decelerationRate="fast"
        scrollEventThrottle={16}
        contentOffset={{ x: 0, y: start.current }}
        contentContainerStyle={{ paddingVertical: ITEM }}
        onScroll={(e) => {
          const i = Math.max(0, Math.min(count - 1, Math.round(e.nativeEvent.contentOffset.y / ITEM)));
          if (i !== value) {
            onChange(i);
            void Haptics.selectionAsync();
          }
        }}
      >
        {Array.from({ length: count }, (_, i) => (
          <Pressable key={i} accessibilityRole="button" accessibilityState={{ selected: i === value }} onPress={() => ref.current?.scrollTo({ y: i * ITEM, animated: true })} style={{ height: ITEM, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: i === value ? colors.accent : colors.textDim, fontSize: 24, fontWeight: '700' }}>{label(i)}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}
