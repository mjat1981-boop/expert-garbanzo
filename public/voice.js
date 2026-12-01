import { initSession } from "@mistralai/mistralai/extra/voice-agents/browser";

let session = null;
let recorder = null;
let lastChunks = [];

function authHeaders() {
  const token = sessionStorage.getItem("lens.token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function startRemoteCapture(track) {
  try {
    const rec = new MediaRecorder(new MediaStream([track]));
    rec.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        lastChunks.push(e.data);
        if (lastChunks.length > 15) lastChunks.shift();
      }
    };
    rec.start(1000);
    recorder = rec;
  } catch {
    recorder = null;
  }
}

export function getLastAgentAudio() {
  if (lastChunks.length === 0) return null;
  return new Blob(lastChunks, { type: lastChunks[0].type || "audio/webm" });
}

function stopCapture() {
  if (recorder) {
    try {
      recorder.stop();
    } catch {}
    recorder = null;
  }
  lastChunks = [];
}

export async function startVoiceCall({ voiceId, context, ...handlers }) {
  session = await initSession({
    createSession: async (tools) => {
      const res = await fetch("/api/voice/session", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({
          tools: tools ?? null,
          ...(voiceId ? { voiceId } : {}),
          ...(context ? { context } : {}),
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
        headers: authHeaders(),
      });
    },
  });

  session.on("connected", () => handlers.onConnected?.());
  session.on("disconnected", (e) => {
    stopCapture();
    handlers.onDisconnected?.(e);
  });
  session.on("transcript", (e) => handlers.onTranscript?.(e));
  session.on("agent_state_changed", (e) => handlers.onState?.(e.state));
  session.on("audio_track", (e) => {
    if (e.source === "remote") startRemoteCapture(e.track);
    handlers.onAudioTrack?.(e);
  });
  session.on("error", (e) => handlers.onError?.(e.message));

  await session.connect();
  return session;
}

export async function stopVoiceCall() {
  const current = session;
  session = null;
  stopCapture();
  if (current) {
    await current.close("user_interrupt").catch(() => {});
  }
}

export function setMicEnabled(enabled) {
  const track = session?.localTrack;
  if (track) track.enabled = enabled;
  return Boolean(track);
}

export function isMicEnabled() {
  return session?.localTrack ? session.localTrack.enabled : false;
}
