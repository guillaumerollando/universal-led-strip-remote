import { expect, it, vi } from 'vitest';

const disk: Record<string, string> = {};
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { multiSet: async (l: [string, string][]) => l.forEach(([k, v]) => (disk[k] = v)) } }));
// La deuxième lecture traîne : elle finirait après l'ajout d'une pièce.
let reads = 0;
vi.mock('../storage', () => ({
  getStored: async (k: string) => {
    const seen = disk[k] ?? null;
    await new Promise((r) => setTimeout(r, reads++ < 2 ? 0 : 30));
    return seen;
  },
}));

it('deux chargements croisés n’effacent pas une pièce ajoutée entre les deux', async () => {
  const { addRoom, getRooms, loadDevices } = await import('../store');
  const [first, second] = [loadDevices(), loadDevices()];
  await first;
  await addRoom('Chambre');
  await second;
  expect(getRooms().map((r) => r.name)).toEqual(['Chambre']);
});
