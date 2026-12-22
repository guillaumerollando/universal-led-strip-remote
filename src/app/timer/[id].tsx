import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';

import { ALL_DAYS } from '../../core/schedule';
import type { LightTimer } from '../../core/timers';
import { canPower } from '../../services/control';
import { usePresetsOf, useRoomScenes } from '../../services/scenes';
import { useRooms, useSavedDevices } from '../../services/store';
import { removeTimer, saveTimer, useTimers, WARM } from '../../services/timers';
import { t } from '../../i18n';
import { Button, Muted, Screen, SectionTitle, styles } from '../../ui/kit';
import { Chip } from '../../ui/light';
import { colors, radius, space } from '../../ui/theme';
import { TimeSheet } from '../../ui/TimeSheet';
import { dayName, minuteText, shortDay, sunText, sunToday } from '../../ui/timeText';

/** Un horaire : quelles lumières, quand, quels jours, quelle ambiance. */
export default function TimerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const existing = useTimers().timers.find((s) => s.id === id);
  const devices = useSavedDevices().filter(canPower);
  const rooms = useRooms().filter((r) => devices.some((d) => d.roomId === r.id));
  const [draft, setDraft] = useState<LightTimer>(
    () =>
      existing ?? {
        id: `timer-${Date.now()}`,
        kind: rooms.length ? 'room' : 'device',
        target: rooms[0]?.id ?? devices[0]?.key ?? '',
        onAt: 19 * 60,
        offAt: 23 * 60,
        days: ALL_DAYS,
        enabled: true,
      },
  );
  /** Heures gardées quand on coupe une ligne, pour la retrouver en la remettant. */
  const [hours, setHours] = useState({ onAt: draft.onAt ?? 19 * 60, offAt: draft.offAt ?? 23 * 60 });
  /** Soleil gardé de même. */
  const [suns, setSuns] = useState({ onAt: draft.onSun, offAt: draft.offSun });
  const [editing, setEditing] = useState<'onAt' | 'offAt' | null>(null);
  const [saving, setSaving] = useState(false);
  const patch = (p: Partial<LightTimer>): void => setDraft((d) => ({ ...d, ...p }));

  const roomId = draft.kind === 'room' ? draft.target : undefined;
  const presets = usePresetsOf(roomId ?? '');
  const mine = useRoomScenes(roomId);
  const scenes = [{ id: undefined, label: t('Comme la dernière fois') }, { id: WARM, label: t('Blanc chaud') }, ...presets.map((p) => ({ id: p.id, label: t(p.name) })), ...mine.map((s) => ({ id: s.id, label: s.name }))];
  const targets = devices.filter((d) => (draft.kind === 'room' ? d.roomId === draft.target : d.key === draft.target));
  const ready = targets.length > 0 && (draft.onAt !== undefined || draft.offAt !== undefined);

  const pickTarget = (kind: LightTimer['kind'], target: string): void =>
    // Une ambiance retenue appartient à sa pièce : elle ne suit pas ailleurs.
    patch({ kind, target, scene: mine.some((s) => s.id === draft.scene) ? undefined : draft.scene });
  const save = (): void => {
    setSaving(true);
    void saveTimer({ ...draft, enabled: true, problem: undefined });
    router.back();
  };

  const sunKey = (field: 'onAt' | 'offAt'): 'onSun' | 'offSun' => (field === 'onAt' ? 'onSun' : 'offSun');
  const row = (label: string, field: 'onAt' | 'offAt') => {
    const active = draft[field] !== undefined;
    const sun = suns[field];
    return (
      <View style={[styles.row, { minHeight: 52 }]}>
        <Pressable accessibilityRole="button" onPress={() => setEditing(field)} style={[styles.row, { flex: 1, minHeight: 52 }]}>
          <View style={{ flex: 1 }}>
            <Text style={styles.text}>{label}</Text>
            {sun && <Muted>{sunText(sun)}</Muted>}
          </View>
          <Text style={[styles.big, { color: active ? colors.accent : colors.textDim }]}>{minuteText((sun && sunToday(sun)) ?? hours[field])}</Text>
        </Pressable>
        <Switch
          accessibilityLabel={label}
          value={active}
          onValueChange={(v) => patch({ [field]: v ? hours[field] : undefined, [sunKey(field)]: v ? sun : undefined })}
          trackColor={{ false: colors.off, true: 'rgba(255,181,71,0.45)' }}
          thumbColor={active ? colors.accent : colors.textDim}
        />
      </View>
    );
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: existing ? t('Horaire') : t('Nouvel horaire') }} />
      <SectionTitle>{t('Quelles lumières')}</SectionTitle>
      <View style={[styles.row, { flexWrap: 'wrap' }]}>
        {rooms.map((r) => (
          <Chip key={r.id} label={r.name} selected={draft.kind === 'room' && draft.target === r.id} onPress={() => pickTarget('room', r.id)} />
        ))}
        {devices.map((d) => (
          <Chip key={d.key} label={d.name} selected={draft.kind === 'device' && draft.target === d.key} onPress={() => pickTarget('device', d.key)} />
        ))}
      </View>
      {targets.some((d) => d.transport === 'ir') && <Muted>{t('Lumière à télécommande : à l’heure prévue, le haut du téléphone doit être tourné vers elle.')}</Muted>}

      <SectionTitle>{t('Quand')}</SectionTitle>
      <View style={{ backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, paddingHorizontal: space.lg, paddingVertical: space.xs }}>
        {row(t('Allumer à'), 'onAt')}
        {row(t('Éteindre à'), 'offAt')}
      </View>
      <View style={{ flexDirection: 'row', gap: space.xs }}>
        {[0, 1, 2, 3, 4, 5, 6].map((i) => {
          const bit = 1 << i;
          const active = !!(draft.days & bit);
          return (
            <Pressable
              key={i}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={dayName(i, 'long')}
              // Au moins un jour : le dernier ne s'enlève pas.
              onPress={() => draft.days !== bit && patch({ days: draft.days ^ bit })}
              style={{ flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm, borderWidth: 1, borderColor: active ? colors.accent : colors.border, backgroundColor: active ? 'rgba(255,181,71,0.12)' : 'transparent' }}
            >
              <Text style={{ color: active ? colors.accent : colors.textDim, fontSize: 12, fontWeight: '600' }} numberOfLines={1} adjustsFontSizeToFit>
                {shortDay(i)}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {draft.onAt !== undefined && (
        <>
          <SectionTitle>{t('Ambiance')}</SectionTitle>
          <View style={[styles.row, { flexWrap: 'wrap' }]}>
            {scenes.map((s) => (
              <Chip key={s.id ?? 'last'} label={s.label} selected={draft.scene === s.id} onPress={() => patch({ scene: s.id })} />
            ))}
          </View>
        </>
      )}

      <View style={{ gap: space.sm, marginTop: space.xl }}>
        <Button label={t('Enregistrer')} onPress={save} disabled={!ready || saving} />
        {existing && (
          <Button
            label={t('Supprimer')}
            variant="ghost"
            onPress={() => {
              void removeTimer(existing.id);
              router.back();
            }}
          />
        )}
      </View>

      {editing && (
        <TimeSheet
          title={editing === 'onAt' ? t('Allumer à') : t('Éteindre à')}
          initial={hours[editing]}
          sun={suns[editing]}
          onClose={() => setEditing(null)}
          onDone={(m, sun) => {
            setHours((h) => ({ ...h, [editing]: m }));
            setSuns((s) => ({ ...s, [editing]: sun }));
            patch({ [editing]: m, [sunKey(editing)]: sun });
            setEditing(null);
          }}
        />
      )}
    </Screen>
  );
}
