import type { Quiz } from "@quizroom/schema";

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
  hostToken: string;
}

export interface CreatedRoom {
  roomCode: string;
  sessionId: string;
  hostToken?: string;
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message);
    this.name = "ApiError";
  }
}

const API_BASE = import.meta.env.VITE_SERVER_URL ?? "";

async function request<T>(path: string, token?: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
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
  createHost: () => request<CreatedHost>("/api/hosts", undefined, { method: "POST" }),
  listQuizzes: (token: string) => request<QuizSummary[]>("/api/quizzes", token),
  getQuiz: (token: string, id: string) => request<QuizRecord>(`/api/quizzes/${encodeURIComponent(id)}`, token),
  createQuiz: (token: string, quiz: Quiz) => request<QuizRecord>("/api/quizzes", token, { method: "POST", body: JSON.stringify(quiz) }),
  updateQuiz: (token: string, id: string, quiz: Quiz) => request<QuizRecord>(`/api/quizzes/${encodeURIComponent(id)}`, token, { method: "PUT", body: JSON.stringify(quiz) }),
  deleteQuiz: (token: string, id: string) => request<void>(`/api/quizzes/${encodeURIComponent(id)}`, token, { method: "DELETE" }),
  importQuiz: (token: string, source: string) => request<QuizRecord>("/api/quizzes/import", token, { method: "POST", body: JSON.stringify({ source }) }),
  exportQuiz: async (token: string, id: string, flatten = false) => {
    const query = flatten ? "?flatten=true" : "";
    const response = await fetch(`${API_BASE}/api/quizzes/${encodeURIComponent(id)}/export${query}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new ApiError(`Could not export quiz (${response.status})`, response.status);
    return response.text();
  },
  createRoom: (token: string, quizId: string) => request<CreatedRoom>("/api/rooms", token, { method: "POST", body: JSON.stringify({ quizId }) }),
};
