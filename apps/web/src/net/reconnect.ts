const HOST_TOKEN_KEY = "quizroom.hostToken";

const resumeKey = (roomCode: string) => `quizroom.resume:${roomCode.toUpperCase()}`;

function storage() {
  return typeof window === "undefined" ? undefined : window.localStorage;
}

export function saveResumeToken(roomCode: string, token: string) {
  try { storage()?.setItem(resumeKey(roomCode), token); } catch { /* Storage can be disabled. */ }
}

export function loadResumeToken(roomCode: string) {
  try { return storage()?.getItem(resumeKey(roomCode)) ?? undefined; } catch { return undefined; }
}

export function clearResumeToken(roomCode: string) {
  try { storage()?.removeItem(resumeKey(roomCode)); } catch { /* Storage can be disabled. */ }
}

export function saveHostToken(token: string) {
  try { storage()?.setItem(HOST_TOKEN_KEY, token); } catch { /* Storage can be disabled. */ }
}

export function loadHostToken() {
  try { return storage()?.getItem(HOST_TOKEN_KEY) ?? undefined; } catch { return undefined; }
}
