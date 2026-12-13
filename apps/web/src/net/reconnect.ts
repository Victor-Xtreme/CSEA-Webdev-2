const HOST_ID_KEY = "quizroom.hostId";

const resumeKey = (roomKey: string) => `quizroom.resume:${roomKey}`;

function localStorage() {
  return typeof window === "undefined" ? undefined : window.localStorage;
}

function tabStorage() {
  return typeof window === "undefined" ? undefined : window.sessionStorage;
}

export function saveResumeToken(roomKey: string, token: string) {
  try { tabStorage()?.setItem(resumeKey(roomKey), token); } catch { /* Storage can be disabled. */ }
}

export function loadResumeToken(roomKey: string) {
  try { return tabStorage()?.getItem(resumeKey(roomKey)) ?? undefined; } catch { return undefined; }
}

export function clearResumeToken(roomKey: string) {
  try { tabStorage()?.removeItem(resumeKey(roomKey)); } catch { /* Storage can be disabled. */ }
}

export function saveHostId(hostId: string) {
  try { localStorage()?.setItem(HOST_ID_KEY, hostId); } catch { /* Storage can be disabled. */ }
}

export function loadHostId() {
  try { return localStorage()?.getItem(HOST_ID_KEY) ?? undefined; } catch { return undefined; }
}
