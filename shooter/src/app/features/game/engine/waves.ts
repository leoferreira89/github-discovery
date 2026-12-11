import { CONFIG } from './config';

export type EnemyKind = 'grunt' | 'gunner';

/** Deterministic wave composition given a random source (injectable for tests). */
export function composeWave(wave: number, random: () => number = Math.random): EnemyKind[] {
  const { baseCount, perWave, gunnerFromWave, gunnerRatio } = CONFIG.waves;
  const count = baseCount + perWave * wave;
  const kinds: EnemyKind[] = [];
  for (let i = 0; i < count; i++) {
    kinds.push(wave >= gunnerFromWave && random() < gunnerRatio ? 'gunner' : 'grunt');
  }
  return kinds;
}

/**
 * Picks one of the map's spawn points at least `minDistance` from the player (random among the valid ones),
 * falling back to the farthest point. Adds a small jitter so groups don't stack.
 */
export function pickSpawnPoint(
  player: { x: number; z: number },
  candidates: readonly { x: number; z: number }[],
  random: () => number = Math.random,
  minDistance: number = CONFIG.waves.minSpawnDistance,
): { x: number; z: number } {
  if (!candidates.length) throw new Error('No spawn points');
  const dist = (p: { x: number; z: number }) => Math.hypot(p.x - player.x, p.z - player.z);
  const valid = candidates.filter((p) => dist(p) >= minDistance);
  const pick = valid.length
    ? valid[Math.floor(random() * valid.length)]
    : candidates.reduce((best, p) => (dist(p) > dist(best) ? p : best));
  return { x: pick.x + (random() * 2 - 1) * 1.2, z: pick.z + (random() * 2 - 1) * 1.2 };
}
