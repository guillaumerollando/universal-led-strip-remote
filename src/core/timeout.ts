/** Rejette si `p` n'a pas abouti au bout de `ms` : certaines opérations Bluetooth ne rendent jamais la main. */
export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    p.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}
