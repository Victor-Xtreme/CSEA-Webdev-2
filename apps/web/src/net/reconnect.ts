const HOST_TOKEN_KEY = "quizroom.hostToken";

const resumeKey = (roomCode: string) => `quizroom.resume:${roomCode.toUpperCase()}`;

function localStorage() {
  return typeof window === "undefined" ? undefined : window.localStorage;
}

function tabStorage() {
  return typeof window === "undefined" ? undefined : window.sessionStorage;
}

export function saveResumeToken(roomCode: string, token: string) {
  try { tabStorage()?.setItem(resumeKey(roomCode), token); } catch { /* Storage can be disabled. */ }
}

export function loadResumeToken(roomCode: string) {
  try { return tabStorage()?.getItem(resumeKey(roomCode)) ?? undefined; } catch { return undefined; }
}

export function clearResumeToken(roomCode: string) {
  try { tabStorage()?.removeItem(resumeKey(roomCode)); } catch { /* Storage can be disabled. */ }
}

export function saveHostToken(token: string) {
  try { localStorage()?.setItem(HOST_TOKEN_KEY, token); } catch { /* Storage can be disabled. */ }
}

export function loadHostToken() {
  try { return localStorage()?.getItem(HOST_TOKEN_KEY) ?? undefined; } catch { return undefined; }
}
