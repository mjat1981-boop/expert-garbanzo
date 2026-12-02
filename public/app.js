import {
  startVoiceCall,
  stopVoiceCall,
  getLastAgentAudio,
  setMicEnabled,
} from "./voice.bundle.js";

const messagesEl = document.getElementById("messages");
const form = document.getElementById("composer");
const input = document.getElementById("prompt");
const fileInput = document.getElementById("photo");
const previewsEl = document.getElementById("previews");
const modelSelect = document.getElementById("model");
const editModeEl = document.getElementById("edit-mode");
const autospeakEl = document.getElementById("autospeak");
const stopAudioBtn = document.getElementById("stop-audio");
const aspectEl = document.getElementById("aspect");
const talkBtn = document.getElementById("talk-btn");
const muteBtn = document.getElementById("mute-btn");
const emotionEl = document.getElementById("emotion");
const voiceAudioEl = document.getElementById("voice-audio");
const modeEl = document.getElementById("mode");
modeEl.value = localStorage.getItem("lens.mode") || "critic";
modeEl.addEventListener("change", () =>
  localStorage.setItem("lens.mode", modeEl.value),
);

const personaEl = document.getElementById("persona");
const personaCustomEl = document.getElementById("persona-custom");
const personaSaveBtn = document.getElementById("persona-save");
const personaDelBtn = document.getElementById("persona-del");
const PERSONA_KEY = "lens.persona";
const PERSONA_CUSTOM_KEY = "lens.personaCustom";
const PERSONAS_KEY = "lens.personas";

const PERSONA_PRESETS = [
  ["", "Lens (default)"],
  ["a seasoned photojournalist who values storytelling, decisive moments and honest light", "📰 Photojournalist"],
  ["an art director from a fashion studio who cares about styling, color harmony and mood", "🎨 Art director"],
  ["a studio photographer obsessed with lighting setups, sharpness and technical perfection", "💡 Studio photographer"],
  ["a brutally honest critic who says exactly what is weak and why, no sugarcoating", "🪓 Brutally honest critic"],
  ["a poet who speaks in images and metaphors, focusing on mood and emotion", "🖋 Poet"],
];

function getPersonaLib() {
  try {
    const v = JSON.parse(localStorage.getItem(PERSONAS_KEY) || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function syncPersonaUI() {
  const v = personaEl.value;
  const isCustom = v === "__custom__";
  personaCustomEl.hidden = !isCustom;
  personaSaveBtn.hidden = !isCustom;
  personaDelBtn.hidden = !v.startsWith("saved:");
  if (isCustom) {
    personaCustomEl.value = localStorage.getItem(PERSONA_CUSTOM_KEY) || "";
  }
}

let mdPersonas = [];

async function loadMdPersonas() {
  try {
    const r = await apiFetch("/api/personas");
    if (r.ok) {
      const d = await r.json();
      mdPersonas = Array.isArray(d.personas) ? d.personas : [];
    }
  } catch {}
  rebuildPersonaOptions();
}

function rebuildPersonaOptions() {
  const wanted = localStorage.getItem(PERSONA_KEY) || "";
  personaEl.textContent = "";
  for (const [value, label] of PERSONA_PRESETS) {
    const o = document.createElement("option");
    o.value = value;
    o.textContent = label;
    personaEl.appendChild(o);
  }
  const custom = document.createElement("option");
  custom.value = "__custom__";
  custom.textContent = "✏️ Custom…";
  personaEl.appendChild(custom);
  const lib = getPersonaLib();
  if (lib.length > 0) {
    const sep = document.createElement("option");
    sep.disabled = true;
    sep.value = "__sep__";
    sep.textContent = "— my personas —";
    personaEl.appendChild(sep);
    for (const p of lib) {
      const o = document.createElement("option");
      o.value = "saved:" + p.id;
      o.textContent = "⭐ " + p.name;
      personaEl.appendChild(o);
    }
  }
  if (mdPersonas.length > 0) {
    const sep = document.createElement("option");
    sep.disabled = true;
    sep.value = "__sep_md__";
    sep.textContent = "— from personas/*.md —";
    personaEl.appendChild(sep);
    for (const p of mdPersonas) {
      const o = document.createElement("option");
      o.value = "md:" + p.id;
      o.textContent = "📄 " + p.name;
      personaEl.appendChild(o);
    }
  }
  personaEl.value =
    [...personaEl.options].some((o) => o.value === wanted) ? wanted : "";
  syncPersonaUI();
}

function personaValue() {
  const v = personaEl.value;
  if (v === "__custom__") return personaCustomEl.value.trim();
  if (v.startsWith("saved:")) {
    const p = getPersonaLib().find((x) => x.id === v.slice(6));
    return p ? p.desc : "";
  }
  if (v.startsWith("md:")) {
    const p = mdPersonas.find((x) => x.id === v.slice(3));
    return p ? p.desc : "";
  }
  return v;
}

personaEl.addEventListener("change", () => {
  localStorage.setItem(PERSONA_KEY, personaEl.value);
  syncPersonaUI();
});
personaCustomEl.addEventListener("input", () =>
  localStorage.setItem(PERSONA_CUSTOM_KEY, personaCustomEl.value),
);

personaSaveBtn.addEventListener("click", () => {
  const desc = personaCustomEl.value.trim();
  if (!desc) {
    toast("Type a persona description first", "error");
    return;
  }
  const name = prompt("Name this persona:", desc.slice(0, 30));
  if (!name) return;
  const lib = getPersonaLib();
  const entry = {
    id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    name,
    desc,
  };
  lib.push(entry);
  localStorage.setItem(PERSONAS_KEY, JSON.stringify(lib));
  localStorage.setItem(PERSONA_KEY, "saved:" + entry.id);
  rebuildPersonaOptions();
  toast(`Saved persona "${name}"`, "info");
});

personaDelBtn.addEventListener("click", () => {
  const id = personaEl.value.slice(6);
  const lib = getPersonaLib().filter((x) => x.id !== id);
  localStorage.setItem(PERSONAS_KEY, JSON.stringify(lib));
  localStorage.setItem(PERSONA_KEY, "");
  rebuildPersonaOptions();
  toast("Persona deleted", "info");
});

function initPersona() {
  rebuildPersonaOptions();
}

const keyInput = document.getElementById("api-key");
const bflKeyInput = document.getElementById("bfl-key");
const keySaveBtn = document.getElementById("key-save");
const keyStatus = document.getElementById("key-status");

keySaveBtn.addEventListener("click", async () => {
  const key = keyInput.value.trim();
  if (!key) {
    toast("Paste your MISTRAL_API_KEY first", "error");
    return;
  }
  keySaveBtn.disabled = true;
  try {
    const r = await apiFetch("/api/key", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, bflKey: bflKeyInput.value.trim() || undefined }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `Failed (${r.status})`);
    sessionStorage.setItem("lens.apikey", key);
    if (bflKeyInput.value.trim()) sessionStorage.setItem("lens.bflkey", bflKeyInput.value.trim());
    keyInput.value = "";
    bflKeyInput.value = "";
    keyStatus.textContent = "key set on server ✓";
    toast("API key saved — held server-side only, sent only to api.mistral.ai", "info");
  } catch (err) {
    toast(err.message);
  } finally {
    keySaveBtn.disabled = false;
  }
});

async function initKey() {
  try {
    const r = await apiFetch("/api/key/status");
    if (r.ok && (await r.json()).set) {
      keyStatus.textContent = "key set on server ✓";
      return;
    }
  } catch {}
  const saved = sessionStorage.getItem("lens.apikey");
  if (saved) {
    keyStatus.textContent = "re-applying saved key…";
    await apiFetch("/api/key", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        key: saved,
        bflKey: sessionStorage.getItem("lens.bflkey") || undefined,
      }),
    }).catch(() => {});
    keyStatus.textContent = "key set on server ✓";
  }
}

document.querySelectorAll(".quick-ask").forEach((btn) => {
  btn.addEventListener("click", () => {
    input.value = btn.dataset.q;
    send();
  });
});
const pendingPrompts = new Map();
const toastsEl = document.getElementById("toasts");
const themeBtn = document.getElementById("theme-btn");
const newChatBtn = document.getElementById("new-chat");
const THEME_KEY = "lens.theme";

function toast(msg, type = "error") {
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = msg;
  toastsEl.appendChild(el);
  setTimeout(() => el.remove(), 6000);
}

function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  themeBtn.textContent = t === "light" ? "☀️" : "🌙";
  localStorage.setItem(THEME_KEY, t);
}

themeBtn.addEventListener("click", () =>
  applyTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light"),
);
applyTheme(localStorage.getItem(THEME_KEY) || "dark");

newChatBtn.addEventListener("click", () => {
  history = [];
  lastImage = null;
  transcriptSpans.clear();
  localStorage.removeItem(HISTORY_KEY);
  messagesEl.textContent = "";
  saveHistory();
  toast("Started a new chat", "info");
});

document.addEventListener("keydown", (e) => {
  if (e.key === "/" && document.activeElement !== input) {
    e.preventDefault();
    input.focus();
  }
  if (e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    newChatBtn.click();
  }
});
const sendBtn = document.getElementById("send");
const voiceBtn = document.getElementById("voice-btn");
const repeatBtn = document.getElementById("repeat-btn");
const voiceStatus = document.getElementById("voice-status");
const cloneName = document.getElementById("clone-name");
const cloneFile = document.getElementById("clone-file");
const cloneBtn = document.getElementById("clone-btn");
const cloneStatus = document.getElementById("clone-status");
const savedList = document.getElementById("saved-prompts");
const savedCount = document.getElementById("saved-count");

const urlParams = new URLSearchParams(location.search);
if (urlParams.get("token")) sessionStorage.setItem("lens.token", urlParams.get("token"));

function apiFetch(url, opts = {}) {
  const token = sessionStorage.getItem("lens.token");
  return fetch(url, {
    ...opts,
    headers: {
      ...(opts.headers || {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
}

const HISTORY_KEY = "lens.history";
const PROMPTS_KEY = "lens.savedPrompts";
const MODEL_KEY = "lens.model";
const AUTOSPEAK_KEY = "lens.autospeak";

let currentAudio = null;

function stopAudio() {
  if (currentAudio) {
    try {
      currentAudio.pause();
    } catch {}
    currentAudio = null;
  }
  stopAudioBtn.disabled = true;
}

async function playBlob(blob) {
  stopAudio();
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  currentAudio = audio;
  stopAudioBtn.disabled = false;
  try {
    await new Promise((resolve, reject) => {
      audio.onended = () => {
        URL.revokeObjectURL(url);
        if (currentAudio === audio) {
          currentAudio = null;
          stopAudioBtn.disabled = true;
        }
        resolve();
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Audio playback failed"));
      };
      audio.play().catch(reject);
    });
  } catch (err) {
    if (currentAudio === audio) {
      currentAudio = null;
      stopAudioBtn.disabled = true;
    }
    throw err;
  }
}

stopAudioBtn.addEventListener("click", stopAudio);

async function speakText(text) {
  const emotion = emotionEl.value;
  const input = emotion ? `<emotion:${emotion}> ${text}` : text;
  const res = await apiFetch("/api/speech", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: input, voiceId: clonedVoiceId ?? undefined }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Speech failed (${res.status})`);
  }
  await playBlob(await res.blob());
}

const DEFAULT_MODELS = [
  "mistral-small-latest",
  "mistral-medium-latest",
  "mistral-large-latest",
  "pixtral-large-latest",
  "pixtral-12b-latest",
];

let history = loadHistory();
let pendingImages = [];
let lastImage = null;
let clonedVoiceId = null;
let clonedVoiceName = null;
let inCall = false;
const transcriptSpans = new Map();

function loadHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter(
          (m) =>
            m &&
            (m.role === "user" || m.role === "assistant") &&
            typeof m.content === "string",
        )
      : [];
  } catch {
    return [];
  }
}

function saveHistory() {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(-100)));
  } catch {}
  apiFetch("/api/history", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ history: history.slice(-200) }),
  }).catch(() => {});
}

let sessionTokens = 0;

function addUsage(u) {
  if (!u) return;
  sessionTokens += (u.promptTokens ?? 0) + (u.completionTokens ?? 0);
  const el = document.getElementById("cost");
  if (el) el.textContent = `🪙 ${sessionTokens}`;
}

function getSavedPrompts() {
  try {
    const parsed = JSON.parse(localStorage.getItem(PROMPTS_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function makeThumb(dataUrl) {
  return new Promise((resolve) => {
    if (!dataUrl) return resolve(null);
    const img = new Image();
    img.onload = () => {
      try {
        const max = 160;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL("image/jpeg", 0.75));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function savePrompt(text, extra = {}) {
  const prompts = getSavedPrompts();
  const mode = extra.mode || "critic";
  let title = text.split("\n")[0].slice(0, 60) || "Prompt";
  if (mode === "wan22") {
    const pm = /\*\*Positive prompt\*\*[^*\n]*\n+([^\n]+)/i.exec(text);
    title = "WAN 2.2 · " + ((pm ? pm[1] : text.split("\n")[0]).slice(0, 60) || "Prompt");
  }
  const entry = {
    at: new Date().toISOString(),
    title,
    text,
    mode,
    thumb: extra.thumb || null,
  };
  prompts.unshift(entry);
  localStorage.setItem(PROMPTS_KEY, JSON.stringify(prompts.slice(0, 50)));
  renderSavedPrompts();
}

function renderSavedPrompts() {
  const prompts = getSavedPrompts();
  savedCount.textContent = String(prompts.length);
  savedList.textContent = "";
  for (const p of prompts) {
    const li = document.createElement("li");
    if (p.thumb) {
      const im = document.createElement("img");
      im.className = "saved-thumb";
      im.src = p.thumb;
      im.alt = "Source photo";
      im.title = "The photo this prompt was made for";
      li.appendChild(im);
    }
    const span = document.createElement("span");
    span.textContent = p.title;
    span.title = p.text + "\n\nClick to load into the prompt box";
    span.addEventListener("click", () => {
      input.value = p.text;
      input.focus();
    });
    const modeTag = document.createElement("span");
    modeTag.className = "saved-mode";
    modeTag.textContent = p.mode === "wan22" ? "WAN" : p.mode === "chat" ? "chat" : "critic";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "copy-btn";
    btn.textContent = "Copy";
    btn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(p.text);
        btn.textContent = "Copied ✓";
        setTimeout(() => (btn.textContent = "Copy"), 1200);
      } catch {}
    });
    li.appendChild(span);
    li.appendChild(modeTag);
    li.appendChild(btn);
    savedList.appendChild(li);
  }
}

async function initModelSelect() {
  let models = DEFAULT_MODELS;
  try {
    const res = await apiFetch("/api/health");
    const data = await res.json();
    if (Array.isArray(data.models) && data.models.length > 0) models = data.models;
  } catch {}
  modelSelect.textContent = "";
  for (const m of models) {
    const opt = document.createElement("option");
    opt.value = m;
    opt.textContent = m;
    modelSelect.appendChild(opt);
  }
  modelSelect.value = localStorage.getItem(MODEL_KEY) || models[0];
  modelSelect.addEventListener("change", () =>
    localStorage.setItem(MODEL_KEY, modelSelect.value),
  );
}

function maybeRenderVariations(bubble, span) {
  const m = /\*\*Better prompt\*\*\s*([\s\S]+)/i.exec(span.textContent);
  const section = m ? m[1] : span.textContent;
  const opts = [...section.matchAll(/^\s*(\d+)[.)]\s+(.+)$/gm)];
  if (opts.length < 2 || !bubble) return;
  const row = document.createElement("div");
  row.className = "msg-actions";
  for (const [, n, label] of opts) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = `🖼 Option ${n}`;
    b.title = label.slice(0, 300);
    b.addEventListener("click", () => {
      input.value = `Generate the image for option ${n}`;
      send();
    });
    row.appendChild(b);
  }
  bubble.appendChild(row);
}

function compareSlider(originalSrc, editedSrc) {
  const wrap = document.createElement("div");
  wrap.className = "cmp";
  const base = document.createElement("img");
  base.src = originalSrc;
  base.className = "cmp-base";
  base.alt = "Original";
  const top = document.createElement("img");
  top.src = editedSrc;
  top.className = "cmp-top";
  top.alt = "Edited";
  top.style.clipPath = "inset(0 50% 0 0)";
  const labelL = document.createElement("span");
  labelL.className = "cmp-label left";
  labelL.textContent = "original";
  const labelR = document.createElement("span");
  labelR.className = "cmp-label right";
  labelR.textContent = "edited";
  const range = document.createElement("input");
  range.type = "range";
  range.min = "0";
  range.max = "100";
  range.value = "50";
  range.className = "cmp-range";
  range.addEventListener("input", () => {
    top.style.clipPath = `inset(0 ${100 - Number(range.value)}% 0 0)`;
  });
  wrap.appendChild(base);
  wrap.appendChild(top);
  wrap.appendChild(labelL);
  wrap.appendChild(labelR);
  wrap.appendChild(range);
  return wrap;
}

function addBubble(role, text, imageDataUrl, images = [], thumbSrc = null) {
  const bubble = document.createElement("div");
  bubble.className = `message ${role}`;
  if (thumbSrc) bubble.dataset.thumbSrc = thumbSrc;
  if (imageDataUrl) {
    const wrap = document.createElement("div");
    wrap.className = "img-wrap";
    const img = document.createElement("img");
    img.src = imageDataUrl;
    img.alt = "Uploaded photo";
    wrap.appendChild(img);
    if (role === "user") {
      const x = document.createElement("button");
      x.type = "button";
      x.className = "img-x";
      x.textContent = "✕";
      x.title = "Remove this photo";
      x.addEventListener("click", () => {
        wrap.remove();
        if (lastImage === imageDataUrl) lastImage = null;
      });
      wrap.appendChild(x);
    }
    bubble.appendChild(wrap);
  }
  for (const src of images) {
    const wrap = document.createElement("div");
    wrap.className = "gen-img";
    if (role === "assistant" && lastImage) {
      wrap.appendChild(compareSlider(lastImage, src));
    } else {
      const img = document.createElement("img");
      img.src = src;
      img.alt = "Generated image";
      wrap.appendChild(img);
    }
    const dl = document.createElement("a");
    dl.href = src;
    dl.download = "generated.png";
    dl.textContent = "Download ⬇";
    dl.className = "dl";
    wrap.appendChild(dl);
    bubble.appendChild(wrap);
  }
  const span = document.createElement("span");
  span.textContent = text;
  bubble.appendChild(span);
  if (role === "assistant") {
    const actions = document.createElement("div");
    actions.className = "msg-actions";
    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.textContent = "💾 Save prompt";
    saveBtn.addEventListener("click", async () => {
      const m = /\*\*Better prompt\*\*\s*([\s\S]+)/i.exec(span.textContent);
      const thumb = await makeThumb(bubble.dataset.thumbSrc || null);
      savePrompt((m ? m[1] : span.textContent).trim(), {
        mode: modeEl.value,
        thumb,
      });
      saveBtn.textContent = "Saved ✓";
      setTimeout(() => (saveBtn.textContent = "💾 Save prompt"), 1200);
    });
    actions.appendChild(saveBtn);
    const speakBtn = document.createElement("button");
    speakBtn.type = "button";
    speakBtn.textContent = "🔊 Speak";
    speakBtn.addEventListener("click", async () => {
      speakBtn.disabled = true;
      speakBtn.textContent = "🔊 Playing…";
      try {
        await speakText(span.textContent);
      } catch (err) {
        voiceStatus.textContent = err.message;
        toast(err.message);
      } finally {
        speakBtn.disabled = false;
        speakBtn.textContent = "🔊 Speak";
      }
    });
    actions.appendChild(speakBtn);
    bubble.appendChild(actions);
  }
  messagesEl.appendChild(bubble);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return span;
}

function renderHistory() {
  messagesEl.textContent = "";
  for (const m of history) addBubble(m.role, m.content);
}

function setBusy(busy) {
  sendBtn.disabled = busy;
  input.disabled = busy;
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

async function refreshPreviews() {
  previewsEl.textContent = "";
  for (const img of pendingImages) {
    const wrap = document.createElement("div");
    wrap.className = "img-wrap";
    const el = document.createElement("img");
    el.src = img;
    el.className = "preview";
    el.alt = "Pending upload";
    const x = document.createElement("button");
    x.type = "button";
    x.className = "img-x";
    x.textContent = "✕";
    x.title = "Remove this photo";
    x.addEventListener("click", () => {
      pendingImages = pendingImages.filter((p) => p !== img);
      refreshPreviews();
    });
    wrap.appendChild(el);
    wrap.appendChild(x);
    previewsEl.appendChild(wrap);
    if (pendingPrompts.has(img)) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "prompt-chip";
      chip.textContent = "🧾 embedded prompt";
      chip.title = "Insert the generation prompt embedded in this PNG";
      chip.addEventListener("click", () => {
        input.value = pendingPrompts.get(img);
        input.focus();
      });
      previewsEl.appendChild(chip);
    }
  }
}

async function extractPngPrompt(dataUrl) {
  try {
    if (!dataUrl.startsWith("data:image/png")) return null;
    const buf = await (await fetch(dataUrl)).arrayBuffer();
    const b = new Uint8Array(buf);
    if (b.length < 8 || b[0] !== 0x89 || b[1] !== 0x50 || b[2] !== 0x4e || b[3] !== 0x47) {
      return null;
    }
    const latin1 = (arr) => new TextDecoder("latin1").decode(arr);
    const inflate = async (bytes) => {
      const ds = new DecompressionStream("deflate");
      const stream = new Blob([bytes]).stream().pipeThrough(ds);
      return new Uint8Array(await new Response(stream).arrayBuffer());
    };
    let off = 8;
    while (off + 12 <= b.length) {
      const len = ((b[off] << 24) | (b[off + 1] << 16) | (b[off + 2] << 8) | b[off + 3]) >>> 0;
      const type = String.fromCharCode(b[off + 4], b[off + 5], b[off + 6], b[off + 7]);
      const start = off + 8;
      const raw = b.slice(start, start + len);
      if (type === "tEXt" || type === "zTXt" || type === "iTXt") {
        const z = raw.indexOf(0);
        const key = latin1(raw.slice(0, z)).toLowerCase();
        if (key === "parameters" || key === "prompt") {
          if (type === "tEXt") return latin1(raw.slice(z + 1));
          if (type === "zTXt") return new TextDecoder().decode(await inflate(raw.slice(z + 2)));
          let p = z + 1;
          const compFlag = raw[p];
          p += 2;
          p = raw.indexOf(0, p) + 1;
          p = raw.indexOf(0, p) + 1;
          let textBytes = raw.slice(p);
          if (compFlag === 1) textBytes = await inflate(textBytes);
          return new TextDecoder().decode(textBytes);
        }
      }
      off = start + len + 4;
      if (type === "IEND") break;
    }
  } catch {}
  return null;
}

fileInput.addEventListener("change", async () => {
  const files = Array.from(fileInput.files || []);
  for (const f of files) {
    const dataUrl = await readFileAsDataUrl(f);
    pendingImages.push(dataUrl);
    if (!pendingPrompts.has(dataUrl)) {
      const prompt = await extractPngPrompt(dataUrl);
      if (prompt) pendingPrompts.set(dataUrl, prompt);
    }
  }
  fileInput.value = "";
  refreshPreviews();
});

async function send() {
  const text = input.value.trim();
  if (!text && pendingImages.length === 0) return;
  const images = pendingImages;
  const newImage = images.length > 0;
  if (newImage) lastImage = images[0];
  const imageDataUrls =
    images.length > 0 ? images : lastImage ? [lastImage] : undefined;
  addBubble("user", text || `(${images.length} photo${images.length > 1 ? "s" : ""})`, images[0], images.slice(1));
  history.push({
    role: "user",
    content: text || "Critique this photo and give me a better prompt.",
  });
  input.value = "";
  pendingImages = [];
  refreshPreviews();
  saveHistory();
  setBusy(true);

  const span = addBubble(
    "assistant",
    "…",
    undefined,
    [],
    images[0] || lastImage || null,
  );
  let fullReply = "";
  const editMode = editModeEl.checked && imageDataUrls && imageDataUrls.length > 0;
  try {
    if (editMode) {
      const res = await apiFetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          imageDataUrls,
          history: history.slice(0, -1),
          model: modelSelect.value,
          edit: true,
          aspectRatio: aspectEl.value,
          persona: personaValue(),
          newImage,
          mode: modeEl.value,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
      if (data.usage) addUsage(data.usage);
      fullReply = data.reply || "";
      span.textContent = fullReply;
      maybeRenderVariations(span.parentElement, span);
      for (const src of data.images ?? []) {
        const wrap = document.createElement("div");
        wrap.className = "gen-img";
        const img = document.createElement("img");
        img.src = src;
        img.alt = "Edited image";
        const dl = document.createElement("a");
        dl.href = src;
        dl.download = "edited.png";
        dl.textContent = "Download ⬇";
        dl.className = "dl";
        wrap.appendChild(img);
        wrap.appendChild(dl);
        span.parentElement.insertBefore(wrap, span);
      }
      history.push({ role: "assistant", content: fullReply });
      saveHistory();
      if (autospeakEl.checked && fullReply) {
        speakText(fullReply).catch((err) => {
          voiceStatus.textContent = err.message;
          toast(err.message);
        });
      }
      return;
    }
    const res = await apiFetch("/api/chat/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: text,
        imageDataUrls,
        history: history.slice(0, -1),
        model: modelSelect.value,
        aspectRatio: aspectEl.value,
        persona: personaValue(),
        newImage,
        mode: modeEl.value,
      }),
    });
    if (!res.ok || !res.body) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buffer.indexOf("\n\n")) !== -1) {
        const rawEvent = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        const line = rawEvent.split("\n").find((l) => l.startsWith("data: "));
        if (!line) continue;
        let evt;
        try {
          evt = JSON.parse(line.slice(6));
        } catch {
          continue;
        }
        if (evt.delta) {
          fullReply += evt.delta;
          span.textContent = fullReply;
          messagesEl.scrollTop = messagesEl.scrollHeight;
        } else if (evt.error) {
          throw new Error(evt.error);
        } else if (evt.done) {
          if (evt.usage) addUsage(evt.usage);
          fullReply = evt.reply || fullReply;
          span.textContent = fullReply || "…";
          maybeRenderVariations(span.parentElement, span);
          for (const src of evt.images ?? []) {
            const wrap = document.createElement("div");
            wrap.className = "gen-img";
            if (lastImage) {
              wrap.appendChild(compareSlider(lastImage, src));
            } else {
              const img = document.createElement("img");
              img.src = src;
              img.alt = "Generated image";
              wrap.appendChild(img);
            }
            const dl = document.createElement("a");
            dl.href = src;
            dl.download = "generated.png";
            dl.textContent = "Download ⬇";
            dl.className = "dl";
            wrap.appendChild(dl);
            span.parentElement.insertBefore(wrap, span);
          }
        }
      }
    }
    history.push({ role: "assistant", content: fullReply });
    saveHistory();
    if (autospeakEl.checked && fullReply) {
      speakText(fullReply).catch((err) => {
        voiceStatus.textContent = err.message;
        toast(err.message);
      });
    }
  } catch (err) {
    span.textContent = "";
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

const MAX_CLONE_SECONDS = 20;

function audioBufferToWav(buffer) {
  const numChannels = 1;
  const sampleRate = buffer.sampleRate;
  const samples = buffer.getChannelData(0);
  const dataLength = samples.length * 2;
  const bufferLength = 44 + dataLength;
  const wav = new ArrayBuffer(bufferLength);
  const view = new DataView(wav);
  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, bufferLength - 8, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataLength, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i++, offset += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return wav;
}

async function prepareCloneSample(dataUrl) {
  try {
    const buf = await (await fetch(dataUrl)).arrayBuffer();
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx();
    const audioBuf = await ctx.decodeAudioData(buf.slice(0));
    const duration = audioBuf.duration;
    if (duration <= MAX_CLONE_SECONDS) {
      ctx.close?.();
      return { dataUrl, duration, trimmed: false };
    }
    const len = Math.floor(MAX_CLONE_SECONDS * audioBuf.sampleRate);
    const off = new OfflineAudioContext(1, len, audioBuf.sampleRate);
    const src = off.createBufferSource();
    src.buffer = audioBuf;
    src.connect(off.destination);
    src.start(0, 0, MAX_CLONE_SECONDS);
    const rendered = await off.startRendering();
    ctx.close?.();
    const bytes = new Uint8Array(audioBufferToWav(rendered));
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return {
      dataUrl: "data:audio/wav;base64," + btoa(bin),
      duration,
      trimmed: true,
      trimmedTo: rendered.duration,
    };
  } catch {
    return { dataUrl, duration: null, trimmed: false };
  }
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
  cloneStatus.textContent = "Preparing sample…";
  try {
    const raw = await readFileAsDataUrl(file);
    const sample = await prepareCloneSample(raw);
    cloneStatus.textContent = sample.trimmed
      ? `Sample was ${sample.duration.toFixed(1)}s — trimmed to ${sample.trimmedTo.toFixed(1)}s (cloning works best with 5–25s of clean speech). Cloning…`
      : "Cloning voice…";
    const res = await apiFetch("/api/voice/clone", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        audioDataUrl: sample.dataUrl,
        filename: sample.trimmed ? "trimmed-sample.wav" : file.name,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Clone failed (${res.status})`);
    clonedVoiceId = data.voiceId;
    clonedVoiceName = data.name;
    cloneStatus.textContent = `Cloned "${data.name}" → voiceId ${data.voiceId} (saved on the server — used in voice calls & TTS)`;
  } catch (err) {
    cloneStatus.textContent = err.message;
    toast(err.message);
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
      context: history
        .slice(-6)
        .map((m) => `${m.role}: ${m.content}`)
        .join("\n")
        .slice(0, 4000),
      onConnected: () => {
        inCall = true;
        voiceBtn.textContent = "📴 End call";
        repeatBtn.disabled = false;
        talkBtn.disabled = false;
        muteBtn.disabled = false;
        voiceStatus.textContent = "Live — talk to the agent";
      },
      onState: (state) => {
        voiceStatus.textContent = `Agent: ${state}`;
      },
      onTranscript: (seg) => {
        let entry = transcriptSpans.get(seg.id);
        if (!entry) {
          entry = { role: seg.role, span: addBubble(seg.role, "") };
          transcriptSpans.set(seg.id, entry);
        }
        entry.span.textContent = seg.content;
      },
      onDisconnected: () => {
        inCall = false;
        voiceBtn.textContent = "🎙️ Start voice call";
        repeatBtn.disabled = true;
        talkBtn.disabled = true;
        muteBtn.disabled = true;
        voiceStatus.textContent = "Call ended";
        for (const { role, span } of transcriptSpans.values()) {
          if (span.textContent.trim()) {
            history.push({ role, content: span.textContent });
          }
        }
        if (transcriptSpans.size > 0) {
          saveHistory();
          toast("Voice call saved to chat history", "info");
        }
        transcriptSpans.clear();
      },
      onError: (message) => {
        voiceStatus.textContent = `Error: ${message}`;
        toast(message);
      },
      onAudioTrack: (e) => {
        if (e.source !== "remote") return;
        voiceAudioEl.srcObject = new MediaStream([e.track]);
        voiceAudioEl.play().catch((err) => {
          voiceStatus.textContent = `Audio blocked by browser — click the page, then Replay. (${err.name})`;
        });
      },
    });
  } catch (err) {
    voiceStatus.textContent = err.message;
  } finally {
    voiceBtn.disabled = false;
  }
});

const talkDown = () => setMicEnabled(true);
const talkUp = () => setMicEnabled(false);
talkBtn.addEventListener("mousedown", talkDown);
talkBtn.addEventListener("touchstart", talkDown);
window.addEventListener("mouseup", talkUp);
window.addEventListener("touchend", talkUp);
talkBtn.addEventListener("click", () => {
  if (inCall) setMicEnabled(true);
});

muteBtn.addEventListener("click", () => {
  voiceAudioEl.muted = !voiceAudioEl.muted;
  muteBtn.textContent = voiceAudioEl.muted ? "🔇" : "🔊";
});

repeatBtn.addEventListener("click", () => {
  const blob = getLastAgentAudio();
  if (!blob) {
    voiceStatus.textContent = "Nothing to replay yet — let the agent speak first.";
    return;
  }
  playBlob(blob)
    .then(() => {
      voiceStatus.textContent = "Live — talk to the agent";
    })
    .catch(() => {});
  voiceStatus.textContent = "Replaying last words…";
});

autospeakEl.checked = localStorage.getItem(AUTOSPEAK_KEY) === "1";
autospeakEl.addEventListener("change", () =>
  localStorage.setItem(AUTOSPEAK_KEY, autospeakEl.checked ? "1" : "0"),
);

async function initHistory() {
  let serverHist = null;
  try {
    const r = await apiFetch("/api/history");
    if (r.ok) {
      const data = await r.json();
      if (Array.isArray(data.history)) serverHist = data.history;
    }
  } catch {}
  history = serverHist && serverHist.length > 0 ? serverHist : loadHistory();
  renderHistory();
}

async function initSavedVoice() {
  try {
    const r = await apiFetch("/api/voice/last");
    if (!r.ok) return;
    const data = await r.json();
    if (data.voice && data.voice.voiceId) {
      clonedVoiceId = data.voice.voiceId;
      clonedVoiceName = data.voice.name || data.voice.voiceId;
      cloneStatus.textContent = `Using saved voice "${clonedVoiceName}" (voiceId ${clonedVoiceId}) — kept 365 days, no need to re-clone`;
    }
  } catch {}
}

initModelSelect();
initPersona();
loadMdPersonas();
renderSavedPrompts();
initHistory();
initKey();
initSavedVoice();
