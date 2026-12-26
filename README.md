<h1 align="center"><img src="docs/assets/boli-logo.png" width="42" height="42" align="center" alt=""> Boli</h1>

<p align="center">
  <strong>Open-source phone surveys in the languages people speak at home.</strong><br>
  Participants can answer on a basic phone without internet access.
</p>

<p align="center">
  <a href="https://boli.snoozescript.dev/"><strong>Open Boli</strong></a> ·
  <a href="#try-a-survey">Try a survey</a> ·
  <a href="#run-locally">Run locally</a> ·
  <a href="#how-boli-uses-sarvam">Sarvam integrations</a> ·
  <a href="#how-a-call-becomes-a-response">Architecture</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

<p align="center">
  <a href="https://github.com/SnoozeScript/boli/actions/workflows/ci.yml"><img src="https://github.com/SnoozeScript/boli/actions/workflows/ci.yml/badge.svg?branch=main" alt="Build and deployment status on main"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-0B5B3B" alt="GNU AGPL v3"></a>
</p>

[![Watch Her voice. Her business. A rural women’s group uses Boli to plan a skills workshop.](docs/assets/boli-demo.webp)](docs/assets/boli-demo.mp4?raw=true)

<p align="center">
  <a href="docs/assets/boli-demo.mp4?raw=true">Watch the animated demo</a> · 36 seconds · Hindi with English translations · Original music
</p>

## Try a survey

Meena sells homemade pickles. Her self-help group is planning a class in town, but she can’t get there. When she says no, Boli asks what would help her attend. Then it asks the question every member gets.

> **Boli** · आप क्या सीखना चाहेंगी?<br>
> What would you like to learn?
>
> **Meena** · अपने अचार का सही दाम तय करना।<br>
> How to set the right price for my pickles.

Meena could attend an afternoon class in her village. Her group can now ask other members whether a local workshop on pricing homemade goods would help them, too. This example uses fictional responses.

[Open Boli](https://boli.snoozescript.dev/) and scroll to **How Boli works**. Explore all three questions in Hindi, Bengali, Kannada or Marathi with English translations. The sample needs no account.

<details>
<summary>Why ask by phone, and who might still be left out?</summary>

In [India’s 2025 telecom survey](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2132330&lang=1&reg=3), 76.3% of rural women aged 15 and over had used a mobile phone in the preceding three months. Only 48.4% owned one. Boli works on a basic phone. Agree on a private time to call and offer a way to answer at the next group meeting, too.

The questions draw on [Jan Shikshan Sansthan guidelines, pp. 43–44](https://www.msde.gov.in/static/uploads/2024/04/JSS-Schemes-Guidelines-V2.pdf#page=43), which cover learning needs, class times and locations. [Maharashtra’s UMED Mart](https://msme.maharashtra.gov.in/scheme/umed-mart-maharashtra/) reviews pricing and packaging for products made by rural women’s groups. The open question lets each member choose her own topic.

</details>

### Test a branch without dialing

[Create a workspace](https://boli.snoozescript.dev/#signup) or [run Boli locally](#run-locally). Choose **New survey**, name it **Skills workshop** and add these questions from **Fields**. Text practice works without an API key.

| Field | Question |
| --- | --- |
| 1 · Yes / No | Can you attend a class in town? |
| 2 · Long answer | What would help you attend? |
| 3 · Long answer | What would you like to learn? |

1. Leave **Participation** set to **Ask before the survey**. Q1 is about travel. A “No” here means the interview continues.
2. In **Flow**, drag the **Yes** dot on Q1 to Q3. Leave **No** on the default path to Q2.
3. Choose **Save survey**, then **Test → Test with text**. Answer “No”, then “I could come to an afternoon class in the village” and finally “How to set the right price for my pickles”.
4. Choose **Save test response**, then **View saved test runs**. Expand **Skills workshop** to see all three answers.

Try **Yes** on a second run. The agent should go straight to Q3. Answer “Keeping accounts” and save the test. Q2 should show **No answer recorded** and Q3 should show **Keeping accounts**.

To draft the same survey with a connected model, attach [workshop.md](docs/examples/workshop.md) in **Assistant**. Review the proposed questions and both paths in **Flow**. See the [builder guide](SETUP.md#survey-builder) and [supported document formats](SETUP.md#create-a-survey-from-a-document).

## Run locally

Install Git, [Bun](https://bun.sh/) 1.5.0 and Docker with Compose v2. Start Docker, then run these commands.

```sh
git clone https://github.com/SnoozeScript/boli.git
cd boli
cp -n .env.example .env
bun install --frozen-lockfile
docker compose -f compose.yml -f compose.local.yml up -d --wait db
bun run dev
```

Open [localhost:5173](http://localhost:5173) and create a local account. The API applies migrations on startup. The editor, text practice and saved test responses work with the default settings.

Run `bun run check` for linting, type checking, tests and a production build. Database tests need a disposable PostgreSQL instance. See [full verification](SETUP.md#testing), [the complete Compose stack](SETUP.md#run-the-production-image-locally) and [troubleshooting](SETUP.md#troubleshooting).

## How Boli uses Sarvam

[Language coverage](src/shared.ts) varies by task. Boli supports **23 languages for translation**, **12 starting languages for calls** and **11 for Bulbul audio**, including English.

| Task | Sarvam defaults | Implementation |
| --- | --- | --- |
| Draft and edit | The Token Factory preset uses DeepSeek V4.1 Flash 1214 to propose changes for review. | [Assistant](src/server/assistant.ts) |
| Translate a survey | Mayura v1 and Sarvam Translate v1 translate prompts, choices and related conditions together. | [Translation](src/server/translate.ts) |
| Practice a conversation | Saaras v4 transcribes speech, Sarvam 105B Conversations interprets replies and Bulbul v4 Flash speaks the prompts. | [Practice](src/server/demo.ts) |
| Preview audio | Bulbul v4 Pro generates downloadable MP3s for individual prompts. | [Speech models](src/server/sarvam-models.ts) |
| Rehearse a published agent | The Voice Agents SDK connects the builder to a specific agent version through Boli’s WebSocket proxy. | [SDK](src/web/builder/rehearsal-worker.ts) · [Proxy](src/server/rehearsal.ts) |
| Run outbound calls | Voice Agents handles a single call or a scheduled campaign. The published agent controls the live voice. | [Dispatch](src/server/dispatch-worker.ts) |
| Review findings | Sarvam 105B extracts structured answers and cites the responses behind each finding. | [Analysis](src/server/sarvam-models.ts) |

[Configure Sarvam Models](SETUP.md#enable-sarvam-drafting-and-speech) or [connect an OpenAI-compatible endpoint](SETUP.md#personal-models) for the assistant. Voice Agents uses separate [workspace credentials](SETUP.md#connect-sarvam-voice-agents). Provider usage can incur charges.

## How a call becomes a response

```mermaid
flowchart LR
  A[Survey builder] --> B[Boli API]
  B --> C[(PostgreSQL)]
  C --> D[Worker]
  D --> E[Sarvam Voice Agents]
  E <-->|Phone call| F[Participant]
  E -->|Results| B
  B --> G[Responses]
```

- **Before dialing**, the API records an approved request. The worker rechecks calling hours, limits and opt-outs. When a timeout leaves delivery uncertain, Boli holds the request for review to prevent a duplicate call.
- **During the call**, the optional [turn tool](src/server/turns-engine.ts) checks consent, validates answers and selects the next question. Correcting an earlier answer recalculates the remaining path.
- **After the call**, Boli [checks the results](src/server/results.ts) and [recovers missing updates](src/server/reconcile.ts). A connected call with no valid participant answers stays in **Call history**. Saved practice runs stay separate from [phone responses](SETUP.md#responses).

> [!IMPORTANT]
> Live calls are off by default. Keep `LIVE_CALLS=false` during setup and leave inbound answering disabled. Only the configured operator can [rehearse the published agent](docs/outbound-architecture.md#check-without-dialing). That rehearsal can incur charges and saves no responses. [Verify one consented paid call](docs/outbound-architecture.md#verify-one-paid-call) before scheduling a list.

## Contributing

Boli uses React and Vite in the browser, Bun and Hono on the server, Better Auth for sessions and Drizzle with PostgreSQL for storage. The [contributor guide](CONTRIBUTING.md) maps each feature to its source and tests.

[Report an issue](https://github.com/SnoozeScript/boli/issues) · [Setup guide](SETUP.md) · [Outbound runbook](docs/outbound-architecture.md) · [GNU AGPL v3](LICENSE)

Built for the **Open Initiative** track of the [Sarvam Year-End Hackathon](https://www.sarvam.ai/year-end-hackathon#tracks).
