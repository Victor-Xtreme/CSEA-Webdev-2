export function serverTime(): number {
  return Date.now();
}

export function makePong(serverTimeMs = serverTime()) {
  return { type: "pong" as const, data: { serverTime: serverTimeMs } };
}
