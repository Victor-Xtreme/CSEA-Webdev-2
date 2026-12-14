import { roomRouteKey, type Quiz } from "@quizroom/schema";

export interface HostSessionSummary {
  id: string;
  quizId: string | null;
  hostId: string;
  roomName: string;
  quizSnapshot: import("@quizroom/schema").ResolvedQuiz;
  status: string;
  startedAt: string | null;
  endedAt: string | null;
  createdAt: string;
}

export interface HostSessionDetail extends HostSessionSummary {
  players: Array<{ playerId: string; name: string; joinedAt: string; finalScore: number; finalRank: number | null }>;
  attempts: Array<{ playerId: string; submittedAt: number; answer: string | string[] | boolean | number; result: "correct" | "incorrect" | "pending"; elapsedMs: number; passDepth?: number; points?: number; roundId: string; questionId: string }>;
  ledger: Array<{ id: string; playerId: string; questionId: string | null; points: number; kind: string; reason?: string; voided: boolean; createdAt: number }>;
}

export interface QuizSummary {
  id: string;
  title: string;
  schemaVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface QuizRecord extends QuizSummary {
  hostId: string;
  definition: Quiz;
}

export interface CreatedHost {
  hostId: string;
}

export interface CreatedRoom {
  hostId: string;
  roomName: string;
  sessionId: string;
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message);
    this.name = "ApiError";
  }
}

const API_BASE = import.meta.env.VITE_SERVER_URL ?? "";

async function request<T>(path: string, hostId?: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...(hostId ? { "x-host-id": hostId } : {}),
      ...init.headers,
    },
  });
  if (!response.ok) {
    let payload: { error?: string; message?: string } = {};
    try { payload = await response.json() as typeof payload; } catch { /* Keep the HTTP status as the useful detail. */ }
    throw new ApiError(payload.message ?? payload.error ?? `Request failed (${response.status})`, response.status, payload.error);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export const hostApi = {
  createHost: (hostId: string) => request<CreatedHost>("/api/hosts", undefined, { method: "POST", body: JSON.stringify({ hostId }) }),
  listQuizzes: (hostId: string) => request<QuizSummary[]>("/api/quizzes", hostId),
  getQuiz: (hostId: string, id: string) => request<QuizRecord>(`/api/quizzes/${encodeURIComponent(id)}`, hostId),
  createQuiz: (hostId: string, quiz: Quiz) => request<QuizRecord>("/api/quizzes", hostId, { method: "POST", body: JSON.stringify(quiz) }),
  updateQuiz: (hostId: string, id: string, quiz: Quiz) => request<QuizRecord>(`/api/quizzes/${encodeURIComponent(id)}`, hostId, { method: "PUT", body: JSON.stringify(quiz) }),
  deleteQuiz: (hostId: string, id: string) => request<void>(`/api/quizzes/${encodeURIComponent(id)}`, hostId, { method: "DELETE" }),
  importQuiz: (hostId: string, source: string) => request<QuizRecord>("/api/quizzes/import", hostId, { method: "POST", body: JSON.stringify({ source }) }),
  exportQuiz: async (hostId: string, id: string, flatten = false) => {
    const query = flatten ? "?flatten=true" : "";
    const response = await fetch(`${API_BASE}/api/quizzes/${encodeURIComponent(id)}/export${query}`, {
      headers: { "x-host-id": hostId },
    });
    if (!response.ok) throw new ApiError(`Could not export quiz (${response.status})`, response.status);
    return response.text();
  },
  createRoom: (hostId: string, quizId: string, roomName: string) => request<CreatedRoom>("/api/rooms", hostId, { method: "POST", headers: { "x-room-route": roomRouteKey(hostId, roomName) }, body: JSON.stringify({ quizId, roomName }) }),
  listSessions: (hostId: string) => request<HostSessionSummary[]>("/api/sessions", hostId),
  getSession: (hostId: string, id: string) => request<HostSessionDetail>(`/api/sessions/${encodeURIComponent(id)}`, hostId),
};
