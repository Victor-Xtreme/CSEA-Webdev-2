import type { PlayerId } from "@quizroom/schema";

/** Fisher-Yates with injected randomness; never reads Math.random itself. */
export function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const sample = Math.min(0.999999999999, Math.max(0, random()));
    const j = Math.floor(sample * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export function optionOrder<T extends { id: string; pinned?: boolean }>(
  options: readonly T[],
  random: () => number,
): string[] {
  const movable = shuffle(
    options.filter((option) => !option.pinned),
    random,
  ).map((option) => option.id);
  const result: string[] = [];
  let cursor = 0;
  for (const option of options)
    result.push(option.pinned ? option.id : movable[cursor++]!);
  return result;
}

/** Stable per-player seed material; callers pass the resulting RNG into optionOrder. */
export function playerSeed(
  questionId: string,
  playerId: PlayerId,
  sessionSeed: string,
): string {
  return `${sessionSeed}:${questionId}:${playerId}`;
}

/** Seeded Mulberry32 generator. The same seed always returns the same stream. */
export function createSeededRandom(seed: string): () => number {
  let state = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    state ^= seed.charCodeAt(i);
    state = Math.imul(state, 0x01000193);
  }
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}
