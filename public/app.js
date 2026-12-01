import { startVoiceCall, stopVoiceCall } from "./voice.bundle.js";

const messagesEl = document.getElementById("messages");
const form = document.getElementById("composer");
const input = document.getElementById("prompt");
const fileInput = document.getElementById("photo");
const preview = document.getElementById("preview");
const sendBtn = document.getElementById("send");
const voiceBtn = document.getElementById("voice-btn");
const voiceStatus = document.getElementById("voice-status");
const cloneName = document.getElementById("clone-name");
const cloneFile = document.getElementById("clone-file");
const cloneBtn = document.getElementById("clone-btn");
const cloneStatus = document.getElementById("clone-status");

const history = [];
let pendingImage = null;
let clonedVoiceId = null;
let inCall = false;
const transcriptSpans = new Map();

function addBubble(role, text, imageDataUrl, images = []) {
  const bubble = document.createElement("div");
  bubble.className = `message ${role}`;
  if (imageDataUrl) {
    const img = document.createElement("img");
    img.src = imageDataUrl;
    img.alt = "Uploaded photo";
    bubble.appendChild(img);
  }
  for (const src of images) {
    const img = document.createElement("img");
    img.src = src;
    img.alt = "Generated image";
    bubble.appendChild(img);
  }
  const span = document.createElement("span");
  span.textContent = text;
  bubble.appendChild(span);
  messagesEl.appendChild(bubble);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return span;
}

function setBusy(busy) {
  sendBtn.disabled = busy;
  input.disabled = busy;
}

fileInput.addEventListener("change", () => {
  const file = fileInput.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    pendingImage = reader.result;
    preview.src = pendingImage;
    preview.hidden = false;
  };
  reader.readAsDataURL(file);
});

preview.addEventListener("click", () => {
  pendingImage = null;
  preview.hidden = true;
  fileInput.value = "";
});

async function send() {
  const text = input.value.trim();
  if (!text && !pendingImage) return;
  const image = pendingImage;
  addBubble("user", text || "(photo)", image);
  history.push({
    role: "user",
    content: text || "Critique this photo and give me a better prompt.",
  });
  input.value = "";
  pendingImage = null;
  preview.hidden = true;
  fileInput.value = "";
  setBusy(true);
  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: text,
        imageDataUrl: image ?? undefined,
        history,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    addBubble("assistant", data.reply, null, data.images ?? []);
    history.push({ role: "assistant", content: data.reply });
  } catch (err) {
    addBubble("error", err.message);
  } finally {
    setBusy(false);
    input.focus();
  }
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  send();
});

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

cloneBtn.addEventListener("click", async () => {
  const file = cloneFile.files[0];
  const name = cloneName.value.trim();
  if (!file) {
    cloneStatus.textContent = "Choose an audio file first.";
    return;
  }
  if (!name) {
    cloneStatus.textContent = "Give the voice a name.";
    return;
  }
  cloneBtn.disabled = true;
  cloneStatus.textContent = "Cloning voice…";
  try {
    const audioDataUrl = await readFileAsDataUrl(file);
    const res = await fetch("/api/voice/clone", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, audioDataUrl, filename: file.name }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Clone failed (${res.status})`);
    clonedVoiceId = data.voiceId;
    cloneStatus.textContent = `Cloned "${data.name}" → voiceId ${data.voiceId} (used in voice calls)`;
  } catch (err) {
    cloneStatus.textContent = err.message;
  } finally {
    cloneBtn.disabled = false;
  }
});

voiceBtn.addEventListener("click", async () => {
  if (inCall) {
    voiceStatus.textContent = "Ending call…";
    await stopVoiceCall();
    return;
  }
  voiceBtn.disabled = true;
  voiceStatus.textContent = "Connecting…";
  try {
    await startVoiceCall({
      voiceId: clonedVoiceId ?? undefined,
      onConnected: () => {
        inCall = true;
        voiceBtn.textContent = "📴 End call";
        voiceStatus.textContent = "Live — talk to the agent";
      },
      onState: (state) => {
        voiceStatus.textContent = `Agent: ${state}`;
      },
      onTranscript: (seg) => {
        let span = transcriptSpans.get(seg.id);
        if (!span) {
          span = addBubble(seg.role, "");
          transcriptSpans.set(seg.id, span);
        }
        span.textContent = seg.content;
      },
      onDisconnected: () => {
        inCall = false;
        voiceBtn.textContent = "🎙️ Start voice call";
        voiceStatus.textContent = "Call ended";
        transcriptSpans.clear();
      },
      onError: (message) => {
        voiceStatus.textContent = `Error: ${message}`;
      },
    });
  } catch (err) {
    voiceStatus.textContent = err.message;
  } finally {
    voiceBtn.disabled = false;
  }
});
