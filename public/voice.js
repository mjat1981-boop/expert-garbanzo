import { initSession } from "@mistralai/mistralai/extra/voice-agents/browser";

let session = null;

export async function startVoiceCall({ voiceId, ...handlers }) {
  session = await initSession({
    createSession: async (tools) => {
      const res = await fetch("/api/voice/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tools: tools ?? null,
          ...(voiceId ? { voiceId } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Failed to create voice session (${res.status})`);
      }
      return data;
    },
    deleteSession: async (id) => {
      await fetch(`/api/voice/session/${encodeURIComponent(id)}/close`, {
        method: "POST",
      });
    },
  });

  session.on("connected", () => handlers.onConnected?.());
  session.on("disconnected", (e) => handlers.onDisconnected?.(e));
  session.on("transcript", (e) => handlers.onTranscript?.(e));
  session.on("agent_state_changed", (e) => handlers.onState?.(e.state));
  session.on("error", (e) => handlers.onError?.(e.message));

  await session.connect();
  return session;
}

export async function stopVoiceCall() {
  const current = session;
  session = null;
  if (current) {
    await current.close("user_interrupt").catch(() => {});
  }
}
