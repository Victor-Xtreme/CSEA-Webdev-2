function integerEnv(name: string, fallback: number, min: number, max: number) {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max)
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
  return value;
}

export const config = Object.freeze({
  host: process.env.HOST ?? "0.0.0.0",
  port: integerEnv("PORT", 3000, 1, 65535),
  databaseUrl: process.env.DATABASE_URL || undefined,
  redisUrl: process.env.REDIS_URL || undefined,
  instanceId: process.env.INSTANCE_ID ?? process.env.HOSTNAME ?? "local",
  webOrigins: (process.env.WEB_ORIGINS ?? "http://localhost:5173,http://127.0.0.1:5173")
    .split(",")
    .map((origin) => origin.trim().replace(/\/$/, ""))
    .filter(Boolean),
  maxPlayers: integerEnv("MAX_PLAYERS", 100, 1, 1000),
  hostDisconnectGraceMs: integerEnv("HOST_DISCONNECT_GRACE_MS", 5000, 100, 60_000),
  rateLimitWindowMs: integerEnv("RATE_LIMIT_WINDOW_MS", 10_000, 100, 600_000),
  rateLimitMax: integerEnv("RATE_LIMIT_MAX", 30, 1, 10_000),
});
