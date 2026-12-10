export class Metrics {
  #accepted = 0;
  #rejected = 0;

  acceptedMessage() {
    this.#accepted++;
  }
  rejectedMessage() {
    this.#rejected++;
  }

  snapshot(roomCount: number, connectionCount: number) {
    return {
      activeRooms: roomCount,
      connectedSockets: connectionCount,
      acceptedMessages: this.#accepted,
      rejectedMessages: this.#rejected,
    };
  }
}
