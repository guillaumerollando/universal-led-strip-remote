import AsyncStorage from '@react-native-async-storage/async-storage';

/** Lit une valeur enregistrée sur le téléphone (`null` si absente ou illisible). */
export async function getStored(key: string): Promise<string | null> {
  return AsyncStorage.getItem(key).catch(() => null);
}
