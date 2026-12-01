# AI Photo Critic

A minimal web app that critiques AI-generated photos and writes a better
image-generation prompt for them. It calls the Mistral API with the official
TypeScript SDK (`@mistralai/mistralai`), keeps `MISTRAL_API_KEY` on the server
only, and also lets you start a live voice call with a voice agent — optionally
using a voice you cloned from your own audio file.

## Features

- **Photo critique chat** — upload a photo (PNG/JPEG/WebP/GIF) and get a
  critique plus a ready-to-paste improved prompt. Follow-up questions work too.
  The critique layer never refuses: it always critiques the image you send.
- **Pictures back** — ask the agent to edit/regenerate the photo ("apply your
  suggestions", "show me the better version") and it calls Mistral's built-in
  `image_generation` tool (FLUX); the generated image is sent back and rendered
  in the chat.
- **Voice agent call** — a realtime voice session (mic + speaker in the
  browser) powered by `client.audio.sessions` over LiveKit. Transcripts show up
  in the chat. Uses `mistral-small-latest` (LLM), `voxtral-mini-transcribe-realtime-3`
  (STT) and `voxtral-mini-tts-3` (TTS).
- **Voice cloning** — upload any audio file; the server calls
  `client.audio.voices.create` with the base64 sample and the resulting
  `voiceId` is used as the TTS voice for subsequent calls.

Chat model: `mistral-small-latest`.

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

## How it works

- `src/server.ts` — dependency-free Node HTTP server (TypeScript). Serves the
  static UI and three JSON endpoints:
  - `POST /api/chat` — `{ message, imageDataUrl?, history? }` →
    `{ reply, images? }`. The photo travels as a base64 data URL, so no
    multipart parsing is needed. `images` contains generated pictures (signed
    URLs) when the model used the `image_generation` tool.
  - `POST /api/voice/session` — `{ voiceId? }` → creates a voice-agent session
    via the SDK and returns only `{ id, participantToken, serverUrl, expiresAt }`.
    The API key never reaches the browser.
  - `POST /api/voice/session/:id/close` — ends a voice session.
  - `POST /api/voice/clone` — `{ name, audioDataUrl, filename }` →
    `{ voiceId, name }` via `client.audio.voices.create`.
- `public/` — vanilla HTML/CSS/JS chat UI. `public/voice.js` uses the SDK's
  browser voice-agent module (`@mistralai/mistralai/extra/voice-agents/browser`
  + `livekit-client`) and is bundled to `public/voice.bundle.js` with esbuild.

## Environment variables

| Variable           | Required | Description                          |
| ------------------ | -------- | ------------------------------------ |
| `MISTRAL_API_KEY`  | yes      | Your Mistral API key (server-side only, via `.env`) |
| `PORT`             | no       | Server port (default `3000`)         |
