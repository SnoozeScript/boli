# <img src="docs/boli-logo.png" width="64" alt="" align="center"> Boli · बोली · বলি · બોલી

**Multilingual surveys over ordinary phone calls.** A rider can describe a late bus in their own language. The survey team gets an answer tied to the exact question it asked.

[Try the practice survey](https://boli.snoozescript.dev/#demo) · [Create a workspace](https://boli.snoozescript.dev/#signup) · [Build status](https://github.com/SnoozeScript/boli/actions/workflows/ci.yml)

![A caller speaks in her language. Speech bubbles and a waveform lead to a completed survey.](docs/boli.png)

Built for the [Sarvam Year-End Hackathon](https://www.sarvam.ai/year-end-hackathon#tracks) · **Open Initiative**

## Try it in a minute

1. Open the [public demo](https://boli.snoozescript.dev/#demo) and choose Hindi, Tamil or another language. The city bus example switches to the selected language.
2. Start practice. Listen with an available device voice or read each prompt. Type three answers, then review the question and answer pairs.
3. To keep results, sign up first. In the dashboard, choose **Use example** or **New survey**. Run a practice interview, then open **Recent calls** to review the saved response.

The sample includes English, Hindi, Tamil, Telugu, Bengali, Marathi, Gujarati, Kannada, Malayalam, Punjabi, Odia and Assamese. Write custom questions in the intended language. Device voice availability varies. Guest answers stay in the page.

## From a phone call to a response

Boli is for people who can answer a call more easily than they can open a link and type into a form. A caller needs only a phone. An operator chooses the questions, language and a consenting recipient.

| Step | What Boli does |
| --- | --- |
| Prepare | Saves up to ten questions in the signed-in owner's workspace. |
| Call | Sends the questionnaire and starting language to [Sarvam Voice Agents](https://docs.sarvam.ai/api-reference/instant-outbound/create) using the operator's connected number. |
| Collect | Matches the [call result](https://docs.sarvam.ai/api-reference/instant-outbound/webhook-payload) to the original attempt and stores the outcome and ordered answers. |
| Review | Shows the latest 100 attempts and lets the owner filter phone calls and practice runs. |

**Demo status** · Browser practice works without a Sarvam key. Telephony is disabled by default. The integration tests simulate the provider. A real call still needs a configured Sarvam agent and phone connection. [Set up the agent](docs/telephony.md).

## Stack

React and Vite power the interface. The Bun server runs TypeScript and Hono, validates requests with Zod and uses Better Auth for email/password sessions. Drizzle ORM connects to PostgreSQL 17 through Bun SQL. The [schema](src/server/schema.ts) defines account ownership, surveys and attempts.

## Local development

Install Bun 1.5.0 and Docker Compose v2. From a fresh clone run

```sh
cp .env.example .env
bun install --frozen-lockfile
docker compose -f compose.yml -f compose.local.yml up -d --wait db
bun run dev
```

Open http://localhost:5173. Vite forwards `/api` to Bun on port 3309. Postgres listens locally on 55439. Run `bun run db:migrate` to apply migrations independently. To run the production image locally, stop the dev server and use `docker compose -f compose.yml -f compose.local.yml up --build --wait` on port 3309.

## Verification and deployment

- `bun run check` runs Biome, TypeScript, Bun tests and the client build. Database integration tests require a disposable `TEST_DATABASE_URL`.
- `bash deploy/verify.sh` runs the full CI suite, including a fresh Postgres instance, migrations, a Docker build and HTTP checks. It reserves loopback ports 55438 and 3308 and removes its temporary stack on exit.
- Pull requests run verification only. A passing push to `main` advances `production` by fast-forward using GitHub Actions. Dokploy watches that branch through its GitHub App, builds `./compose.yml`, and routes traffic to `web:3000`. CI polls `/api/health` over HTTPS for the expected build fingerprint and a working database query. The workflow needs no server API key.
- Keep `POSTGRES_PASSWORD` and `BETTER_AUTH_SECRET` in the Dokploy Compose environment. Use independent random hex strings of 32 bytes each. Set `PUBLIC_URL` to the exact HTTPS origin without a trailing slash. The base Compose file publishes no host ports. Never use local example secrets in production.
- To roll back, revert the offending change on main and let verification run again. Keep migrations backward compatible, back up Postgres before schema changes and preserve the volume across releases. Changing the password variable alone cannot rotate an initialized database.

## Working on the database

Edit `src/server/schema.ts`, run `bun run db:generate --name=describe_change` and commit the generated SQL and metadata together. The API applies pending Drizzle migrations under a Postgres advisory lock before listening. Run `bun run db:studio` to inspect your local database.

This hackathon build supports password sign-in and sign-out. Email verification, password recovery and automated data retention are not configured. Use synthetic data for demos.
