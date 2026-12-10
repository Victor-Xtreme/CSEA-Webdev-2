const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateRoomCode(random: () => number = Math.random): string {
  let code = "";
  for (let i = 0; i < 6; i++)
    code += ALPHABET[Math.floor(random() * ALPHABET.length)]!;
  return code;
}
