import type { Room } from "../../rooms/Room.js";

export async function joinPlayer(
  room: Room,
  playerId: string,
  displayName: string,
): Promise<void> {
  const normalized = displayName.trim();
  if (!normalized || normalized.length > 40)
    throw new Error("Display name must be between 1 and 40 characters");
  await room.dispatch({
    type: "player.join",
    playerId,
    displayName: normalized,
  });
}
