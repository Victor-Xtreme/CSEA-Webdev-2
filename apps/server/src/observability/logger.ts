type Level = "info" | "warn" | "error";

function write(
  level: Level,
  message: string,
  context?: Record<string, unknown>,
) {
  const line = JSON.stringify({ level, time: Date.now(), message, ...context });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const logger = Object.freeze({
  info: (message: string, context?: Record<string, unknown>) =>
    write("info", message, context),
  warn: (message: string, context?: Record<string, unknown>) =>
    write("warn", message, context),
  error: (message: string, context?: Record<string, unknown>) =>
    write("error", message, context),
});
