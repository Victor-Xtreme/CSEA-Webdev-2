export function healthResponse() {
  return { status: "ok" as const, time: Date.now() };
}
