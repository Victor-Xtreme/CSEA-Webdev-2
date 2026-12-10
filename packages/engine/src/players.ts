import type { PlayerId, PlayerState, Session } from "@quizroom/schema";

/** Players who still take part in the game: everyone who has not been kicked, in join order. */
export function activePlayers(session: Session): PlayerState[] {
  const kicked = new Set(session.kickedPlayerIds ?? []);
  return Object.values(session.players)
    .filter((player) => !kicked.has(player.id))
    .sort((a, b) => a.joinedAt - b.joinedAt);
}

export function activePlayerIds(session: Session): PlayerId[] {
  return activePlayers(session).map((player) => player.id);
}

export function isKicked(session: Session, playerId: PlayerId): boolean {
  return (session.kickedPlayerIds ?? []).includes(playerId);
}
