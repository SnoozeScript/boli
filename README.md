<h1 align="center"><img src="docs/assets/boli-logo.png" width="42" height="42" align="center" alt=""> Boli</h1>

<p align="center">
  <strong>Open-source phone surveys in the languages people speak at home.</strong><br>
  Participants can answer on a basic phone without internet access.
</p>

<p align="center">
  <a href="https://boli.snoozescript.dev/"><strong>Open Boli</strong></a> ·
  <a href="https://boli.snoozescript.dev/docs/">Docs</a> ·
  <a href="#test-with-a-new-account">Try a survey</a> ·
  <a href="#connect-a-sarvam-voice-agent">Connect a voice agent</a> ·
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

**Start here to evaluate Boli without a key, microphone or phone number.** The following test checks both paths of a survey and saves the results.

1. [Create an account](https://boli.snoozescript.dev/#signup) with your name, email and a password of at least ten characters. Choose **Blank survey**. Enter **Village water** and keep **English** as the survey language.
2. Select **Fields → Yes / No** to replace the empty first field. Enter “Is the hand pump working?”
3. Expand **Numbers & scales → Integer** or search for “whole number” in **Find a field** and select **Integer**. Enter “How many days has it been broken?”
4. Open **Logic** on Q2. Under **Ask this question if**, choose **Add condition**. Change the default **Q1 is Yes** to **Q1 is No**. Leave **Tools → Participation** on **Ask before the survey**.
5. Choose **Save survey → Try the agent → Test with text**. Practice starts at Q1. Send **No**, then **3**. Choose **Save test response**.
6. Choose **Restart → Test with text**. Answer **Yes** and save the test. Open **View saved test runs** or [Responses → Test runs](https://boli.snoozescript.dev/#responses/tests). Expand both runs. The first has **No** and **3**, and the second has **Yes** with Q2 skipped.

The next two sections are independent. Each account supplies its own credentials. A **Models subscription key** funds drafting, speech and translation. A **Voice Agents workspace key** connects a committed agent and phone line. Provider usage can incur charges.

### Add a survey language

1. In [Sarvam Dashboard → API Keys](https://dashboard.sarvam.ai/), create a Models subscription key. In [Boli → AI models](https://boli.snoozescript.dev/#models), choose **Add provider → Sarvam**. Enter a **Display name** and **API key**. Keep the provided base URL.
2. Choose **Load models**, select a chat model available to your account, then **Test connection → Save**. Confirm **Assistant default** and **Voice and translation key** point to your provider. Choose **Save changes** if you change either assignment.
3. Reopen **Village water**. Choose **Translate → Hindi → Translate**. Review the questions, choices and logic, then choose **Add languages**. Switch between Hindi and English under **Survey language**. The URL keeps the same survey ID and both saved versions load without another translation.

### Connect a Sarvam Voice Agent

Use the saved English survey. You need a [Voice Agents workspace](https://indus.sarvam.ai/samvaad/build/my-agents) with permission to create agents and keys. Linking to Boli also requires [an outbound connection and caller number](https://docs.sarvam.ai/voice-agents/deploy/telephony), even for browser rehearsal. You can test in Sarvam Chat before linking.

#### 1. Build the agent

1. Open **Tools → Agent setup** in Boli’s inspector. On a narrow screen open **Try the agent → Tools**. Select **Agent prompt** under **Agent instructions**. Expand **2. Capture answers** and **3. Test the questionnaire**. Keep this tab open.
2. In [Sarvam → Agents](https://indus.sarvam.ai/samvaad/build/my-agents), choose **Create from scratch**, name it **Village water test** and choose **Create agent**.
3. Under **Variables → Input variables → Add**, create `survey_title` and `survey_questions` separately. Leave **Include in context** on. For a dedicated test agent, copy each matching sample from Boli section 3 into **Default Value**. Use only sample data. For a reusable agent, supply the samples in **Test Agent → Setup** instead.
4. Under **Variables → Output variables → Add**, set **Variable Name** to `survey_answers`, **Data Type** to **String** and **Extraction Prompt** to the **survey_answers extraction** snippet from Boli section 2. Choose **Create Variable**.
5. Open **Instructions**. Paste **Greeting** and **Agent prompt** from Boli section 1 into their separate editors. Delete the literal `@survey_title`, type `@` and pick `survey_title` from the menu. Repeat for `@survey_questions`. Check that both appear as variable chips. Plain pasted text leaves them unbound.
6. In **Settings → Language personalisation**, select [the 11 calling languages](SETUP.md#greeting-and-pace), enable **Switch language during call** and **Auto-detected language switch**, choose **Quick** and start in **English**. Pick a clear support voice and set **Speaking speed** to **0.90×**. Regenerate translations for the greeting and any edited reminders. Review them before committing.
7. Open **v1 · Draft → Commit agent**, enter a version note and choose **Commit**. Sarvam opens the next draft. Reselect **v1 · Committed** to test the version you will link.

#### 2. Check the answers in Sarvam Chat

Open **Test Agent → Chat → Setup**. Verify both input values against Boli section 3, then choose **Start Chat**. After each run check **Output variables → Survey answers**. Choose **Start New Chat** and reselect **Chat** for the next run.

| Send one reply at a time | Expected output |
| --- | --- |
| “English, please” → agree to participate → “Yes, it works” | `{"answer_1":"Yes"}` |
| “हिंदी में बात कीजिए” → “जी हाँ, पूछिए” → “नहीं” → “दो दिन से, माफ़ कीजिए, तीन दिन से” | `{"answer_1":"No","answer_2":"3"}` |
| “English, please. I do not want to participate.” | `{}` |

The Hindi reply corrects two days to three. The integer field expects `"3"` without a unit. If you see `"3 days"`, [update the extraction prompt and commit a new version](SETUP.md#update-an-existing-agent).

#### 3. Link the committed version

1. Open [Deploy with code → Batch outbound calling](https://indus.sarvam.ai/samvaad/deploy/with-code/recipes/campaigns). Under **Quickstart**, select **Agent**, **Version**, **Connection** and **Phone number**. Check that the placeholders in the request are filled. Use the example for reference only. Running it can create a campaign.
2. Open [Boli → Voice Agents](https://boli.snoozescript.dev/#voice) in another tab. Copy these values from the generated request.

   | Boli field | Value from Sarvam |
   | --- | --- |
   | Organization ID | URL segment after `/orgs/` |
   | Workspace ID | URL segment after `/workspaces/` |
   | Agent ID | `app_config.app_id` |
   | Agent version | `app_config.app_version` as a number such as `1`, without the `v` |
   | Connection ID | `connection_id` for the selected line under `app_config.connection_configs` |
   | Outbound number | The caller in `phone_numbers`, with `+`, country code and digits only |

3. In the same Sarvam workspace, open [Settings → API keys](https://indus.sarvam.ai/samvaad/settings/api-key). Choose **Create API key**, give the key a name and copy its one-time value into **Voice Agents API key** in Boli. Store it securely before closing the dialog. The list shows only a prefix.
4. Set **Daily recipient limit (IST)** to **1**. Leave **Enable paid calls on my Sarvam line** unchecked. Choose **Verify and save**. Look for **Connected to agent v1** or your selected version. The key field clears. Verification checks agent access without dialing. Check carrier configuration separately.

#### 4. Rehearse or preview without dialing

1. Reopen **Village water → Try the agent → Sarvam agent**. Check the version, starting language and **Agent prompt** mode. **Start rehearsal** shares your microphone audio and survey with Sarvam and may incur charges. Rehearsals do not create phone responses.
2. With paid calls still off, open **Tools → Call campaigns**. Keep **Auto** and enter the fictional test number `+12025550123`. Choose **Direct call → Review calls**. A direct call to one number needs no date or time. Use **Back → Schedule calls**, set a future date, time zone and window such as 2:00–2:02 pm tomorrow, then choose **Review calls**. Check for **1 unique recipient** and close the preview.
3. For temporary testing, use **Voice Agents → Remove connection → Confirm removal**, then revoke just the test key in Sarvam. For a real call, follow [the consent and billing checks](SETUP.md#verify-a-call).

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

[Configure personal models](SETUP.md#personal-models) for the assistant. Voice Agents uses separate [workspace credentials](SETUP.md#personal-voice-agents). Operators can configure [server defaults](SETUP.md#enable-sarvam-drafting-and-speech) and a [managed line](SETUP.md#connect-sarvam-voice-agents). Provider usage can incur charges.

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
> Paid calls start off for a personal connection. Keep them off while you [rehearse and review](#4-rehearse-or-preview-without-dialing). If you host Boli, keep `LIVE_CALLS=false` during setup and leave inbound answering disabled. [Verify one consented paid call](SETUP.md#verify-a-call) before scheduling a list.

## Contributing

Boli uses React and Vite in the browser, Bun and Hono on the server, Better Auth for sessions and Drizzle with PostgreSQL for storage. The [contributor guide](CONTRIBUTING.md) maps each feature to its source and tests.

[Report an issue](https://github.com/SnoozeScript/boli/issues) · [Setup guide](SETUP.md) · [Outbound runbook](docs/outbound-architecture.md)

Built for the **Open Initiative** track of the [Sarvam Year-End Hackathon](https://www.sarvam.ai/year-end-hackathon#tracks).

## License

Boli is licensed under the [GNU Affero General Public License v3.0](./LICENSE) or, at your option, any later version (`AGPL-3.0-or-later`).

[Third-party notices](./THIRD_PARTY_NOTICES.md) cover the packages shipped to browsers. After changing browser dependencies or imports, run `bun run notices` and commit the updated file. CI compares it with the production build and the file served by the app.
