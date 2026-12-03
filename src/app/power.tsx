import { useLocalSearchParams } from 'expo-router';

import { canPower, setGroupPower } from '../services/control';
import { getDevices, getRooms, loadDevices } from '../services/store';
import { LinkScreen, type LinkResult } from '../ui/LinkScreen';
import { linkProblem } from '../ui/linkProblem';
import { t } from '../i18n';

const norm = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

/**
 * Lien profond pour les raccourcis et les assistants :
 * `ledstrip://power?room=Salon&on=1`, `ledstrip://power?device=<nom>&on=0`, `ledstrip://power?all=1&on=0`.
 */
export default function PowerLink() {
  const { room, device, all, on, from } = useLocalSearchParams<{ room?: string; device?: string; all?: string; on?: string; from?: string }>();

  const run = async (progress: (title: string) => void): Promise<LinkResult> => {
    await loadDevices();
    const devices = getDevices();
    const wantOn = on !== '0' && on !== 'false';
    const matchedRoom = room ? getRooms().find((r) => norm(r.name) === norm(room) || r.id === room) : undefined;
    const targets = (
      all
        ? devices
        : matchedRoom
          ? devices.filter((d) => d.roomId === matchedRoom.id)
          : devices.filter((d) => device && (norm(d.name) === norm(device) || d.key === device))
    ).filter(canPower);
    const label = all ? t('Toutes les lumières') : (matchedRoom?.name ?? device ?? '?');
    if (targets.length === 0) return { title: '', problem: t('Rien trouvé pour « {label} »', { label }) };
    progress(label);
    const result = await setGroupPower(targets, wantOn);
    const problem = linkProblem(result);
    return { title: problem ? label : t(wantOn ? '{label} : allumé' : '{label} : éteint', { label }), problem };
  };

  return <LinkScreen request={JSON.stringify([room, device, all, on])} from={from} run={run} />;
}
