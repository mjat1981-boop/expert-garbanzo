# AI Photo Critic

A minimal web app that critiques AI-generated photos and writes a better
image-generation prompt for them. It calls the Mistral API with the official
TypeScript SDK (`@mistralai/mistralai`), keeps `MISTRAL_API_KEY` on the server
only, and also lets you start a live voice call with a voice agent — optionally
using a voice you cloned from your own audio file.

## Features

- **Photo critique chat** — upload one or more photos (any `image/*`) and get
  structured sections — **What I see / What I like / What I don't like /
  Critique / Better prompt** — with one-click quick-asks for each. Replies
  stream in live (SSE via `client.chat.stream`). Pick a **persona** (preset
  critic or your own custom description) and every reply is written from that
  perspective. The critique layer never refuses: it always critiques the image
  you send. Personas also load from Markdown files: drop `.md` files into
  `personas/` (first `# heading` = name, body = persona) and they appear in
  the dropdown under "📄 from personas/*.md" (`GET /api/personas` reads the
  folder live; an example ships in `personas/Street Photographer.md`).
- **Pictures back** — ask the agent to edit/regenerate the photo ("show me the
  improved version") and it calls Mistral's built-in `image_generation` tool;
  generated images render inline with a download button.
- **True image-to-image editing** — tick "✏️ Edit original": your actual photo
  is sent to FLUX Kontext (`api.blackforestlabs.ai`) with the improved prompt,
  so faces/structure are preserved pixel-wise. Requires `BFL_API_KEY` (a Black
  Forest Labs key, separate from Mistral) in `.env`; without it the app falls
  back to prompt-based generation via Mistral's tool.
- **Model picker** — choose the chat model in the UI (server-side whitelist).
- **Saved prompts** — one click on an assistant reply stores its "Better
  prompt" section in `localStorage`, with copy buttons.
- **History & continuity** — chat history persists across reloads
  (`localStorage`); the last uploaded photo is re-sent with text follow-ups so
  the model can keep referring to it, and the voice agent receives the recent
  chat as context so it remembers previous responses. When you ask to preserve
  facial features/identity in a regenerated image, the generation prompt gets a
  detailed face description plus identity-lock keywords.
- **Speak replies aloud** — 🔊 button on every assistant message, or the
  "🔊 Speak replies" toggle to read each reply automatically. Uses
  `client.audio.speech` (`voxtral-mini-tts-3`) with your cloned `voiceId` when
  one exists, so replies come out in the voice you cloned.
- **Voice agent call** — a realtime voice session (mic + speaker in the
  browser) powered by `client.audio.sessions` over LiveKit, with live
  transcripts, a replay button for the agent's last words, and STT/TTS model
  selection via env vars.
- **Voice cloning** — upload any audio file; the server calls
  `client.audio.voices.create` with the base64 sample (auto-trimmed to 20s,
  kept for 365 days) and the resulting `voiceId` is used as the TTS voice for
  subsequent calls.
- **UX** — light/dark theme, toasts, keyboard shortcuts (`/` focus, Ctrl+K new
  chat), New chat button, original-vs-edited comparison slider, stop-audio
  button, removable photo previews, and a 🔑 API-key box in the header: paste
  the key once and it's POSTed to your server, which holds it in memory
  (`POST /api/key`, status via `GET /api/key/status`); the browser keeps it
  only in `sessionStorage` to re-apply after reloads. `.env` still works and
  is overridden by the box for the running process.
- **AI-photo extras** — extracts the embedded generation prompt from PNG
  metadata (`parameters`/`prompt` chunks) into a clickable chip; numbered
  alternative prompts become one-click "Option N" generate chips; aspect-ratio
  control for generations/edits.
- **Voice call extras** — push-to-talk (hold 🎤), output mute, emotion tags
  for spoken replies, and the call transcript is saved into chat history on
  hang-up.
- **Platform** — server-side history in `data/history.json` (synced via
  `/api/history`), optional `APP_TOKEN` auth (Bearer or `?token=`, cookie for
  the page), per-IP rate limiting, session token counter (🪙), Dockerfile +
  `docker compose up`.

## Setup

Requires Node.js 22 or newer.

```bash
npm install
cp .env.example .env   # then put your MISTRAL_API_KEY=... in .env
```

## Run locally

```bash
npm run dev            # bundles the browser voice client, then starts the
                       # server with auto-reload at http://localhost:3000
```

Open http://localhost:3000 (a secure context — localhost counts — is required
for microphone access).

Production-style run:

```bash
npm run build          # tsc -> dist/ + esbuild -> public/voice.bundle.js
npm start              # serves on PORT (default 3000)
```

If you edit `public/voice.js`, re-run `npm run bundle`.

## Docker

```bash
docker compose up --build    # http://localhost:3000, reads .env, persists data/ locally
```

## How it works

- `src/server.ts` — dependency-free Node HTTP server (TypeScript). Serves the
  static UI and these endpoints:
  - `POST /api/chat` — `{ message, imageDataUrl?/imageDataUrls?, history?, model? }`
    → `{ reply, images?, model }`.
  - `POST /api/chat/stream` — same body, SSE stream of `{ delta }` events and a
    final `{ done, reply, images, model }` event.
  - `POST /api/voice/session` — `{ voiceId? }` → creates a voice-agent session
    via the SDK and returns only `{ id, participantToken, serverUrl, expiresAt }`.
    The API key never reaches the browser.
  - `POST /api/voice/session/:id/close` — ends a voice session.
  - `POST /api/voice/clone` — `{ name, audioDataUrl, filename }` →
    `{ voiceId, name }` via `client.audio.voices.create`; the voiceId is also
    persisted to `data/voice.json` so it survives restarts.
  - `GET /api/voice/last` — `{ voice: { voiceId, name, at } | null }`, the last
    cloned voice (used automatically for voice calls and 🔊 TTS).
  - `POST /api/speech` — `{ text, voiceId? }` → `audio/mpeg` bytes via
    `client.audio.speech.complete`.
  - `GET /api/personas` — lists `personas/*.md` files as `{ id, name, desc }`.
  - `POST /api/key` — `{ key, bflKey? }` sets the API keys in server memory.
  - `GET /api/key/status` — `{ set: boolean }` (never returns the key).
- `public/` — vanilla HTML/CSS/JS chat UI. `public/voice.js` uses the SDK's
  browser voice-agent module (`@mistralai/mistralai/extra/voice-agents/browser`
  + `livekit-client`) and is bundled to `public/voice.bundle.js` with esbuild.
- `.github/workflows/ci.yml` — runs `npm ci && npm run build` on PRs to `main`.

## Environment variables

| Variable           | Required | Description                                                        |
| ------------------ | -------- | ------------------------------------------------------------------ |
| `MISTRAL_API_KEY`  | yes      | Your Mistral API key (server-side only, via `.env`)                 |
| `PORT`             | no       | Server port (default `3000`)                                        |
| `CHAT_MODEL`       | no       | Default chat model (default `mistral-small-latest`)                 |
| `CHAT_MODELS`      | no       | Comma-separated whitelist for the UI model picker                    |
| `VOICE_LLM_MODEL`  | no       | Voice agent LLM (default `mistral-small-latest`)                    |
| `VOICE_STT_MODEL`  | no       | Voice STT model (default `voxtral-mini-transcribe-realtime-3`)      |
| `VOICE_TTS_MODEL`  | no       | Voice TTS model (default `voxtral-mini-tts-3`)                      |
| `BFL_API_KEY`      | no       | Black Forest Labs key; enables the "Edit original" img2img toggle   |
| `BFL_MODEL`        | no       | BFL model (default `flux-kontext-pro`)                              |
| `APP_TOKEN`        | no       | If set, all routes require this token (Bearer header or `?token=`)   |
| `RATE_LIMIT`       | no       | Max API requests per IP per minute (default `60`)                   |
