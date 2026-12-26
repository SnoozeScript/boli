// Exercise the real SDK with isolated transport doubles, without a microphone,
// a network listener, a caller or a provider account.
export {};

class LocalSocket extends EventTarget {
  readyState = 1;
  constructor(url: string) {
    super();
    postMessage({ type: "socket", url });
    queueMicrotask(() => this.dispatchEvent(new Event("open")));
  }
  message(event: object) {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(event) }));
  }
  send(frame: string) {
    const value = JSON.parse(frame);
    postMessage({ type: "sent", value });
    if (value.type === "client.action.interaction_start") {
      setTimeout(() => {
        this.message({ type: "server.action.interaction_connected" });
        this.message({ type: "server.event.transcription", role: "bot", content: "How are you?" });
        this.message({ type: "server.event.transcription", role: "user", content: "Fine" });
        this.message({ type: "server.media.audio_chunk", status: "pending", audio_base64: "AAE=" });
      }, 0);
    } else if (value.type === "client.media.audio_chunk") {
      this.message({ type: "server.event.user_interrupt" });
    }
  }
  close() {
    this.readyState = 3;
    postMessage({ type: "closed" });
    this.dispatchEvent(new Event("close"));
  }
}
Object.assign(globalThis, {
  WebSocket: LocalSocket,
  async fetch(url: string, init: RequestInit) {
    postMessage({ type: "signed", url, headers: init.headers });
    return Response.json({ url: "wss://boli.example/simulated", reference_id: "local" });
  },
});
await import("../../src/web/builder/rehearsal-worker");
postMessage({ type: "ready" });
