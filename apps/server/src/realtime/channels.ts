export function publicChannel(roomCode: string): string {
  return `room:${roomCode}:public`;
}

export function hostChannel(roomCode: string): string {
  return `room:${roomCode}:host`;
}

export function playerChannel(playerId: string): string {
  return `player:${playerId}`;
}
