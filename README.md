<h1 align="center"><img src="docs/assets/boli-logo.png" width="42" height="42" align="center" alt=""> Boli</h1>

<p align="center">
  <strong>Open-source phone surveys in the languages people speak at home.</strong><br>
  Participants can answer on a basic phone without an app or internet access.
</p>

<p align="center">
  <a href="https://boli.snoozescript.dev/"><strong>Open Boli</strong></a> ·
  <a href="#test-a-branch-without-dialing">Try a survey</a> ·
  <a href="#run-locally">Run locally</a> ·
  <a href="SETUP.md">Setup guide</a>
</p>

Built for the **Open Initiative** track of the [Sarvam Year-End Hackathon](https://www.sarvam.ai/year-end-hackathon#tracks).

## Watch the demo

<a href="https://boli.snoozescript.dev/docs/#walkthrough">
  <img src="src/web/public/demo/feedback.webp" width="720" alt="Play the Boli walkthrough with Hindi audio and Hindi and English captions"><br>
  <strong>From an AI draft to five saved answers</strong> · 1 min 52 sec
</a>

The walkthrough shows how to draft a hackathon feedback survey, translate it into Hindi and Tamil, run a Hindi voice interview in practice mode and review the answers. Hindi and English captions are available.

## How Boli works

1. **Build a survey.** Write questions or start with a document. Add choices and follow-up questions, then test each path. Boli supports 23 survey languages.
2. **Call participants.** Choose from 11 calling languages. Use one Sarvam Voice Agent for a single call or a scheduled campaign. The agent asks for consent and follows the survey’s branching rules.
3. **Review responses.** Open a call to compare answers with the transcript and recording when available. Select a line to hear that turn. Responses marked **Needs review** stay out of survey totals until you confirm them.

## Test a branch without dialing

A training team wants to know what people would like to learn on a phone. Try both paths with sample answers. Text practice needs no API key, microphone or phone number.

[Create an account](https://boli.snoozescript.dev/#signup), open a [blank survey](https://boli.snoozescript.dev/#studio) and name it **Digital skills**. Leave participation set to **Ask before the survey**. Add these questions under **Fields**.

| Question | Field type |
| --- | --- |
| 1. Have you used a phone for work or study? | Yes / No |
| 2. What did you use it for? | Long answer |
| 3. What would you like to learn? | Long answer |

1. In **Flow**, drag the **No** dot on Q1 to Q3. Leave **Yes** on the default path to Q2.
2. Choose **Save survey → Try the agent → Test with text**. Answer **Yes**, complete all three questions and choose **Save test response**.
3. Restart and answer **No**. The agent should skip to Q3. Answer “Apply for scholarships online” and save the test.
4. Compare both runs in [Responses → Test runs](https://boli.snoozescript.dev/#responses/tests). In the second run, Q2 should show **No answer recorded** and Q3 should contain your scholarship answer.

## Sarvam integration

| Feature | How Boli uses Sarvam | Setup |
| --- | --- | --- |
| Drafting and translation | Token Factory drafts questions. Mayura and Sarvam Translate translate questions, choices and conditions together. | [Models subscription key](SETUP.md#personal-models) |
| Voice practice | Saaras transcribes speech, a conversation model interprets replies and Bulbul reads prompts aloud. | [Supported languages](SETUP.md#language-support) |
| Phone interviews | Voice Agents runs a committed agent version on your outbound line. Boli supplies the survey for each call and validates the returned answers. | [Voice Agents workspace key](SETUP.md#personal-voice-agents) |

Provider usage can incur charges. Keep paid calls off while you [rehearse](SETUP.md#optional-checks-with-your-own-survey). Before scheduling a campaign, [verify one call with a consenting participant](SETUP.md#verify-a-call).

## Run locally

Install Git, [Bun 1.5.0](https://bun.sh/) and Docker with Compose v2. Start Docker and run the following commands.

```sh
git clone https://github.com/SnoozeScript/boli.git
cd boli
cp -n .env.example .env
bun install --frozen-lockfile
docker compose -f compose.yml -f compose.local.yml up -d --wait db
bun run dev
```

Open [localhost:5173](http://localhost:5173) and create a local account. The API applies migrations on startup. The sample environment supports text practice with `LIVE_CALLS=false`. Keep `.env` private.

Boli uses React and Vite, Bun and Hono, Better Auth, and PostgreSQL with Drizzle. Run `bun run check` for linting, type checks, tests and a production build. [Database tests](SETUP.md#testing) require a disposable PostgreSQL instance.

[Outbound architecture](docs/outbound-architecture.md) · [Contributing](CONTRIBUTING.md) · [Report an issue](https://github.com/SnoozeScript/boli/issues)

## License

Released under [AGPL-3.0-or-later](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md).
