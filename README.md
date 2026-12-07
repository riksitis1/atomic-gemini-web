# Gemini Local — Web UI for Your PC's Local AI on Render

A Gemini-inspired browser chat interface designed to be deployed on **Render** and securely connected to your PC's local **llama.cpp** server (`Huihui-Qwen3.6-35B-A3B-Claude-4.7-Opus-abliterated.i1-IQ4_XS.gguf`).

## How It Works

1. **`start-local-ai.bat`** launches `llama-server.exe` on `http://127.0.0.1:1337/v1` (with CUDA + RAM hybrid fit) and starts **Cloudflare Tunnel (`cloudflared`)** in a separate window.
2. **Render Web Service** hosts this Express + React app behind a passcode login gate and proxies streaming chat requests to your Cloudflare Tunnel URL.

---

## Step 1: Start Your Local AI + Tunnel (on your PC)

1. Close Atomic Chat (if open) so port `1337` is free.
2. Double-click **`start-local-ai.bat`** (or run `.\start-local-ai.ps1` in PowerShell).
3. In the Cloudflare Tunnel window, copy the **`https://....trycloudflare.com`** URL.

---

## Step 2: Deploy to Render

1. Push this folder to a GitHub repository (`models/`, `runtime/`, and `.env` are gitignored).
2. In the **Render Dashboard**, click **New + -> Blueprint** (uses `render.yaml`) or **New + -> Web Service**:
   - **Build Command:** `npm ci && npm run build`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
3. Set these **Environment Variables** in Render:
   - `NODE_ENV` = `production`
   - `APP_PASSCODE` = *your secret login passcode*
   - `SESSION_SECRET` = *any random 32+ character string* (auto-generated if using Blueprint)
   - `ATOMIC_BASE_URL` = `https://your-tunnel-url.trycloudflare.com/v1` (must end with `/v1`)
   - `ATOMIC_MODEL_ID` = `huihui-qwen3.6-35b-a3b-claude-4.7-opus`

---

## Local Development

```powershell
copy .env.example .env
npm install
npm run dev
```

Open `http://localhost:5173` (default dev passcode is `local-dev` unless changed in `.env`).

## Scripts

- `npm run dev` — Start Express backend (`:3001`) and Vite frontend (`:5173`)
- `npm run typecheck` — Strict TypeScript check for client and server
- `npm test` — Run backend auth and SSE proxy tests
- `npm run build` — Build production client (`dist/client`) and server (`dist/server`)
- `npm start` — Run production server
