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

[![Watch a five-question hackathon survey come together in Boli](src/web/public/demo/feedback.webp)](https://boli.snoozescript.dev/docs/#walkthrough)

[Watch the walkthrough with Hindi and English captions](https://boli.snoozescript.dev/docs/#walkthrough) · [Open the MP4 (1 min 52 sec)](https://boli.snoozescript.dev/demo/feedback.mp4) · [15-second preview](https://boli.snoozescript.dev/checkpoint2/)

Watch Boli draft five hackathon feedback questions with AI and translate them into Hindi and Tamil. The demo then runs a Hindi voice interview in practice mode and shows how to review all five saved answers.

## Test with a new account

**Try your own survey without a key, microphone or phone number.**

1. [Create an account](https://boli.snoozescript.dev/#signup) with your name, email and a password of at least ten characters.
2. Choose [Blank survey](https://boli.snoozescript.dev/#studio). Enter your title and choose **Survey language**. If you plan to test a phone agent, pick one of the [11 calling languages](SETUP.md#greeting-and-pace).
3. In **Fields**, choose the type of answer you need and enter your question. Add any choices and follow-ups. To make a question conditional, open **Logic → Ask this question if → Add condition** and choose the earlier answer that should trigger it.
4. Choose **Save survey → Try the agent → Test with text**. Answer your questions with test data. When you finish, choose **Save test response**.
5. If you added a condition, choose **Restart → Test with text**, try the other path and save that run. Open **View saved test runs** or [Responses → Test runs](https://boli.snoozescript.dev/#responses/tests). Check the recorded answers and any skipped questions against your rules.

The next two sections are independent. Each account supplies its own credentials. A **Models subscription key** funds drafting, speech and translation. A **Voice Agents workspace key** connects a committed agent and phone line. Provider usage can incur charges.

### Add a survey language

1. In [Sarvam Dashboard → API Keys](https://dashboard.sarvam.ai/), create a Models subscription key. In [Boli → AI models](https://boli.snoozescript.dev/#models), choose **Add provider → Sarvam**. Enter a **Display name** and **API key**. Keep the provided base URL.
2. Choose **Load models**, select a chat model available to your account, then **Test connection → Save**. Confirm **Assistant default** and **Voice and translation key** point to your provider. Choose **Save changes** if you change either assignment.
3. Open your [saved survey](https://boli.snoozescript.dev/#surveys). Choose **Translate**, select the languages you want and choose **Translate** again. For phone surveys, select from the **Voice Agents** group. Review the questions, choices and logic, then choose **Add languages**. Switch between the original and a saved translation under **Survey language**. The URL keeps the same survey ID and both versions load without another translation.

### Connect a Sarvam Voice Agent

For a new connection, open [Voice Agents in Boli](https://boli.snoozescript.dev/#voice) and follow **Create agent → Add prompts → Set voice → Connect**. You can set up one agent before creating any surveys. Already have a committed agent? Choose **I already have an agent** to [connect it](#4-connect).

You need a [Voice Agents workspace](https://indus.sarvam.ai/samvaad/build/my-agents) with permission to create agents and keys, plus [an outbound connection and caller number](https://docs.sarvam.ai/voice-agents/deploy/telephony) in the same workspace. Keep Boli and Sarvam open in separate tabs.

#### 1. Create agent

In [Sarvam → Agents](https://indus.sarvam.ai/samvaad/build/my-agents), choose your workspace, select **Create from scratch**, enter a name for your agent and choose **Create agent**.

#### 2. Add prompts

In Boli, open **Add prompts**. You can also copy the greeting, instructions and extraction prompt from [Agent prompts](https://boli.snoozescript.dev/docs/#prompts) without signing in.

1. In Sarvam, open **Variables → Input variables → Add**. Create `survey_title` and `survey_questions` separately. Enable **Include in context** for both. Leave the defaults empty. Boli supplies the selected survey each time.
2. Under **Variables → Output variables → Add**, set **Variable Name** to `survey_answers`, **Data Type** to **String** and **Extraction Prompt** to the **survey_answers extraction** snippet from Boli. Choose **Create Variable**.
3. Open **Instructions**. Paste **Greeting** and **Agent prompt** from Boli into their separate editors. Delete the literal `@survey_title`, type `@` and pick `survey_title` from the menu. Repeat for `@survey_questions`. Check that both appear as variable chips. Plain pasted text leaves them unbound.

#### 3. Set voice

1. In Sarvam’s **Settings → Language personalisation**, select [the 11 calling languages](SETUP.md#greeting-and-pace), enable **Switch language during call** and disable **Auto-detected language switch**. Set **Starting language** to the language you want callers to hear first.
2. Choose a clear, formal voice and set **Speaking speed** to **0.90×**. Regenerate translations for the greeting and any edited reminders. Review them before committing.
3. Open the draft version menu and choose **Commit agent**, enter a version note and choose **Commit**. Sarvam opens the next draft. Reselect the **Committed** version and keep its number for the connection step.

#### 4. Connect

1. Open [Deploy with code → Batch outbound calling](https://indus.sarvam.ai/samvaad/deploy/with-code/recipes/campaigns). Under **Quickstart**, select **Agent**, **Version**, **Connection** and **Phone number**. Check that the placeholders in the request are filled. Use the example for reference only. Running it can create a campaign.
2. In [Boli → Voice Agents](https://boli.snoozescript.dev/#voice), select **Connect**. Copy these values from the generated request.

   | Boli field | Value from Sarvam |
   | --- | --- |
   | Organization ID | URL segment after `/orgs/` |
   | Workspace ID | URL segment after `/workspaces/` |
   | Agent ID | `app_config.app_id` |
   | Agent version | `app_config.app_version` as a number such as `1`, without the `v` |
   | Connection ID | `connection_id` for the selected line under `app_config.connection_configs` |
   | Outbound number | The caller in `phone_numbers`, with `+`, country code and digits only |

3. In the same Sarvam workspace, open [Settings → API keys](https://indus.sarvam.ai/samvaad/settings/api-key). Choose **Create API key**, give the key a name and copy its one-time value into **Voice Agents API key** in Boli. Store it securely before closing the dialog. The list shows only a prefix.
4. Set **Daily recipient limit (IST)** to **1**. Leave **Enable paid calls on my Sarvam line** unchecked. Choose **Verify and save**. Boli checks agent access without dialing. Verify the outbound line separately in Sarvam.
5. Look for **Connected** and check the agent version, last digits of the outbound number, daily limit and paid call status. This summary opens whenever you return to **Voice Agents**. Choose **Open surveys** to continue.

On the **Connected** summary, choose the action that matches what you want to change.

- **Calling settings** lets you adjust **Daily recipient limit (IST)** or turn **Enable paid calls on my Sarvam line** on or off. Choose **Save settings**. This updates only your Boli account without asking for your workspace key again.
- **Edit connection** lets you change the agent, version or phone line. Re-enter your workspace key and choose **Verify and save**, or choose **Cancel** to discard changes.

### Optional survey checks in Sarvam Chat

Use these checks when you want to review how your agent handles a specific questionnaire. You can run them in Sarvam before connecting a phone line.

1. Open a [saved survey](https://boli.snoozescript.dev/#surveys) in one of its [supported calling languages](SETUP.md#greeting-and-pace). If you have no survey yet, [create one](https://boli.snoozescript.dev/#studio) and choose **Save survey**. If needed, [add a calling language](#add-a-survey-language).
2. In Sarvam, open **Test Agent → Chat → Setup** and select the same language. In the Boli survey inspector, open **Tools → Agent setup → 3. Test the questionnaire**. On a small screen, open **Try the agent** to reach **Tools**. Copy `survey_title` and `survey_questions` into their matching inputs. Copy both again if you change the survey or language. Only use survey content you can share with Sarvam.
3. Choose **Start Chat**. Reply one turn at a time. After each run, check **Output variables → Survey answers** against your survey. Choose **Start New Chat → Chat** for the next run.

| What to try | What to check |
| --- | --- |
| Agree to participate and complete your survey. | Questions follow your rules. Skipped fields are absent and later answers keep their original question numbers. |
| Switch languages and correct an answer. | The agent continues in the new language. Only the final answer is recorded. For numeric fields, check that the value excludes unit words. |
| Decline to participate. | The interview ends and the answer map is empty (`{}`). |

If a field is extracted incorrectly, [review the answer map](SETUP.md#check-the-answer-map) and [update the extraction prompt](SETUP.md#update-an-existing-agent) before calling.

### Rehearse or preview without dialing

1. Open your [saved survey](https://boli.snoozescript.dev/#surveys) in a supported calling language. Choose **Try the agent → Sarvam agent**. Check the version, starting language and **Agent prompt** mode. **Start rehearsal** shares your microphone audio and survey with Sarvam and may incur charges. Rehearsals do not create phone responses.
2. With paid calls still off, open **Tools → Call campaigns**. Keep **Auto** and enter the fictional test number `+12025550123`. Choose **Direct call → Review calls**. A direct call to one number needs no date or time. Use **Back → Schedule calls**, set a future date, time zone and window such as 2:00–2:02 pm tomorrow, then choose **Review calls**. Check for **1 unique recipient** and close the preview.
3. For temporary testing, use **Voice Agents → Edit connection → Remove connection → Confirm removal**, then revoke just the test key in Sarvam. For a real call, follow [the consent and billing checks](SETUP.md#verify-a-call).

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
```

A fresh copy of [.env.example](.env.example) works unchanged for text practice. The copy command preserves an existing `.env`. Leave `PUBLIC_URL` blank and keep `LIVE_CALLS=false`. Keep `.env` private and use the sample credentials only for local development.

Start PostgreSQL, then leave the development server running.

```sh
docker compose -f compose.yml -f compose.local.yml up -d --wait db
bun run dev
```

Check that [the health endpoint](http://localhost:5173/api/health) returns `"status":"ready"`. Open [localhost:5173](http://localhost:5173) and create a local account. The API applies migrations on startup. The editor, text practice and saved test responses work with the default settings. To enable key entry and verify a personal agent locally, follow [local Voice Agents configuration](SETUP.md#link-the-workspace).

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
> Paid calls start off for a personal connection. Keep them off while you [rehearse and review](#rehearse-or-preview-without-dialing). If you host Boli, keep `LIVE_CALLS=false` during setup and leave inbound answering disabled. [Verify one consented paid call](SETUP.md#verify-a-call) before scheduling a list.

## Contributing

Boli uses React and Vite in the browser, Bun and Hono on the server, Better Auth for sessions and Drizzle with PostgreSQL for storage. The [contributor guide](CONTRIBUTING.md) maps each feature to its source and tests.

[Report an issue](https://github.com/SnoozeScript/boli/issues) · [Setup guide](SETUP.md) · [Outbound runbook](docs/outbound-architecture.md)

Built for the **Open Initiative** track of the [Sarvam Year-End Hackathon](https://www.sarvam.ai/year-end-hackathon#tracks).

## License

Boli is licensed under the [GNU Affero General Public License v3.0](./LICENSE) or, at your option, any later version (`AGPL-3.0-or-later`).

[Third-party notices](./THIRD_PARTY_NOTICES.md) cover the packages shipped to browsers. After changing browser dependencies or imports, run `bun run notices` and commit the updated file. CI compares it with the production build and the file served by the app.
