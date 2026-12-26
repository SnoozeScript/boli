<p align="center">
  <a href="https://boli.snoozescript.dev/">
    <img src="docs/boli-logo.png" width="112" height="112" alt="Boli speaking profile">
  </a>
</p>

<h1 align="center">Boli</h1>

<p align="center">
  <strong>Every voice counts.</strong><br>
  Run phone surveys in the language people speak at home.<br>
  No app or internet needed.
</p>

<p align="center">
  <a href="https://boli.snoozescript.dev/">Visit Boli</a> ·
  <a href="https://boli.snoozescript.dev/#signup">Create a workspace</a> ·
  <a href="SETUP.md">Setup guide</a> ·
  <a href="https://github.com/SnoozeScript/boli/actions/workflows/ci.yml">Build status</a>
</p>

## A survey that works on a basic phone

How long does it take to bring drinking water home? In a remote village, the answer might include a long walk, a queue at the pump, or both. Boli lets people explain that journey in their own words.

A field team writes the questions. [Sarvam Voice Agents](https://docs.sarvam.ai/voice-agents/overview) asks them one at a time by phone. Boli pairs each returned answer with its question so the team can see where to follow up.

**Example response** · Illustrative Hindi conversation

| Question | Spoken answer | Meaning |
| --- | --- | --- |
| आपके घर में पीने का पानी कहाँ से आता है? | गाँव के हैंडपंप से। | From the village hand pump. |
| पानी लाने और घर लौटने में, इंतज़ार समेत, कितना समय लगता है? | लाइन लंबी हो तो एक घंटा। | An hour if the queue is long. |

## Create a survey

1. [Create an account](https://boli.snoozescript.dev/#signup) and choose **New survey**.
2. Name your survey, choose a language and add questions using the field picker.
3. Select **Test** and **Start voice test** or **Test with text** to rehearse the conversation without placing a call. Save the survey and reopen it from **Surveys**.

The [survey builder](SETUP.md#survey-builder) has 26 phone-compatible field types, a searchable palette and an interactive flow diagram. Link answers to later questions, apply conditions and test a branch with the agent in the same window. Open [Responses](SETUP.md#responses) to review answered calls or explicitly saved test runs. [AI drafting](SETUP.md#ai-drafting) uses a configured model to review your workspace and propose new surveys or edits for your approval. Attach a [PDF or Word questionnaire](SETUP.md#create-a-survey-from-a-document) to draft a phone survey from its text. Connect [personal models](SETUP.md#personal-models) to chat with DeepSeek through Sarvam Token Factory or switch between custom endpoints. [Enable Sarvam](SETUP.md#enable-sarvam-drafting-and-speech) to draft and translate questions, generate MP3 prompts, rehearse with spoken answers and review findings linked to individual responses.

## Deploy outbound calling

**Live calls are off by default.** Deploy the [Compose stack](compose.yml) with PostgreSQL, the web app and a separate worker. Keep `LIVE_CALLS=false` while you [configure a published Sarvam agent and one authorized operator](SETUP.md#connect-sarvam-voice-agents). The worker handles dispatch, result recovery and retention. A healthy web endpoint alone does not verify the worker.

Follow the [outbound runbook](docs/outbound-architecture.md) to set calling limits, import do-not-call entries, connect the survey tool and rehearse in the browser. Integration tests simulate Sarvam. The operator must verify one consented paid call and its saved answers before [scheduling a campaign](SETUP.md#call-campaigns). Keep inbound answering disabled.

## Built with

React, TypeScript and Vite on the web. Bun and Hono serve the API, Better Auth manages sessions, and Zod validates requests. Drizzle ORM stores surveys and responses in PostgreSQL.

Built for the [Sarvam Year-End Hackathon](https://www.sarvam.ai/year-end-hackathon#tracks) · Open Initiative · [AGPL-3.0](LICENSE)
