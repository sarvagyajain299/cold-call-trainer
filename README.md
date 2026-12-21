<div align="center">

# Cold Call Trainer

**Practise cold calls out loud, against a different realistic human every time, and get coached on exactly what to fix.**

`Next.js 16` | `ElevenLabs Agents` | `Claude` | `Deepgram` | `Gemini` | `SQLite`

</div>

---

## The Problem

Cold calling is a skill, and the only way to learn it is to do it. But doing it for real is expensive:

- **Every bad call burns a real lead.** A first-timer's first 50 calls are mostly practice, and nobody gets those prospects back.
- **Role-play with friends doesn't work.** They go easy, they are always available, and they never hang up on you.
- **Scripts don't prepare you for people.** Real prospects are distracted, annoyed, rushed, curious or suspicious, and it depends on the day.
- **You can't hear yourself.** Mumbling, filler words, a flat voice and a rushed pace are invisible to the speaker but obvious to the listener.
- **Calling across cultures is harder.** Different accents, expectations and politeness norms across the US, UK, Australia, Europe and the Gulf.

The result: low confidence, high anxiety, and no honest feedback loop.

## The Solution

Cold Call Trainer is a **voice-first practice arena** that runs on your laptop.

1. **Save your offer once** as a project (what you sell, to whom).
2. **Describe a prospect** in one line (business, city, role) and pick a difficulty.
3. **Pick up the phone.** An AI invents a full person on the spot: mood, surroundings, personality, history with salespeople, hidden objections. They speak in a matching voice and can interrupt you, get irritated, warm up, or hang up.
4. **Hang up and read your scorecard**: conversion score, objection handling, what you did right, where you slipped, and how you sounded.

> You don't see who you called until the report. Just like the real thing.

## What Makes It Different

| | |
|---|---|
| **Nothing is scripted** | Code only rolls numeric dials (openness, patience, mood, attention, offer fit). Claude invents everything else, so no two calls repeat. |
| **Real conversation** | Live voice with natural turn-taking, interruptions, and the ability to end the call on you. |
| **It hears you** | Per-word confidence shows which words were unclear. Pace, fillers and pauses are measured, not guessed. |
| **Tone and energy** | Pitch and loudness are sampled 10 times a second, and an audio model judges warmth, confidence and energy (monotone, flat, joyful...). |
| **Evidence-checked coaching** | Every quote in the report is verified against the transcript. Invented quotes are dropped. |
| **Try again** | Call the same person again with the same persona to practise a fix. |
| **History and trends** | Past calls, people you've spoken to, and score trends over time. |

## How It Helps

- **Build confidence safely.** Fail 100 times in private so the real calls feel familiar.
- **Fix the right things.** The report points at specific moments and specific words, not vague advice like "sound more confident."
- **Get clearer.** Speech clarity metrics make mumbling and rushing visible so you can correct them.
- **Learn to handle objections.** Prospects raise real objections with real reasons, and you see how each one landed.
- **Prepare for your market.** Practise on prospects from the places you'll actually call.
- **Save money.** Practice calls cost cents, not leads.

## How a Call Works

```
 Project (your offer)
        |
        v
 New session --> Claude invents a persona (hidden from you)
        |
        v
 Live call  <--> ElevenLabs voice agent  (you speak, they react)
        |             records your mic + pitch/loudness samples
        v
 Hang up --> quick self-review ("what would I redo?")
        |
        v
 Scorecard <-- transcript + Deepgram clarity + Gemini tone + Claude coaching
```

## Tech Stack

| Layer | Tool |
|---|---|
| App | Next.js 16 (App Router), React 19, TypeScript, Tailwind 4 |
| Live voice | ElevenLabs Agents (browser SDK, signed-URL WebSocket) |
| Persona and coaching | Anthropic Claude (structured output with Zod) |
| Speech clarity | Deepgram nova-3 |
| Tone and energy | Google Gemini audio understanding + in-browser pitch analysis (`pitchy`) |
| Storage | SQLite (`better-sqlite3` + Drizzle) |
| Tests | Vitest |

## Setup Guide (from a brand-new computer)

Follow these steps in order. They assume Windows and PowerShell; macOS and Linux notes are at the end of each step. Expect about 30-45 minutes the first time.

> **Local use only.** There is no login. If you put this on the internet, any visitor could trigger paid API calls. Never commit `.env.local`.

### Step 1. Install the tools

1. **Node.js**: install the current LTS or newer from https://nodejs.org (tested with Node 25). Check it in a new terminal:
   ```powershell
   node -v
   npm -v
   ```
2. **Git**: install from https://git-scm.com, then check with `git --version`.
3. **Google Chrome** (or another Chromium browser) for the microphone.
4. A **headset or headphones** with a microphone. Without headphones the prospect hears their own voice through your speakers.

### Step 2. Get the code

```powershell
git clone https://github.com/sarvagyajain299/cold-call-trainer.git
cd cold-call-trainer
```

`main` is the core trainer. Later experiments are on other branches (for example `live-cheat-sheet`); switch with `git checkout <branch>` only if you want them.

### Step 3. Get the five API keys

You need an account and a key from each service. Keep the keys somewhere safe (a password manager); you paste them in Step 5.

| Key | Where to get it | What it is used for | Notes |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | https://platform.claude.com, Settings, API keys | Inventing each prospect and writing the scorecard (Claude Opus 5.5) | Prepaid: add credit under Billing first. A key with $0 credit looks valid but every call fails. |
| `ELEVENLABS_API_KEY` | https://elevenlabs.io, Developers, API Keys | The live voice call | Give it access to **Agents** (ElevenLabs Agents / Conversational AI) and **Voices: read**. |
| `ELEVENLABS_AGENT_ID` | Created in Step 4 | Which voice agent to call | Not a secret by itself. |
| `DEEPGRAM_API_KEY` | https://console.deepgram.com, API Keys | Speech clarity, pace and filler words on the scorecard | Free signup credit. If it is missing or fails, the scorecard still works without the speech section. |
| `GEMINI_API_KEY` | https://aistudio.google.com, Get API key | Tone and energy notes on the scorecard | Free tier. If it is missing or fails, the scorecard still works without tone notes. |

### Step 4. Create the ElevenLabs voice agent

The app does not create the agent for you. Create it once in the ElevenLabs dashboard (**Agents**, then **Create agent**, start from a blank agent) with these settings. The app sends each prospect's personality, language and voice at call time, so the agent itself stays generic.

| Setting | Value |
|---|---|
| Name | `Cold Call Prospect` (any name works) |
| **First message** | `{{pickup_line}}` (exactly this, with the double curly brackets) |
| Dynamic variable `pickup_line` placeholder / default | `Hello?` |
| System prompt | Anything short, for example `You are a business owner answering a phone call.` (the app replaces it on every call) |
| LLM | Claude Sonnet 5.5, temperature about 0.8 |
| Voice model | A fast, expressive model (we used `eleven_v4_turbo`) |
| Turn eagerness | Normal |
| Max conversation duration | 900 seconds |
| Tools | Turn on the built-in **End call** tool, so the prospect can hang up |
| **Security: enable authentication** | On (the app connects with a signed URL) |
| **Security: overrides** | Allow overrides for **System prompt**, **Language** and **Voice**. Do **not** rely on overriding **First message**: the platform rejects it at call time, which is why the first message uses `{{pickup_line}}`. |

Save, then copy the **agent ID** (it starts with `agent_`) from the agent's page or URL.

### Step 5. Add your keys

Copy the example file, then open `.env.local` in a text editor and paste each value after its `=` (no quotes, no spaces):

```powershell
Copy-Item .env.example .env.local
notepad .env.local
```

```
ELEVENLABS_API_KEY=
ELEVENLABS_AGENT_ID=
ANTHROPIC_API_KEY=
DEEPGRAM_API_KEY=
GEMINI_API_KEY=
```

macOS/Linux: `cp .env.example .env.local`, then edit it with any editor. `.env.local` is ignored by git, so your keys never get committed.

### Step 6. Install the packages

```powershell
npm ci --ignore-scripts
```

Use `--ignore-scripts`. A plain `npm install` or `npm ci` tries to compile the database package (`better-sqlite3`) from source and fails on most Windows machines without Visual Studio build tools. The package already ships a ready-made build, which works when scripts are skipped. Check it:

```powershell
node -e "new (require('better-sqlite3'))(':memory:'); console.log('database OK')"
```

### Step 7. Check and start

```powershell
npm test
npm run dev
```

`npm test` should report all tests passing (30 on `main`). Then open http://localhost:3000. The database file (`trainer.db`) is created empty on the first run.

### Step 8. Your first call (this costs a little money)

1. Click **New project** and describe what you sell, the price, your ideal customer and the goal of the call.
2. Click **Start a call**, paste a short prospect profile (who you are calling), pick a difficulty.
3. Wait until the button changes from "Getting the prospect ready..." to **Call** (about 20-30 seconds).
4. Put on headphones, click **Call** and allow the microphone when Chrome asks.
5. Hang up when done (or the prospect hangs up), write your quick self-review, and wait about 90 seconds for the scorecard.

Rough cost per call: about $0.06 to create a new prospect, about $0.39 for the scorecard (Claude), plus ElevenLabs voice at about $0.08 a minute. "Call again" with the same person skips the prospect cost.

### Back up your data

Your projects, people, calls and recordings live only on your computer, **not** on GitHub:

- `trainer.db`, `trainer.db-wal`, `trainer.db-shm` (the database; copy all three together)
- `recordings/` (your call audio)

Stop the app first (Ctrl+C in its terminal), then copy those files and the folder to cloud storage (Google Drive, OneDrive) or a USB drive. To restore on a new computer, finish Steps 1-6, put them back in the app folder, then start the app.

### Troubleshooting

| Problem | Fix |
|---|---|
| `npm install` fails with `gyp ERR!` or "could not find Visual Studio" | Use `npm ci --ignore-scripts` (Step 6). |
| The call connects, then ends after about 1 second | The agent's first message is not `{{pickup_line}}`, or the app is overriding a field the agent does not allow. Recheck Step 4, especially the overrides. |
| "Call" stays disabled or prospect creation fails with a billing error | Add credit to your Anthropic account and check `ANTHROPIC_API_KEY`. |
| ElevenLabs error 401 or "missing permission" | The ElevenLabs key needs Agents and Voices: read access. |
| No microphone prompt / no sound | Use Chrome on `http://localhost:3000`, allow the microphone in the address bar, check your headset is the default device. |
| Port 3000 already in use | Stop the other app, or run `npx next dev -p 3001` and open http://localhost:3001. |
| Scorecard has no speech or tone section | Deepgram or Gemini key missing or invalid. The rest of the scorecard still works. |

## Status

- Persona engine, live calls, scorecard, call history, People pages, "call again"
- More regional voices and accents (today voices don't vary by region)
- Improvements driven by real practice feedback

---

<div align="center">

*Built to turn "I hate cold calling" into "I've done this 100 times."*

</div>
