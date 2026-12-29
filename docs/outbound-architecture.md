# Outbound surveys in Boli

Boli queues approved requests in PostgreSQL. A separate Bun worker submits them to one published Sarvam Voice Agent and one outbound number. Sarvam places the calls and schedules campaigns. With turn tools enabled, Boli validates each answer and selects the next question.

**Keep `LIVE_CALLS=false` through setup and rehearsal.** A browser rehearsal cannot verify carrier audio, provider callbacks or a paid call's saved answers. The operator must perform the [real call check](#verify-one-paid-call) before scheduling a list. Leave inbound answering disabled.

[Configuration](#configuration) · [Turn tool](#configure-the-turn-tool) · [Rollout](#roll-out-in-stages) · [Opt-outs](#manage-opt-outs) · [Troubleshooting](#investigate-delivery-and-results) · [Retention and rollback](#retention-and-rollback)

```mermaid
flowchart LR
  UI["Operator review"] --> Web["Boli web"]
  Web --> DB[("PostgreSQL")]
  DB --> Worker["Bun worker"]
  Worker -->|Dial or upload a list| Agent["Sarvam agent"]
  Agent <-->|Phone| Person["Respondent"]
  QA["Operator rehearsal"] -.->|SDK via web| Agent
  Agent <-->|Optional turn tool| Web
  Agent -->|Results| Web
  Worker -->|Read attempts and optional DND export| Sarvam["Sarvam APIs"]
  Worker --> DB
  DB --> History["Call history"]
  DB --> Responses["Eligible answers"]
```

## Deploy with sending disabled

1. Follow [deployment setup](../SETUP.md#deployment). Back up PostgreSQL and verify restore access before upgrading. The [Compose stack](../compose.yml) uses a private database with persistent `pgdata`, a public `web` service on container port 3000 and an internal `worker`. Both Bun services [apply migrations under a database lock](../src/server/db.ts) at startup. Outside Compose, run `bun src/server/worker.ts` separately from `bun run start`.
2. Use one database per environment and Sarvam workspace, agent and operator combination. Worker and sync cursors are database-wide. Use matching releases, clocks, route, limits, credentials and switches in web and worker. Serve the exact HTTPS origin, preserve callback bodies and headers, and forward WebSocket upgrades for `/api/workspace/rehearsal/stream/*`. With multiple web processes, keep each rehearsal on one process.
3. Check `docker compose ps` or equivalent. `GET /api/health` should return `status` of `ready` and the expected `revision` from `bun deploy/revision.ts`. This checks web and PostgreSQL. Separately check the worker health and logs. The [worker](../src/server/worker.ts) writes a database heartbeat and `/tmp/boli-worker` every 15 seconds. A missing, failed or 90-second-old heartbeat pauses new dispatches.

### Configuration

Start from [the example environment](../.env.example). Inject secrets through the deployment system. Keep them out of Git, web bundles, agent prompts, screenshots and request logs. Never log raw destinations, response text, callback metadata or signed rehearsal URLs.

| Setting | What to configure |
| --- | --- |
| `POSTGRES_PASSWORD`, `BETTER_AUTH_SECRET`, `PUBLIC_URL` | Compose constructs `DATABASE_URL` for both services. Keep the web auth secret stable. Use the exact public HTTPS origin without a path or trailing slash. |
| `BOLI_OPERATOR_ID` | One verified Better Auth user ID. This operator can submit their own saved, phone-compatible surveys. An email address or AI model permission does not grant this access. |
| `SARVAM_API_KEY`, `SARVAM_ORG_ID`, `SARVAM_WORKSPACE_ID` | Voice Agents workspace credential and IDs. [Sarvam Models](../SETUP.md#enable-sarvam-drafting-and-speech) and personal model keys serve separate features. |
| `SARVAM_APP_ID`, `SARVAM_APP_VERSION` | Agent ID and committed positive integer version. Verify its instructions and supported languages before pinning it. |
| `SARVAM_CONNECTION_ID`, `SARVAM_AGENT_PHONE` | Outbound connection and caller number in E.164 format, with `+` and 8–15 digits. Each outbound request specifies the route. |
| `SARVAM_DISPATCH_KEY` | Dedicated high-entropy key of at least 32 characters. Protect and back it up separately. Boli uses it for encrypted destinations, approval verification, callback tokens and owner-scoped suppression matching. |
| `SARVAM_TURN_TOOLS`, `SARVAM_TOOL_SECRET` | Set the switch to `true` only with a [tool-enabled agent](#configure-the-turn-tool). Use a separate random secret of at least 32 characters for the Bearer credential. Unset or `false` selects extraction mode for new jobs. |
| `SARVAM_CAMPAIGN_WEBHOOK_ID`, `SARVAM_CAMPAIGN_WEBHOOK_SECRET` | For signed campaigns, select a saved webhook targeting `/api/sarvam/campaign` and supply its signing secret. Without an ID, new campaigns use an inline callback token. |
| `SARVAM_REHEARSAL` | Web only. Set to `false` to disable SDK rehearsal. Otherwise available to the configured operator with valid Voice Agents settings and a tool secret if required, even while sending is off. |
| `SARVAM_DND_SYNC` | Set explicitly to `true` for [additive import](#manage-opt-outs). The example enables it. An unset flag skips the provider import. |
| `LIVE_CALLS` | Only literal `true` permits paid submissions. Both processes need the live configuration. Disabling sending leaves result ingestion, cleanup and configured Analytics reads available. |

Keep the operator ID and dispatch key stable across releases. Changing either breaks matching against existing suppression hashes. Before rotating, freeze dispatch, reconcile outstanding work and plan a verified migration or rebuild of the suppression list. A digest alone cannot recover a blocked phone number. Preserve webhook and tool credentials while earlier calls still depend on them.

### Personal connections

[Personal Voice Agents](../SETUP.md#personal-voice-agents) use their own key, agent, committed version and outbound connection for extraction-mode calls. Operator environment settings apply to the operator account only. A profile revision binds the review to one saved configuration. Personal sync cursors include the owner and revision. Dispatch workers claim only the current route owner’s jobs. Opt-outs and daily usage stay scoped to that owner. Personal profiles cannot override the deployment’s calling hours or raise its per-account limits. The web and worker processes require the same stable dispatch key.

### Limits and scheduling

| Limit | Behavior |
| --- | --- |
| `SARVAM_CALL_FROM` and `SARVAM_CALL_TO` | One ordered interval in IST, start inclusive and end exclusive. Defaults are `00:00` and `24:00`. Set appropriate hours before enabling calls. |
| `SARVAM_DAILY_LIMIT` | 1–86,400 recipients per IST day, default 1,000. Counts reservations across both modes. Track monetary spend separately. |
| `SARVAM_COHORT_LIMIT` | 1–1,000 recipients per list, default 1,000. Start with low limits during rollout. |
| Campaign input | Use E.164 numbers. List import also accepts Indian mobile numbers of 10 digits starting with 6–9 and adds `+91`. The builder deduplicates entries and accepts files up to 256 KiB. Include one phone column header in multi-column files. |
| Campaign window | Choose IST or UTC and one date. The entire interval must also fit one IST calling day. Start at least two minutes ahead and allow at least `max(2, ceil(recipients / 60))` minutes. A campaign reserves the line for its window at one attempt per second. Provider retries stay disabled. Boli handles retries after the initial window. Direct sends are spaced at least one second apart. |

See [calling policy](../src/server/dispatch-policy.ts) and [list validation](../src/campaign-plan.ts). Lower limits apply on the next eligibility check. They cannot recall work already handed to Sarvam.

## Configure the turn tool

Choose the agent mode and pin its matching version **before** sending. Disable **Auto-detected language switch** and enable **Switch language during call** and all intended languages in [Sarvam language settings](https://docs.sarvam.ai/voice-agents/build/conversation-settings). Both modes receive string inputs `survey_title` and `survey_questions` and an initial language. The [calling language list](../src/shared.ts) includes English, Hindi, Tamil, Telugu, Bengali, Marathi, Gujarati, Kannada, Malayalam, Punjabi and Odia. Direct calls and campaign uploads set an opening message in the starting language asking which language the respondent prefers. A language selection never supplies consent.

**Extraction mode** uses the [legacy agent setup](../SETUP.md#connect-sarvam-voice-agents). Sarvam manages the conversation. The `survey_answers` output is a JSON string of original slots, for example `{"answer_1":"Yes","answer_2":"No","answer_4":"0"}`. Only when that output is absent can standalone `answer_N` variables supply answers. Boli validates the eligible path and any explicitly mapped permission question. A survey without a mapped permission field has no independently verified participation step in this mode.

**Turn mode** uses the [Boli turn endpoint](../src/server/turns.ts) and [survey engine](../src/server/turns-engine.ts). Use a dedicated agent version. Remove instructions to choose branches from the question list. Omit post-call answer extraction for this version unless it can reproduce the verified slots exactly. A supplied answer map is cross-checked and a disagreement can withhold a response.

1. Add a string input `boli_run_id` and exclude it from the model context. Boli supplies this opaque invitation UUID per phone recipient or rehearsal. Use Sarvam's [HTTP tool configuration](https://docs.sarvam.ai/voice-agents/build/tools/https-tool) to create `survey_turn` for **During conversation**. Use POST to the public origin plus `/api/sarvam/turn`, JSON and Bearer authentication backed by a Sarvam secret matching `SARVAM_TOOL_SECRET`.
2. Map the fields below. Use the variable picker for system values. Send only these keys, keeping the body under 16 KiB. Never pass an owner ID, phone number or API key as an argument.
3. In the builder, choose **Test → Sarvam agent → Sarvam console test** to create a practice run for 20 minutes. Test the tool using that ID and an isolated interaction ID. Select `@next_turn` as the response field. It carries the full decision as JSON, including every choice, even when a later question has a different number of options. Bind both IDs to the runtime variables before saving. Create a fresh practice run for each Test chat. Keep the same interaction ID throughout each conversation.

| Request field | Source |
| --- | --- |
| `boli_run_id` | Input variable `@boli_run_id` supplied by Boli. |
| `interaction_id` | Sarvam call context **Interaction ID**. The first invocation binds the session. |
| `action` | One of `start`, `language`, `answer`, `skip`, `repeat`, `correct`, `decline`, `withdraw`, `stop`, `opt_out`. |
| `revision` | Last returned nonnegative integer or decimal string. Start at `0`. |
| `slot` | Current `language`, `permission` or `answer_N` slot. For corrections use the original answered slot. |
| `value` | Answer string up to 2,000 characters. Use canonical choices, `Yes` or `No`, digits, ISO dates, JSON-array strings for lists or verbatim free text as appropriate. |
| `language` | For selection and switches, send the requested language. Leave blank for answers. Use a supported language name or locale code such as `hi-IN`. Leave blank when uncertain. |

Use these instructions for an agent whose greeting asks for a language.

> Call survey_turn after the greeting with action language, slot language, revision 0 and the chosen language. For a simple hello, use the starting language. A greeting never grants permission. Speak the prompt in the returned language. If prompt_language matches language, the prompt is already translated. Translate any remaining foreign wording while preserving numbers and choices. Wait for the respondent. Send answer with the latest revision and slot. Keep speaking the selected language even if the respondent answers in a different language. Map translated choices back to the canonical options. Keep free text verbatim. Only if they explicitly request a switch, use language without an answer. Continue in the new language until they switch again. Preserve permission and all previous answers. Use skip only on explicit request, repeat for unclear speech, language to switch, and correct with the original slot to change an answer. Use decline for refusal, withdraw or stop to end participation, and opt_out for a request never to call again. Never invent answers or choose branches yourself. When done is true, speak the closing prompt briefly and end. If the tool fails, end politely.

For example, if the caller chose Kannada and answers question two in English, send `action=answer`, `slot=answer_2`, the current revision and the answer. The interview continues in Kannada. Follow the returned slot, which may skip a question. For an explicit request to speak Tamil, send `action=language`, `value=ta-IN` and the current slot and revision. The same question returns in Tamil. A language selection alone never grants permission.

Boli reuses saved wording for ordinary numbered questions after a language switch. For unsaved languages and prompts containing consent, notes, ranges or clarification, it uses the operator’s configured [Sarvam translation model](https://docs.sarvam.ai/api-reference/text/translate-text) for switched phone prompts. This can incur translation charges. Only the prompt text and language settings go to Translate. Original choice labels, validation, branching and saved answers remain tied to the pinned survey. Boli reuses translations for matching prompts within a survey. If the service is unavailable, exceeds 1.5 seconds, changes the numbers, or the prompt is too long, the agent receives the original wording with the requested speaking language and translates it. The agent also handles the closing and practice sessions.

If the greeting does not ask for a language, call `start` to fetch the current prompt first. Unused optional fields may be blank or omitted. Boli locks the session per turn. Repeated identical transitions replay their decision, stale submissions return the current prompt and invalid answers prompt clarification. A correction recalculates eligibility and removes invalidated answers.

For example, with separate permission, send `action=language`, `language=Hindi`, `slot=language`, `revision=0`. The tool returns `slot=permission` and `revision=1`. After an explicit yes, send `action=answer`, `value=Yes`, `slot=permission`, `revision=1`. Read the next slot from the response. Include both IDs each time. HTTP 400 indicates malformed arguments. HTTP 404 can mean an expired session or mismatched interaction. Treat HTTP 503 as an unavailable session and end politely.

In **Builder → Tools → Participation**, choose **Ask before the survey** or **Use Q1 for permission**. Q1 must be an unconditional Yes / No field without defaults or validation checks. For an existing unmarked survey, the operator can select **Use Q1 for participation instead of asking twice** at review. Only a positive permission answer opens the survey. A negative answer to an ordinary question follows its normal branch. Decline or withdrawal clears draft entries, turn events and published answers for the run. The terminal marker prevents late results from restoring them. A phone `opt_out` also blocks future Boli dispatches.

## Roll out in stages

### Check without dialing

1. In an isolated environment with no provider credentials, run `bash deploy/verify.sh`. It starts disposable PostgreSQL, runs checks and simulated integration tests, builds the images and checks HTTP readiness. For `bun run check` alone, database tests require a disposable `TEST_DATABASE_URL`. Never point tests at an operational database. See [dispatch](../tests/dispatch.test.ts), [turn](../tests/turns.test.ts), [result](../tests/results.test.ts), [recovery](../tests/reconcile.test.ts) and [rehearsal](../tests/rehearsal.test.ts) coverage.
2. Build a synthetic survey with permission, a required question, a conditional follow-up and a numeric answer. In **Test**, use the local conversation to check branches. Explicitly saved local demos appear in **Responses → Test runs**.
3. With Voice Agents settings and `LIVE_CALLS=false`, select **Test → Sarvam agent → Start rehearsal**. The [SDK proxy](../src/server/rehearsal.ts) uses short-lived 30-second grants, one active rehearsal per account per web process, up to five starts per account per minute and a five-minute session limit. No phone number is dialed. Provider charges may apply. Use synthetic data. Rehearsals do not publish phone responses.
4. Verify the pinned version, microphone, first recognized turn, language changes, interruption, silence and refusal. Change an earlier answer to reopen a skipped question, answer zero, then withdraw. Verify the agent stops, never invents an answer and never repeats permission. Confirm the tool receives valid IDs and the expected sequence of slots. Resolve failures before enabling dispatch.

### Verify one paid call

This check is for the authorized operator with a consenting test recipient. It requires a real line and incurs charges.

1. Set a narrow calling window and low limits. Enable `LIVE_CALLS=true` on web and worker. Check **Call history → Calling limits and opt-outs** for the expected caller suffix, agent version, limits, pending work and sync warnings. Wait for a fresh worker heartbeat and the first successful DND import if enabled. Verify accounts without their own connection cannot place calls and other accounts cannot use the operator line.
2. In **Dashboard** or **Surveys**, choose **Call** beside the saved survey. Review the version, destination, language and permission mapping. Confirm permission to contact this recipient, then choose **Place paid call** once. The respondent separately agrees to participate during the conversation.
3. Observe the status for this request. Refresh reads the existing record. The owner-scoped `GET /api/workspace/calls/:id` also works after the call falls outside the latest 100 entries. Compare the actual conversation and Sarvam attempt against Call history and **Responses → Calls**. Check language, question order, skipped fields, zero values, duration and a single saved response.
4. Pause rollout if speech is missing, the wrong question is asked, evidence conflicts or the outcome is uncertain. Once verified, use **Call campaigns → Review calls** for a small approved list, confirm the window and cost, then **Schedule paid calls**. Inspect **History** for rejected rows and follow the response count to the filtered results. Check provider spend and reconcile unresolved attempts before increasing limits.

### Manage opt-outs

**Sarvam DND import is one-way and additive.** With live dispatch and `SARVAM_DND_SYNC=true`, the worker reads the workspace [DND export](https://docs.sarvam.ai/voice-agents/deploy/campaigns/dnd) about every three minutes. It hashes the `phone_number` column for the configured owner. An error or a successful sync ten minutes old pauses dispatch. Removing a provider entry leaves the local block intact.

**Call history → Calling limits and opt-outs → Block number** adds a local suppression. Local blocks apply to direct calls and lists even when provider import is disabled. Boli never writes blocks back to Sarvam. For a list already handed off, immediately review the campaign, pause it where possible and update Sarvam's DND list separately. Verify the result there. Boli cannot revoke an accepted dial.

## Investigate delivery and results

### Dispatch stages

The [web reservation](../src/server/dispatch.ts) binds the request ID to the operator, survey content, participation setting, agent route, window and recipient hashes. An identical request returns existing status. Changed content under the same ID is rejected. Each recipient gets a random run ID, also used as the campaign `user_identifier`. The [worker](../src/server/dispatch-worker.ts) checks eligibility again before each write, including suppressions, conflicting reservations, current limits and route. Direct approval expires after two minutes. Campaign approval expires ten minutes after review or 20 seconds before the window starts, whichever is earlier.

| Observation | Operator action |
| --- | --- |
| Queued or leased | Check heartbeat, calling hours, budget and suppression state. A 60-second lease can be reclaimed before the sending checkpoint. |
| Sending or submitted | The worker commits `sending` before each external write. Wait for evidence. Campaign creation and cohort upload are separate writes, followed by read-only polling. |
| Blocked or rejected | Review the recorded reason. Correct the issue and obtain fresh approval before another submission. |
| Uncertain or missing receipt | A timeout, ambiguous response or crash after the checkpoint may follow a successful write. Check Sarvam and Analytics. Never redial, re-upload or bypass the hold with a new ID. The worker does not replay a possibly accepted write. |
| Incomplete import | Check accepted and rejected recipients in Sarvam. Some numbers may still be called. Polling can end in review if the outcome remains unresolved beyond the window plus 24 hours. |

### Verify callbacks and recovery

* Direct [instant results](https://docs.sarvam.ai/api-reference/instant-outbound/webhook-payload) POST to `/api/sarvam/result` with a per-request metadata token. A verified callback can arrive before the dispatch receipt. For new jobs the agent ID and version must match, and any recorded attempt ID must agree.
* [Saved campaign webhooks](https://docs.sarvam.ai/voice-agents/settings/webhooks) POST to `/api/sarvam/campaign`. Preserve `Sarvam-Timestamp`, `Sarvam-Signature` and the unmodified body. Boli verifies HMAC-SHA256 over the Unix timestamp, a period and the raw bytes, within 300 seconds. Signed campaigns reject token-only delivery. Inline campaigns retain their token route.
* The [shared result handler](../src/server/results.ts) deduplicates deliveries in PostgreSQL. A verified campaign event before its cohort receipt records `awaiting_cohort` and returns HTTP 503. Recovery requires redelivery or matching Analytics evidence. The inbox stores fingerprints and identifiers, so it cannot replay raw events. Unmatched callbacks return 403. Acknowledgement alone does not imply a published response.
* The [reconciliation worker](../src/server/reconcile.ts) reads [outbound attempts](https://docs.sarvam.ai/api-reference/analytics/attempts) about every five minutes when Voice Agents settings validate, including while sending is off. It skips debug calls, reads 250 rows per page with a 15-minute overlap, rescans 48 hours initially and daily, and catches up in windows up to three days. The cursor advances after all pages succeed. Failed reads back off with jitter and respect `Retry-After`.
* Match direct attempts by exact attempt ID or registered `boli_run_id`. Campaign recovery uses exact campaign and cohort identifiers and the registered recipient UUID. Analytics can establish a missing cohort binding for a known campaign. Never match by a phone suffix or approximate timestamp. If identifiers are missing, review provider evidence manually and leave the send on hold.

### Interpret the result

Call history records attempts. [Responses](../src/server/responses.ts) requires a connected call and at least one substantive respondent answer. [Validation](../src/server/turns-result.ts) excludes permission, notes, hidden fields and calculations from the count. Earlier rows with no quality label remain eligible under the substantive-answer check. Duplicate deliveries cannot publish another response for the same invitation. Later evidence can fill missing values, while stale events leave verified answers intact.

| Evidence | Interpretation |
| --- | --- |
| Connected with no usable answers | Excluded. An empty map does not prove silence or refusal. The direct callback can independently indicate no recognized user words. |
| Permission only, declined or withdrawn | Excluded. Withdrawal takes precedence over subsequent deliveries. |
| Invalid extraction, conflicting final answers or speech evidence contradicting answers | Withhold from Responses for review. Check the original question slots and provider evidence. |
| Verified answers, interrupted survey or provider partial completion | Include as partial. |
| Verified answers through the eligible end | Include as complete. A valid zero or ordinary No counts. |

## Retention and rollback

* Single and bulk calls allow 0–3 automatic retries with a minimum delay of 5, 15, 30 or 60 minutes. The forms default to two retries after 30 minutes. API requests without settings use zero. Each verified busy or unanswered attempt can have one successor. Boli rechecks the survey, agent, calling hours, opt-outs, line and daily budget before sending. An active conversation can continue after the initial dialing window.
* Call history links each attempt and its time. Call again requires the original number and fresh permission. A successful manual reservation replaces the pending retry and defaults to zero further retries.
* Without retries, the worker clears encrypted destinations at direct dial or cohort upload. With retries enabled it retains the encrypted number until a non-retryable outcome, suppression, replacement, or at most 24 hours past that attempt’s dialing window. Blocked, rejected and uncertain jobs clear destinations. The expiry loop runs every 30 seconds, including when sending is disabled.
* Hourly cleanup removes expired practice turn sessions, phone turn sessions seven days after expiry and result inbox entries after 30 days. Practice sessions expire after the five-minute limit plus two minutes. Phone sessions expire 24 hours after the reserved window ends. Turn events cascade with the session. A late tool-mode result without its session cannot be verified.
* Saved responses, explicitly saved tests, call history, jobs, invitation hashes, local blocks and backups have no general automatic purge here. Set an access and retention policy for these records and for the provider's copies. Responses lists every phone attempt. The worker automatically imports available transcripts and WAV recordings (up to 24 MiB) for calls with Sarvam interaction IDs, including historical calls. Missing files retry every five minutes for the first day and daily afterwards. Only the survey owner can access them in Responses or Call history. Obtain recording and retention permissions before calling. Boli encrypts these copies using keys derived from SARVAM_DISPATCH_KEY. Preserve that key when restoring backups. Declines and withdrawals remove saved media from the active database. Calls marked for review stay outside validated response totals. Boli can derive speech evidence from a callback without storing its transcript.

**Stop procedure.** Freeze approvals, set `LIVE_CALLS=false` on both processes and redeploy. Check all replicas and any in-flight writes. Inspect [campaign state in Sarvam](https://docs.sarvam.ai/voice-agents/deploy/campaigns/campaign-lifecycle) immediately and pause or cancel affected work there with operator approval. The switch stops new dispatches and campaign polling. It cannot cancel accepted provider work. Keep verified callbacks, tool credentials and Analytics recovery available. Disable rehearsal separately with `SARVAM_REHEARSAL=false` if needed.

**Rollback.** Reconcile uncertain jobs and allow stale approvals to expire. Revert web and worker together to a schema-compatible release, and restore the matching agent version and tool mode for future work. Reverting code does not undo a migration. Verify restore procedures on an isolated database with outbound traffic disabled. A restored queue may predate a provider receipt, so reconcile it before enabling the worker to send. Repeat the rehearsal and one consented paid call before reopening campaigns.
