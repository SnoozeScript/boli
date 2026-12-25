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

## Try the water survey

1. [Create an account](https://boli.snoozescript.dev/#signup) and choose **Use template** in the empty dashboard.
2. Choose a language and review the questions about water sources, collection time and availability.
3. Select **Try the agent** to rehearse the conversation without placing a call. Save the survey and reopen it from **Your surveys**.

The [survey builder](SETUP.md#survey-builder) supports 11 answer types, question ordering and conditional follow-ups. [AI drafting](SETUP.md#ai-drafting) can propose a survey for review using a compatible browser or a configured server account.

**Live calls are off by default.** The integration tests simulate Sarvam. A real call requires a [configured agent and an authorized operator](SETUP.md#connect-sarvam-voice-agents).

## Built with

React, TypeScript and Vite on the web. Bun and Hono serve the API, Better Auth manages sessions, and Zod validates requests. Drizzle ORM stores surveys and responses in PostgreSQL.

Built for the [Sarvam Year-End Hackathon](https://www.sarvam.ai/year-end-hackathon#tracks) · Open Initiative · [AGPL-3.0](LICENSE)
