<h1 align="center"><img src="docs/assets/boli-logo.png" width="42" height="42" align="center" alt=""> Boli</h1>

<p align="center">
  <strong>Open-source phone surveys in the languages people speak at home.</strong><br>
  Participants can answer on a basic phone without internet access.
</p>

<p align="center">
  <a href="https://boli.snoozescript.dev/"><strong>Open Boli</strong></a> ·
  <a href="https://boli.snoozescript.dev/docs/">Docs</a> ·
  <a href="#try-a-survey">Try a survey</a> ·
  <a href="#run-locally">Run locally</a> ·
  <a href="#how-boli-uses-sarvam">Sarvam integrations</a> ·
  <a href="#how-a-call-becomes-a-response">Architecture</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

<p align="center">
  <a href="https://github.com/SnoozeScript/boli/actions/workflows/ci.yml"><img src="https://github.com/SnoozeScript/boli/actions/workflows/ci.yml/badge.svg?branch=main" alt="Build and deployment status on main"></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0--or--later-0B5B3B" alt="GNU AGPL v3.0 or later"></a>
</p>

## Watch Boli in action

[![Play the recorded walkthrough of the Boli builder and a Hindi voice interview](src/web/public/checkpoint2/poster.webp)](https://boli.snoozescript.dev/checkpoint2/walkthrough.mp4)

[Watch the 39-second walkthrough](https://boli.snoozescript.dev/checkpoint2/walkthrough.mp4) · [15-second preview and annotated steps](https://boli.snoozescript.dev/checkpoint2/) · [Setup guide](https://boli.snoozescript.dev/docs/)

The recording shows a field worker drafting a Hindi survey, changing a follow-up question, saving the form and testing it by voice. The interview uses sample answers in browser practice.

## Test with a new account

1. [Sign up](https://boli.snoozescript.dev/#signup). Open a blank survey and name it **Village water**. The first test needs no API key, microphone or phone number.
2. Add **Yes / No** for “Is the hand pump working?” and a whole number field for “How many days has it been broken?” Use **Logic** to show the second question only when the first answer is **No**.
3. Choose **Save survey → Try the agent → Test with text**. Answer **No**, then **3**. Choose **Save test response** and check [Responses → Test runs](https://boli.snoozescript.dev/#responses/tests).
4. Repeat with **Yes**. The second question should be skipped. [Follow the illustrated walkthrough](https://boli.snoozescript.dev/checkpoint2/) to compare the two paths.

| To try | Configure in Boli | How to check it |
| --- | --- | --- |
| AI drafting, translation and spoken practice | [AI models → Add provider → Sarvam](https://boli.snoozescript.dev/#models) with your own [Models subscription key](https://boli.snoozescript.dev/docs/#models) | Select **Assistant default** and **Voice and translation key**. Translate the saved form, add a language and switch back to English on the same survey. |
| A committed voice agent | [Voice Agents](https://boli.snoozescript.dev/#voice) with your own workspace API key, agent version and outbound connection. [Field-by-field guide](https://boli.snoozescript.dev/docs/#voice) | Leave paid calls off. **Verify and save**, then choose **Try the agent → Sarvam agent → Start rehearsal**. Sarvam may charge for rehearsal. |
| A real phone survey | [Enable paid calling on your own line](https://boli.snoozescript.dev/docs/#calls) after rehearsal | Enter one consenting recipient, leave **Auto** selected and choose **Review calls**. Stop at review to avoid dialing. |

Each connection belongs to the account that saved it. Boli keeps the Models key separate from the Voice Agents key. New accounts have no access to someone else’s paid line.

## Try a survey

[![Watch Digital skills for everyone. A farmer, a shopkeeper and a student help plan a village training program.](docs/assets/boli-demo.webp)](https://boli.snoozescript.dev/demo/)

<p align="center">
  <a href="https://boli.snoozescript.dev/demo/">Watch the animated demo</a> · 36 seconds · Hindi with English translations · Original music
</p>

A village is planning a digital skills program. Before deciding what to teach, the trainers use Boli to ask residents what they want to do with a phone.

> **Boli** · आपको क्या सीखना है?<br>
> What would you like to learn?
>
> **Farmer** · घर से ही मंडी के भाव पता करना।<br>
> How to check crop prices from home.

A shopkeeper wants to send digital receipts. A student wants to apply for scholarships online. A worker wants to book a doctor’s appointment by phone. Each answer gives the trainers a task they can teach.

[Open Boli](https://boli.snoozescript.dev/) and scroll to **How Boli works**. Switch between Hindi, Marathi, Bengali and Kannada to meet each fictional participant. English translations are included. No account is needed.

<details>
<summary>Why ask about digital skills by phone?</summary>

People can answer a call on a basic phone, including those who have never used an app. Arrange a time when someone who shares a phone can speak privately. Invite anyone who can’t take a call to share their ideas in person.

India’s [rural digital literacy program](https://www.pib.gov.in/Pressreleaseshare.aspx?PRID=1811370&lang=2&reg=48) covered practical skills such as finding information and using public services online. For the farmer’s suggestion, a trainer could demonstrate how to compare local market prices using [Agmarknet or e-NAM](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2204750&lang=1&reg=3).

</details>

### Test a branch without dialing

[Create a workspace](https://boli.snoozescript.dev/#signup) or [run Boli locally](#run-locally). Choose **New survey**, name it **Digital skills** and add these questions from **Fields**. Text practice works without an API key.

| Field | Question |
| --- | --- |
| 1 · Yes / No | Have you used a phone for work or study? |
| 2 · Long answer | What did you use it for? |
| 3 · Long answer | What would you like to learn? |

1. Leave **Participation** set to **Ask before the survey**. Q1 asks about experience, so a “No” should keep the conversation going.
2. In **Flow**, drag the **No** dot on Q1 to Q3. Leave **Yes** on the default path to Q2.
3. Choose **Save survey**, then **Test → Test with text**. Answer “Yes”, then “To check the weather” and finally “How to check crop prices from home”.
4. Choose **Save test response**, then **View saved test runs**. Expand **Digital skills** to see all three answers.

Try **No** on a second run. The agent should go straight to Q3. Answer “Apply for scholarships online” and save the test. Q2 should show **No answer recorded** and Q3 should show **Apply for scholarships online**.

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

Boli supports **23 languages** for the interface, survey creation, translation and transcription. [Choose the interface and survey languages independently](SETUP.md#language-support). Boli uses **11 languages** for calls and Bulbul audio, including English. Saved language versions share the original survey ID and response history.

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
> Live calls are off by default. Keep `LIVE_CALLS=false` during setup and leave inbound answering disabled. Use [your own connection](SETUP.md#personal-voice-agents) or the deployment operator’s managed route to [rehearse the published agent](docs/outbound-architecture.md#check-without-dialing). That rehearsal can incur charges and saves no responses. [Verify one consented paid call](docs/outbound-architecture.md#verify-one-paid-call) before scheduling a list.

## Contributing

Boli uses React and Vite in the browser, Bun and Hono on the server, Better Auth for sessions and Drizzle with PostgreSQL for storage. The [contributor guide](CONTRIBUTING.md) maps each feature to its source and tests.

[Report an issue](https://github.com/SnoozeScript/boli/issues) · [Setup guide](SETUP.md) · [Outbound runbook](docs/outbound-architecture.md)

Built for the **Open Initiative** track of the [Sarvam Year-End Hackathon](https://www.sarvam.ai/year-end-hackathon#tracks).

## License

Boli is licensed under the [GNU Affero General Public License v3.0](./LICENSE) or, at your option, any later version (`AGPL-3.0-or-later`).

[Third-party notices](./THIRD_PARTY_NOTICES.md) cover the packages shipped to browsers. After changing browser dependencies or imports, run `bun run notices` and commit the updated file. CI compares it with the production build and the file served by the app.
