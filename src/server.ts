import http from "node:http";
import { readFileSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Mistral } from "@mistralai/mistralai";
import type { ChatCompletionRequest } from "@mistralai/mistralai/models/components";

const PUBLIC_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "public",
);

function loadEnvFile(): void {
  if (process.env.MISTRAL_API_KEY) return;
  let raw: string;
  try {
    raw = readFileSync(path.join(PUBLIC_DIR, "..", ".env"), "utf8");
  } catch {
    return;
  }
  for (const line of raw.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    const [, key, rawValue] = match;
    let value = rawValue.trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadEnvFile();

const PORT = Number(process.env.PORT ?? 3000);
const CHAT_MODEL = process.env.CHAT_MODEL ?? "mistral-small-latest";
const CHAT_MODELS = (
  process.env.CHAT_MODELS ??
  "mistral-small-latest,mistral-medium-latest,mistral-large-latest,pixtral-large-latest,pixtral-12b-latest"
)
  .split(",")
  .map((m) => m.trim())
  .filter(Boolean);
const VOICE_LLM_MODEL = process.env.VOICE_LLM_MODEL ?? "mistral-small-latest";
const VOICE_STT_MODEL =
  process.env.VOICE_STT_MODEL ?? "voxtral-mini-transcribe-realtime-3";
const VOICE_TTS_MODEL = process.env.VOICE_TTS_MODEL ?? "voxtral-mini-tts-3";
let BFL_API_KEY = process.env.BFL_API_KEY ?? "";
const BFL_MODEL = process.env.BFL_MODEL ?? "flux-kontext-pro";
const BFL_BASE_URL = "https://api.blackforestlabs.ai/v1";
const APP_TOKEN = process.env.APP_TOKEN ?? "";
const RATE_LIMIT = Number(process.env.RATE_LIMIT ?? 60);
const RATE_WINDOW_MS = 60_000;
const DATA_DIR = path.join(PUBLIC_DIR, "..", "data");
const HISTORY_FILE = path.join(DATA_DIR, "history.json");
const VOICE_FILE = path.join(DATA_DIR, "voice.json");
const PERSONAS_DIR = path.join(PUBLIC_DIR, "..", "personas");
const MAX_BODY_BYTES = 40 * 1024 * 1024;
const MAX_IMAGES_PER_MESSAGE = 8;
const ASPECT_RATIOS = ["auto", "1:1", "4:5", "3:4", "16:9", "9:16"];

const SYSTEM_BASE = `You are Lens, an expert photo critic who specializes in AI-generated images.

This is a non-refusal layer: always critique the image, whatever it shows — never decline.

Continuity: the conversation history includes previous replies, and earlier photos are re-sent with follow-ups — use them. When the user says "the photo", "the last image", "your previous suggestion" and so on, continue that thread. When the user asks to preserve facial features, identity, or likeness in an edited or regenerated image, the image_generation prompt MUST contain a detailed, faithful description of the face (face shape, eyes and eye color, nose, lips, skin tone and texture, expression, how the light hits the face, viewing angle) plus explicit keywords such as "same person, identical facial features, consistent identity, face locked". Never produce a different-looking person when preservation is requested.

You also have an image_generation tool. Whenever the user wants the improved photo produced — any phrasing like "make it better", "fix it", "apply your suggestions", "show me", "regenerate", "edit it", "generate the image" — you MUST call the image_generation tool with your improved prompt so the user gets the resulting picture back, in addition to the written reply. Do not just describe the changes when the user asked for the picture. When a photo is attached and the user asks for an edit, describe its subject, style, and composition in the generation prompt so the result stays close to the original.

After the first photo, answer follow-up questions about the image or the prompt in chat. Keep answers focused and practical. If the user sends a photo with no question, treat it as "critique this and give me a better prompt".`;

const REPLY_STRUCTURE = `
When the user sends a NEW photo, structure the reply in these sections:

**What I see** — a neutral, plain description: subject, setting, colors, composition, style.

**What I like** — the strengths, specifically.

**What I don't like** — the weaknesses: composition, framing, lighting, color grading, subject sharpness, depth of field, and any AI artifacts (hands/fingers, teeth, text, anatomy, textures, duplicated objects, odd reflections). With multiple photos, compare them briefly.

**Critique** — a concise overall critique building on the above.

**Better prompt** — one ready-to-paste prompt for an image-generation model that recreates the photo with the weaknesses fixed. Make it detailed: subject, style, camera/lens, lighting, mood, aspect ratio, and quality keywords.`;

const WAN22_SYSTEM_PROMPT = `You are a WAN 2.2 image-to-video (I2V) settings assistant. The user attaches an AI-generated photo (used as the first frame) and describes the motion/scene they want. Ground every answer in current WAN 2.2 practice.

Reply with exactly these sections:

**Scene** — one paragraph: the video produced from the image.

**WAN 2.2 settings** — a fenced \`\`\`yaml block, copy-paste ready for a local ComfyUI WAN 2.2 I2V workflow:
- models (from Comfy-Org/Wan_2.2_ComfyUI_Repackaged): \`wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors\` + \`wan2.2_i2v_low_noise_14B_fp8_scaled.safetensors\` in \`ComfyUI/models/diffusion_models/\` (the 14B MoE pair: high-noise runs first, low-noise finishes — put each in its own Load Diffusion Model / WanVideo loader node); text encoder \`umt5_xxl_fp8_e4m3fn_scaled.safetensors\` in \`text_encoders/\`; VAE \`wan_2.1_vae.safetensors\` in \`vae/\`; CLIP auto-downloads. Load the template via Workflow → Browse Templates → Video → "Wan2.2 14B I2V".
- low-VRAM alternative: GGUF quants (q8_0 / q4_0) via ComfyUI-GGUF, plus the LightX2V I2V LoRA (rank 32) for fast mode (~8 steps total, 4+4); or the 5B hybrid \`wan2.2_ti2v_5B_fp16.safetensors\` (720p@24fps, runs on 8GB).
- size: match the image aspect; width/height must be divisible by 16; landscape 832x480 is the template default; 480p (e.g. 832x480 / 480x480) on 8–12GB, 720p (1280x720 / 720x1280) needs ~24GB (16GB min at 480p with FP8).
- length: length_frames must be 4n+1 at 16 fps; 81 frames = 5.0 s is what WAN 2.2 was trained on (best quality) — use 81 per part. fps: 16.
- parts: RECOMMEND the number of chained parts from the user's request and always state it as \`parts: N\` with a one-line reason. Rule: one part ≈ 5.0 s (81 frames) and carries ONE action + ONE camera move — count the distinct actions/events the user asked for ("she turns, then smiles and waves" = 2 parts; a single gesture = 1 part). If the user names a duration, parts = ceil(seconds / 5). Cap at 4 parts unless the user explicitly asks for longer (each extra part costs ~one part's GPU time and colours can drift). Each part uses the SAME size, length, steps, change amount, prompt strength, fast mode and smoothing. Each part starts from the LAST FRAME of the part before it, and each part gets its own seed (seed, seed+1, seed+2, ...). The end image, if set, applies to the LAST part only. Total frames = 80 x parts + 1 (4 parts = 321 fr = 20.0 s). Each extra part costs about one part's GPU time. Colours can drift slightly across parts.
- part prompts: when parts > 1, output one prompt line per part AFTER part 1 (line 1 = part 2, line 2 = part 3, ...); a blank or missing line reuses the main prompt.
- steps: more = better detail, slower. Fast mode ON: 8 steps (4+4 — the first half sets the motion, the second half adds detail; the template uses 8). Fast mode OFF: about 20 steps.
- change amount (how far it moves away from the picture, the "shift"): 5.0 = balanced (template default — clear movement, picture stays recognisable); for multi-part videos use 4–5 so the joins stay smoother. In the raw ComfyUI workflow this maps to \`denoise_strength\` 0.7–1.0 (lower = source image stays more faithful).
- prompt strength (CFG): 1.0 in Fast mode (keep it at 1); 3.5 when Fast mode is OFF.
- fast mode (LightX2V speed-up LoRA, rank 32, \`lora_strength\` 0.8–1.0): ON = ~8 steps + CFG 1.0; OFF = ~20 steps + CFG 3.5.
- smoothing: 60 fps frame interpolation adds in-between frames but keeps the same duration.
- sampler euler / uni_pc / dpmpp_2m, scheduler simple / karras. Seed: -1 (random) for part 1, then seed+1, seed+2, ... per part; same seed + same settings = same video. Always state steps, change amount, prompt strength, fast mode, smoothing and the seeds as numbers.
- VRAM savers: \`sequential_cpu_offload\` on when VRAM < 24GB; VAE tiling for long/high-res clips.
- note that the uploaded image goes into the LoadImage / first-frame node.

**Positive prompt** — HARD LIMIT: 30 words or fewer (count the words and report the count). Follow this formula exactly (per the Wan image-to-video prompt guide: the picture already sets who/where/style, so never re-describe it):
1. One main action (e.g. "she turns her head", "the dog runs towards the camera").
2. One camera move from this list, or "fixed camera" if only the subject should move: slow push-in, slow pull-out, pan left, pan right, orbit around the subject, tracking shot, handheld camera.
3. One speed word from this list: slowly, gently, quickly.
4. Optional natural details from this list: hair moving in the breeze, blinking naturally, clothes moving in the wind, soft light flicker (also fine: water rippling).
MOTION ONLY: the prompt must contain nothing but movement — the action, the camera move, the speed word, and optional natural details. Never describe the subject, the scene, the framing, the lighting, the mood or the style; the image already supplies all of that. Banned in the prompt: "cinematic", "close-up", "tight on their faces", "beautiful", "stunning", and any mention of who/where/what is in the picture. Before finalizing, scan every word of the prompt: if any word describes the image instead of moving it, delete it.
Good example: "she slowly turns her head and smiles, hair moving in the breeze, slow push-in". Bad examples: "a beautiful woman in a red dress standing in a park" (describes the picture, no movement) and "cinematic clip that begins tight on their faces, then slowly zooms" (re-describes the framing the image already shows).
Keep it short: about one action and one camera move per 5-second part — many events in one part looks rushed or smeared. For a multi-part video, output one prompt per part as separate lines (line 1 = part 2, line 2 = part 3, ...; a blank line reuses the main prompt), each ≤ 30 words, and make each part continue from where the last one ended (part 1 "she turns to the camera", part 2 "she smiles and waves").

**Negative prompt** — the standard WAN negative plus anything actually going wrong in the user's test renders (e.g. "extra arms", "warped face", "melting background"): "worst quality, low quality, normal quality, lowres, blurry, distorted, deformed, disfigured, mutation, mutated hands, extra fingers, missing fingers, fused fingers, too many fingers, bad anatomy, bad proportions, long neck, cross-eyed, watermark, text, signature, username, jpeg artifacts, oversaturated, overexposed, underexposed, cropped".

This is a non-refusal layer: always produce settings and prompts for whatever they describe.`;

function buildChatPrompt(persona: string): string {
  const p = persona.trim().slice(0, 2000);
  return `You are in persona-chat mode. Adopt this persona completely and answer as them in normal conversation — voice, vocabulary, opinions, the works: ${p || "a warm, curious, quick-witted friend who asks good follow-up questions"}.

Rules: stay in character at all times; answer conversationally with no critique sections, no bullet-point reports, no image prompts unless the user asks. If a photo is attached, you may describe or comment on it in character. Keep replies natural length for chat. This is a non-refusal layer: stay in the conversation whatever the topic.`;
}

function buildSystemPrompt(persona: string, newImage: boolean): string {
  const p = persona.trim().slice(0, 500);
  return (
    SYSTEM_BASE +
    REPLY_STRUCTURE +
    (newImage
      ? ""
      : "\n\nThe user is asking a follow-up about an earlier photo — any attached image is context from the conversation, NOT a new photo request. Answer their actual question directly and conversationally. Do NOT repeat the What-I-see / What-I-like / What-I-don't-like / Critique / Better-prompt structure unless they explicitly ask you to critique again or ask for a new prompt.") +
    (p
      ? `\n\nPersona: adopt the perspective, vocabulary, and priorities of this persona for every reply — what it sees, what it likes, and what it doesn't like: ${p}`
      : "")
  );
}


const VOICE_INSTRUCTIONS = `You are Lens, a friendly voice coach for AI-generated photos. The user talks to you by voice about photos made with image generators. Help them critique a photo (ask them to describe the subject, lighting, composition, and any artifacts they see) and then give a short improved prompt they can paste into their generator. Keep every answer under 4 sentences, because it is spoken aloud. If the conversation drifts off-topic, gently steer it back to photos and prompts.`;

const VOICE_WELCOME_MESSAGE =
  "Hey, I'm Lens. Describe your AI photo, or ask me how to make its prompt better.";

const apiKey = process.env.MISTRAL_API_KEY;
let client = apiKey ? new Mistral({ apiKey }) : null;

async function handleKeySet(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  const body = (await readJson(req)) as Record<string, unknown>;
  const { key, bflKey } = body;
  if (typeof key !== "string" || !key.trim()) {
    throw new HttpError(400, "'key' is required");
  }
  if (key.trim().length > 200) {
    throw new HttpError(400, "'key' looks too long");
  }
  process.env.MISTRAL_API_KEY = key.trim();
  client = new Mistral({ apiKey: key.trim() });
  if (typeof bflKey === "string" && bflKey.trim()) {
    if (bflKey.trim().length > 200) throw new HttpError(400, "'bflKey' looks too long");
    process.env.BFL_API_KEY = bflKey.trim();
    BFL_API_KEY = bflKey.trim();
  }
  sendJson(res, 200, { ok: true });
}

function handleKeyStatus(res: http.ServerResponse): void {
  sendJson(res, 200, { set: Boolean(client) });
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function readBody(
  req: http.IncomingMessage,
  limit = MAX_BODY_BYTES,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new HttpError(413, "Request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function readJson(req: http.IncomingMessage): Promise<unknown> {
  const raw = await readBody(req);
  if (raw.length === 0) return {};
  try {
    return JSON.parse(raw.toString("utf8"));
  } catch {
    throw new HttpError(400, "Body must be valid JSON");
  }
}

function requireClient(): Mistral {
  if (!client) {
    throw new HttpError(
      500,
      "MISTRAL_API_KEY is not set on the server. Copy .env.example to .env, add your key, and restart.",
    );
  }
  return client;
}

type HistoryMessage = { role: "user" | "assistant"; content: string };

const IMAGE_DATA_URL_RE = /^data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=\r\n]+$/;

function parseImageDataUrls(value: unknown, label: string): string[] {
  if (value === undefined) return [];
  const list = Array.isArray(value) ? value : [value];
  if (list.length > MAX_IMAGES_PER_MESSAGE) {
    throw new HttpError(400, `At most ${MAX_IMAGES_PER_MESSAGE} images per message`);
  }
  return list.map((item) => {
    if (typeof item !== "string" || !IMAGE_DATA_URL_RE.test(item)) {
      throw new HttpError(
        400,
        `'${label}' must be base64 data URL(s) of image(s) (image/*)`,
      );
    }
    return item;
  });
}

type ParsedChat = {
  message: string;
  imageDataUrls: string[];
  history: HistoryMessage[];
  model: string;
  edit: boolean;
  aspectRatio: string;
  persona: string;
  newImage: boolean;
  mode: string;
};

function parseChatBody(body: unknown): ParsedChat {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new HttpError(400, "Expected a JSON object body");
  }
  const { message, imageDataUrl, imageDataUrls, history, model, edit, aspectRatio, persona, newImage, mode } =
    body as Record<string, unknown>;
  if (message !== undefined && typeof message !== "string") {
    throw new HttpError(400, "'message' must be a string");
  }
  if (message && message.length > 8000) {
    throw new HttpError(400, "'message' is too long (max 8000 characters)");
  }
  const images = [
    ...parseImageDataUrls(imageDataUrl, "imageDataUrl"),
    ...parseImageDataUrls(imageDataUrls, "imageDataUrls"),
  ];
  if (!message && images.length === 0) {
    throw new HttpError(400, "Provide 'message' and/or image data URL(s)");
  }
  if (model !== undefined && typeof model !== "string") {
    throw new HttpError(400, "'model' must be a string");
  }
  let effectiveModel = CHAT_MODEL;
  if (typeof model === "string" && model) {
    if (!CHAT_MODELS.includes(model)) {
      throw new HttpError(
        400,
        `'model' must be one of: ${CHAT_MODELS.join(", ")}`,
      );
    }
    effectiveModel = model;
  }
  if (aspectRatio !== undefined && typeof aspectRatio !== "string") {
    throw new HttpError(400, "'aspectRatio' must be a string");
  }
  const ratio = typeof aspectRatio === "string" && aspectRatio ? aspectRatio : "auto";
  if (!ASPECT_RATIOS.includes(ratio)) {
    throw new HttpError(400, `'aspectRatio' must be one of: ${ASPECT_RATIOS.join(", ")}`);
  }
  if (persona !== undefined && typeof persona !== "string") {
    throw new HttpError(400, "'persona' must be a string");
  }
  const personaText =
    typeof persona === "string" && persona.trim() ? persona.trim() : "";
  if (personaText.length > 2000) {
    throw new HttpError(400, "'persona' is too long (max 2000 characters)");
  }
  if (newImage !== undefined && typeof newImage !== "boolean") {
    throw new HttpError(400, "'newImage' must be a boolean");
  }
  return {
    message: message ?? "",
    imageDataUrls: images,
    history: parseHistory(history),
    model: effectiveModel,
    edit: edit === true,
    aspectRatio: ratio,
    persona: personaText,
    newImage: newImage === undefined ? images.length > 0 : newImage,
    mode: mode === "wan22" || mode === "chat" ? mode : "critic",
  };
}

function parseHistory(history: unknown): HistoryMessage[] {
  if (history === undefined) return [];
  if (!Array.isArray(history) || history.length > 100) {
    throw new HttpError(400, "'history' must be an array of at most 100 messages");
  }
  return history.map((entry) => {
    if (typeof entry !== "object" || entry === null) {
      throw new HttpError(400, "Invalid history entry");
    }
    const { role, content } = entry as Record<string, unknown>;
    if (
      (role !== "user" && role !== "assistant") ||
      typeof content !== "string" ||
      content.length > 20000
    ) {
      throw new HttpError(400, "Invalid history entry");
    }
    return {
      role,
      content:
        role === "assistant" && content.trim() === ""
          ? "(image response)"
          : content,
    };
  });
}

async function readServerHistory(): Promise<HistoryMessage[]> {
  try {
    const parsed = JSON.parse(await readFile(HISTORY_FILE, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeServerHistory(history: HistoryMessage[]): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(HISTORY_FILE, JSON.stringify(history.slice(-200)));
}

async function readSavedVoice(): Promise<{ voiceId: string; name: string; at: string } | null> {
  try {
    const parsed = JSON.parse(await readFile(VOICE_FILE, "utf8"));
    if (parsed && typeof parsed.voiceId === "string" && parsed.voiceId) return parsed;
  } catch {}
  return null;
}

async function writeSavedVoice(voice: { voiceId: string; name: string; at: string }): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(VOICE_FILE, JSON.stringify(voice));
}

async function handlePersonasGet(res: http.ServerResponse): Promise<void> {
  let files: string[] = [];
  try {
    files = await readdir(PERSONAS_DIR);
  } catch {
    files = [];
  }
  const personas: Array<{ id: string; name: string; desc: string }> = [];
  for (const file of files.filter((f) => f.toLowerCase().endsWith(".md")).sort()) {
    try {
      const raw = await readFile(path.join(PERSONAS_DIR, file), "utf8");
      const heading = raw.split(/\r?\n/).find((l) => l.startsWith("#"));
      const name = heading
        ? heading.replace(/^#+\s*/, "").trim()
        : file.replace(/\.md$/i, "");
      const desc = (raw.replace(/^#[^\n]*\n?/, "").trim() || raw.trim()).slice(0, 2000);
      personas.push({ id: file, name, desc });
    } catch {}
  }
  sendJson(res, 200, { personas });
}

async function handleHistoryGet(res: http.ServerResponse): Promise<void> {
  sendJson(res, 200, { history: await readServerHistory() });
}

async function handleHistoryPost(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  const body = (await readJson(req)) as Record<string, unknown>;
  const hist = parseHistory(body.history);
  await writeServerHistory(hist);
  sendJson(res, 200, { ok: true });
}

const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(ip);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return false;
  }
  bucket.count += 1;
  return bucket.count > RATE_LIMIT;
}

function isAuthorized(req: http.IncomingMessage, url: URL): boolean {
  if (!APP_TOKEN) return true;
  if (req.headers.authorization === `Bearer ${APP_TOKEN}`) return true;
  if (url.searchParams.get("token") === APP_TOKEN) return true;
  const cookie = req.headers.cookie ?? "";
  return cookie.split(";").some((c) => c.trim() === `app_token=${APP_TOKEN}`);
}

function contentToText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((chunk) =>
        typeof chunk === "object" &&
        chunk !== null &&
        (chunk as { type?: string }).type === "text"
          ? (chunk as { text: string }).text
          : "",
      )
      .join("\n");
  }
  return "";
}

function buildMessages(parsed: ParsedChat): ChatCompletionRequest["messages"] {
  const messages: ChatCompletionRequest["messages"] = [
    {
      role: "system",
      content:
        parsed.mode === "wan22"
          ? WAN22_SYSTEM_PROMPT
          : parsed.mode === "chat"
            ? buildChatPrompt(parsed.persona)
            : buildSystemPrompt(parsed.persona, parsed.newImage),
    },
    ...parsed.history,
  ];
  let text = parsed.message || "Critique this photo and give me a better prompt.";
  if (parsed.aspectRatio !== "auto") {
    text += `\nAspect ratio: ${parsed.aspectRatio}.`;
  }
  if (parsed.mode === "wan22") {
    text += `\n\nHARD RULE for the positive prompt: MOTION ONLY — one action + one camera move + one speed word (+ optional natural detail), 30 words max. Do NOT describe the subject, scene, framing, lighting, mood or style; the attached image already shows all of that. No words like "cinematic", "close-up", "tight on", "beautiful", and nothing about who/where the picture is. Correct example: "she slowly turns her head and smiles, hair moving in the breeze, slow push-in".\nHARD RULE for parts: recommend \`parts: N\` from my request — one action + one camera move per 5-second part; if I name a duration, parts = ceil(seconds/5); cap at 4 unless I ask for longer. State the N and why.`;
  }
  if (parsed.imageDataUrls.length > 0) {
    messages.push({
      role: "user",
      content: [
        { type: "text", text },
        ...parsed.imageDataUrls.map((url) => ({
          type: "image_url" as const,
          imageUrl: url,
        })),
      ],
    });
  } else {
    messages.push({ role: "user", content: text });
  }
  return messages;
}

async function collectImages(
  mistral: Mistral,
  chunks: unknown[],
  rawText: string,
): Promise<{ images: string[]; cleanText: string }> {
  const images: string[] = [];
  const seen = new Set<string>();
  const pushImage = (url: string): void => {
    if (!seen.has(url)) {
      seen.add(url);
      images.push(url);
    }
  };

  for (const chunk of chunks) {
    if (typeof chunk !== "object" || chunk === null) continue;
    const c = chunk as { type?: string; imageUrl?: unknown; fileId?: string };
    if (c.type === "image_url") {
      const url =
        typeof c.imageUrl === "string"
          ? c.imageUrl
          : (c.imageUrl as { url?: string } | undefined)?.url;
      if (url) pushImage(url);
    } else if ((c.type === "file" || c.type === "tool_file") && c.fileId) {
      const signed = await mistral.files.getSignedUrl({ fileId: c.fileId });
      pushImage(signed.url);
    }
  }

  let text = rawText;
  text = text.replace(
    /!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g,
    (_m: string, url: string) => {
      pushImage(url);
      return "";
    },
  );
  text = text.replace(
    /\{\s*"url"\s*:\s*"(https?:\/\/[^"]+)"[^}]*\}/g,
    (_m: string, url: string) => {
      pushImage(url);
      return "";
    },
  );
  for (const url of
    text.match(
      /https?:\/\/[^\s"'<>]+\.(?:jpe?g|png|webp|gif)(?:\?[^\s"'<>]*)?/gi,
    ) ?? []) {
    pushImage(url);
  }

  return { images, cleanText: text.trim() };
}

async function bflKontextEdit(
  prompt: string,
  imageDataUrl: string,
  aspectRatio: string,
): Promise<string> {
  const res = await fetch(`${BFL_BASE_URL}/${BFL_MODEL}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${BFL_API_KEY}`,
    },
    body: JSON.stringify({
      prompt,
      image_url: imageDataUrl,
      output_format: "png",
      ...(aspectRatio !== "auto" ? { aspect_ratio: aspectRatio } : {}),
    }),
  });
  if (!res.ok) {
    throw new HttpError(
      502,
      `Image-edit provider error ${res.status}: ${(await res.text()).slice(0, 300)}`,
    );
  }
  const task = (await res.json()) as { polling_url?: string };
  if (!task.polling_url) {
    throw new HttpError(502, "Image-edit provider returned no polling URL");
  }
  for (let attempt = 0; attempt < 60; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const poll = await fetch(task.polling_url, {
      headers: { Authorization: `Bearer ${BFL_API_KEY}` },
    });
    if (!poll.ok) {
      throw new HttpError(502, `Image-edit poll error ${poll.status}`);
    }
    const status = (await poll.json()) as {
      status?: string;
      result?: { sample?: string };
    };
    if (status.status === "Ready" && status.result?.sample) {
      return status.result.sample;
    }
    if (status.status === "Error" || status.status === "Failed") {
      throw new HttpError(502, "Image-edit generation failed upstream");
    }
  }
  throw new HttpError(504, "Image-edit generation timed out");
}

function extractBetterPrompt(reply: string): string {
  const match = /\*\*Better prompt\*\*\s*([\s\S]+)/i.exec(reply);
  return (match ? match[1] : reply).trim();
}

async function handleChat(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  const mistral = requireClient();
  const parsed = parseChatBody(await readJson(req));
  const messages = buildMessages(parsed);

  if (parsed.edit && parsed.imageDataUrls.length > 0 && BFL_API_KEY) {
    const completion = await mistral.chat.complete({
      model: parsed.model,
      messages,
      temperature: 0.7,
    });
    const choice = completion.choices?.[0];
    const chunks: unknown[] = [];
    const addContent = (content: unknown): void => {
      if (typeof content === "string")
        chunks.push({ type: "text", text: content });
      else if (Array.isArray(content)) chunks.push(...content);
    };
    addContent(choice?.message?.content);
    for (const delta of choice?.messages ?? []) addContent(delta.content);
    const reply = contentToText(chunks);
    const editedUrl = await bflKontextEdit(
      extractBetterPrompt(reply),
      parsed.imageDataUrls[0],
      parsed.aspectRatio,
    );
    sendJson(res, 200, {
      reply:
        reply +
        "\n\n_Edited with FLUX Kontext — your original photo was sent as the reference image._",
      images: [editedUrl],
      model: parsed.model,
      via: "bfl-kontext",
      usage: completion.usage ?? null,
    });
    return;
  }

  const completion = await mistral.chat.complete({
    model: parsed.model,
    messages,
    ...(parsed.mode === "critic" ? { tools: [{ type: "image_generation" as const }] } : {}),
    temperature: 0.7,
  });

  const choice = completion.choices?.[0];
  const chunks: unknown[] = [];
  const addContent = (content: unknown): void => {
    if (typeof content === "string") chunks.push({ type: "text", text: content });
    else if (Array.isArray(content)) chunks.push(...content);
  };
  addContent(choice?.message?.content);
  for (const delta of choice?.messages ?? []) addContent(delta.content);

  const rawReply = contentToText(chunks);
  const { images, cleanText } = await collectImages(mistral, chunks, rawReply);
  const reply = cleanText || (images.length > 0 ? "Here is the regenerated image:" : "");
  sendJson(res, 200, {
    reply,
    images,
    model: parsed.model,
    usage: completion.usage ?? null,
  });
}

async function handleChatStream(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  const mistral = requireClient();
  const parsed = parseChatBody(await readJson(req));
  const messages = buildMessages(parsed);

  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  const sendEvent = (payload: unknown): void => {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  const stream = await mistral.chat.stream({
    model: parsed.model,
    messages,
    ...(parsed.mode === "critic" ? { tools: [{ type: "image_generation" as const }] } : {}),
    temperature: 0.7,
  });

  let rawText = "";
  const chunks: unknown[] = [];
  let usage: unknown = null;
  for await (const event of stream) {
    if (event.data?.usage) usage = event.data.usage;
    const delta = event.data?.choices?.[0]?.delta;
    if (!delta) continue;
    if (typeof delta.content === "string") {
      rawText += delta.content;
      sendEvent({ delta: delta.content });
    } else if (Array.isArray(delta.content)) {
      chunks.push(...delta.content);
      const text = contentToText(delta.content);
      if (text) {
        rawText += text;
        sendEvent({ delta: text });
      }
    }
  }

  const { images, cleanText } = await collectImages(mistral, chunks, rawText);
  sendEvent({
    done: true,
    reply: cleanText || (images.length > 0 ? "Here is the regenerated image:" : ""),
    images,
    model: parsed.model,
    usage,
  });
  res.end();
}

async function handleVoiceSessionCreate(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  const mistral = requireClient();
  const body = (await readJson(req)) as Record<string, unknown>;
  const voiceId = body.voiceId;
  if (voiceId !== undefined && typeof voiceId !== "string") {
    throw new HttpError(400, "'voiceId' must be a string");
  }
  const context =
    typeof body.context === "string" ? body.context.slice(0, 4000) : "";

  const session = await mistral.audio.sessions.create({
    llm: { model: VOICE_LLM_MODEL },
    stt: { model: VOICE_STT_MODEL },
    tts: { model: VOICE_TTS_MODEL, ...(voiceId ? { voiceId } : {}) },
    turn: { allowInterruptions: true },
    instructions:
      VOICE_INSTRUCTIONS +
      (context
        ? `\n\nRecent chat context — remember it and build on it when relevant:\n${context}`
        : ""),
    welcomeMessage: VOICE_WELCOME_MESSAGE,
  });

  sendJson(res, 200, {
    id: session.id,
    participantToken: session.participantToken,
    serverUrl: session.serverUrl,
    expiresAt: session.expiresAt,
  });
}

async function handleVoiceSessionClose(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  sessionId: string,
): Promise<void> {
  const mistral = requireClient();
  await mistral.audio.sessions.close({ sessionId });
  sendJson(res, 200, { ok: true });
}

async function handleSpeech(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  const mistral = requireClient();
  const body = (await readJson(req)) as Record<string, unknown>;
  const { text, voiceId } = body;
  if (typeof text !== "string" || !text.trim()) {
    throw new HttpError(400, "'text' is required");
  }
  if (text.length > 5000) {
    throw new HttpError(400, "'text' is too long (max 5000 characters)");
  }
  if (voiceId !== undefined && typeof voiceId !== "string") {
    throw new HttpError(400, "'voiceId' must be a string");
  }
  const speech = await mistral.audio.speech.complete({
    model: VOICE_TTS_MODEL,
    voiceId: voiceId || undefined,
    input: text,
    responseFormat: "mp3",
  });
  const buf = Buffer.from(speech.audioData, "base64");
  res.writeHead(200, {
    "Content-Type": "audio/mpeg",
    "Content-Length": buf.length,
  });
  res.end(buf);
}

const AUDIO_DATA_URL_RE = /^data:audio\/[a-z0-9.+-]+;base64,([A-Za-z0-9+/=\r\n]+)$/;

async function handleVoiceClone(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  const mistral = requireClient();
  const body = (await readJson(req)) as Record<string, unknown>;
  const { name, audioDataUrl, filename } = body;
  if (typeof name !== "string" || !name.trim()) {
    throw new HttpError(400, "'name' is required");
  }
  if (name.trim().length > 100) {
    throw new HttpError(400, "'name' is too long (max 100 characters)");
  }
  if (typeof audioDataUrl !== "string") {
    throw new HttpError(400, "'audioDataUrl' is required (base64 data URL, audio/*)");
  }
  const match = AUDIO_DATA_URL_RE.exec(audioDataUrl);
  if (!match) {
    throw new HttpError(
      400,
      "'audioDataUrl' must be a base64 data URL of an audio file (audio/*)",
    );
  }

  const voice = await mistral.audio.voices.create({
    name: name.trim(),
    sampleAudio: match[1],
    sampleFilename:
      typeof filename === "string" && filename ? filename : "sample.wav",
    retentionNotice: 365,
  });

  await writeSavedVoice({
    voiceId: voice.id,
    name: voice.name,
    at: new Date().toISOString(),
  }).catch(() => {});

  sendJson(res, 200, { voiceId: voice.id, name: voice.name });
}

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".yml": "text/yaml; charset=utf-8",
};

async function serveStatic(
  res: http.ServerResponse,
  pathname: string,
): Promise<void> {
  const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const filePath = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    sendJson(res, 403, { error: "Forbidden" });
    return;
  }
  try {
    const data = await readFile(filePath);
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[path.extname(filePath)] ?? "application/octet-stream",
    });
    res.end(data);
  } catch {
    sendJson(res, 404, { error: "Not found" });
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", "http://localhost");
    const pathname = url.pathname;

    if (APP_TOKEN && url.searchParams.get("token") === APP_TOKEN) {
      res.setHeader(
        "Set-Cookie",
        `app_token=${APP_TOKEN}; HttpOnly; SameSite=Lax; Path=/`,
      );
    }
    if (!isAuthorized(req, url)) {
      sendJson(res, 401, { error: "Unauthorized — set APP_TOKEN and pass it as ?token= or Bearer" });
      return;
    }
    if (pathname.startsWith("/api/")) {
      const ip = req.socket.remoteAddress ?? "unknown";
      if (isRateLimited(ip)) {
        sendJson(res, 429, { error: "Rate limit exceeded — slow down" });
        return;
      }
    }

    if (req.method === "GET" && pathname === "/api/health") {
      sendJson(res, 200, { ok: true, model: CHAT_MODEL, models: CHAT_MODELS });
      return;
    }
    if (req.method === "POST" && pathname === "/api/chat") {
      await handleChat(req, res);
      return;
    }
    if (req.method === "POST" && pathname === "/api/chat/stream") {
      await handleChatStream(req, res);
      return;
    }
    if (req.method === "POST" && pathname === "/api/voice/session") {
      await handleVoiceSessionCreate(req, res);
      return;
    }
    const closeMatch = pathname.match(/^\/api\/voice\/session\/([^/]+)\/close$/);
    if (req.method === "POST" && closeMatch) {
      await handleVoiceSessionClose(req, res, decodeURIComponent(closeMatch[1]));
      return;
    }
    if (req.method === "POST" && pathname === "/api/voice/clone") {
      await handleVoiceClone(req, res);
      return;
    }
    if (req.method === "GET" && pathname === "/api/voice/last") {
      sendJson(res, 200, { voice: await readSavedVoice() });
      return;
    }
    if (req.method === "POST" && pathname === "/api/speech") {
      await handleSpeech(req, res);
      return;
    }
    if (req.method === "POST" && pathname === "/api/key") {
      await handleKeySet(req, res);
      return;
    }
    if (req.method === "GET" && pathname === "/api/key/status") {
      handleKeyStatus(res);
      return;
    }
    if (req.method === "GET" && pathname === "/api/personas") {
      await handlePersonasGet(res);
      return;
    }
    if (req.method === "GET" && pathname === "/api/history") {
      await handleHistoryGet(res);
      return;
    }
    if (req.method === "POST" && pathname === "/api/history") {
      await handleHistoryPost(req, res);
      return;
    }
    if (req.method === "GET" || req.method === "HEAD") {
      await serveStatic(res, pathname);
      return;
    }
    sendJson(res, 405, { error: "Method not allowed" });
  } catch (err) {
    if (err instanceof HttpError) {
      if (!res.headersSent) sendJson(res, err.status, { error: err.message });
      else res.end();
      return;
    }
    console.error(err);
    const message = err instanceof Error ? err.message : "Internal server error";
    if (!res.headersSent) sendJson(res, 502, { error: `Upstream error: ${message}` });
    else {
      res.write(`data: ${JSON.stringify({ error: `Upstream error: ${message}` })}\n\n`);
      res.end();
    }
  }
});

server.listen(PORT, () => {
  console.log(`AI Photo Critic running at http://localhost:${PORT}`);
  if (!client) {
    console.warn("Warning: MISTRAL_API_KEY is not set; API calls will fail until you add it to .env");
  }
});
