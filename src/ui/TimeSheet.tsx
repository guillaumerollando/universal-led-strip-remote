import * as Haptics from 'expo-haptics';
import { useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { t } from '../i18n';
import { Button } from './kit';
import { Sheet } from './Sheet';
import { colors, radius, space } from './theme';
import { minuteText } from './timeText';

/** Choix d'une heure, de cinq en cinq minutes. */
export function TimeSheet({ title, initial, onClose, onDone }: { title: string; initial: number; onClose: () => void; onDone: (minutes: number) => void }) {
  const [hour, setHour] = useState(Math.floor(initial / 60));
  const [step, setStep] = useState(Math.floor((initial % 60) / 5));
  return (
    <Sheet visible title={`${title} ${minuteText(hour * 60 + step * 5)}`} items={[]} onClose={onClose}>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: space.xl, marginBottom: space.lg }}>
        <Wheel count={24} label={(i) => String(i).padStart(2, '0')} value={hour} onChange={setHour} />
        <Wheel count={12} label={(i) => String(i * 5).padStart(2, '0')} value={step} onChange={setStep} />
      </View>
      <Button label={t('Terminé')} onPress={() => onDone(hour * 60 + step * 5)} />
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
