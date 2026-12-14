export class Metrics {
  #accepted = 0;
  #rejected = 0;
  #answerLatencyCount = 0;
  #answerLatencyTotalMs = 0;
  #answerLatencyMaxMs = 0;

  acceptedMessage() {
    this.#accepted++;
  }
  rejectedMessage() {
    this.#rejected++;
  }

  recordAnswerLatency(durationMs: number) {
    this.#answerLatencyCount++;
    this.#answerLatencyTotalMs += durationMs;
    this.#answerLatencyMaxMs = Math.max(this.#answerLatencyMaxMs, durationMs);
  }

  snapshot(roomCount: number, connectionCount: number, queueDepthByRoom: Record<string, number>) {
    return {
      activeRooms: roomCount,
      connectedSockets: connectionCount,
      acceptedMessages: this.#accepted,
      rejectedMessages: this.#rejected,
      answerLatencyMs: {
        samples: this.#answerLatencyCount,
        average: this.#answerLatencyCount ? this.#answerLatencyTotalMs / this.#answerLatencyCount : 0,
        max: this.#answerLatencyMaxMs,
      },
      queueDepthByRoom,
    };
  }
}
