# Contributing to Boli

[Project overview](README.md) · [Local setup](SETUP.md#local-development) · [Open issues](https://github.com/SnoozeScript/boli/issues)

You can help by checking a translation, improving a spoken prompt, documenting a setup problem or changing the code. Try the [skills workshop survey](README.md#test-a-branch-without-dialing) with synthetic answers first. It exercises the builder, branching and response storage without provider credentials.

## Report a problem

Search the [issue tracker](https://github.com/SnoozeScript/boli/issues) for the same behavior. Include the smallest survey that reproduces it, the steps, what you expected and what happened. For language issues, include the language, a made-up reply and how a speaker would naturally phrase it. For audio issues, identify the browser and whether you used practice, a published-agent rehearsal or a phone call.

Keep credentials, phone numbers, recordings, participant data and private logs out of public issues and pull requests. Recreate a problem with invented data before sharing a screenshot.

## Find the code

Boli is one Bun project. The browser and server share the TypeScript modules directly under [`src/`](src). Keep these modules usable in both environments. Database connections, provider credentials and paid operations belong in [`src/server/`](src/server).

| If you are changing… | Start here | Related tests |
| --- | --- | --- |
| Fields, validation or branching | [Form rules](src/builder.ts), [builder](src/web/builder/Studio.tsx), [flow editor](src/web/builder/Flow.tsx) | [Builder](tests/builder.test.ts), [flow](tests/flow.test.ts) |
| Dashboard and responses | [Workspace](src/web/Workspace.tsx), [response list](src/web/ResponsesPage.tsx), [response API](src/server/responses.ts) | [Dashboard](tests/dashboard.test.tsx), [surveys](tests/surveys.test.ts) |
| Assistant and documents | [Assistant panel](src/web/builder/Assist.tsx), [tools](src/server/assistant-tools.ts), [draft validation](src/assistant-schema.ts) | [Tools](tests/assistant-tools.test.ts), [documents](tests/document.test.ts) |
| Languages and voice practice | [Supported languages](src/shared.ts), [translation](src/server/translate.ts), [conversation](src/web/builder/conversation.ts) | [Languages](tests/languages.test.ts), [conversation](tests/conversation.test.tsx) |
| Published-agent rehearsal | [Browser SDK](src/web/builder/rehearsal-worker.ts), [WebSocket proxy](src/server/rehearsal.ts) | [Rehearsal](tests/rehearsal.test.ts), [controls](tests/rehearsal-ui.test.tsx) |
| Calling and recovery | [Worker](src/server/worker.ts), [turn decisions](src/server/turns-engine.ts), [callbacks](src/server/results.ts), [recovery](src/server/reconcile.ts) | [Dispatch](tests/dispatch.test.ts), [turns](tests/turns.test.ts), [recovery](tests/reconcile.test.ts) |

The browser starts in [`src/web/main.tsx`](src/web/main.tsx). The [API entry point](src/server/index.ts) connects Hono, Better Auth and PostgreSQL. The [Compose stack](compose.yml) runs the API and worker as separate services.

## Make and verify a change

1. Follow [local setup](SETUP.md#local-development) on a branch off `main`. Keep `LIVE_CALLS=false`. For a UI change, check both a wide window and a phone-sized window.
2. Add or update a focused test under [`tests/`](tests). For a new branching rule, exercise both paths and confirm a skipped field leaves the next answer in its original position. Use simulated providers and synthetic data.
3. For a schema change, follow [database changes](SETUP.md#database-changes). Review the generated SQL and commit it with its [Drizzle metadata](db/migrations/meta).
4. Run the relevant checks below. Keep examples and setup instructions in sync with changes to the interface or configuration.

| Command | What it checks |
| --- | --- |
| `bun test tests/flow.test.ts tests/conversation.test.tsx` | Focused example for question order, validation and corrections |
| `bun run check` | Biome, TypeScript, Bun tests and the production web build |
| `bash deploy/verify.sh` | The [CI checks](.github/workflows/ci.yml), including migrations, database tests, container startup and HTTP checks |

Database tests skip when `TEST_DATABASE_URL` is absent. Use only a disposable database. The [verification script](deploy/verify.sh) creates its own Docker Compose project on loopback ports 55438 and 3308 and removes its containers and volume on exit. Run it in an isolated checkout without provider credentials. See [testing](SETUP.md#testing) for details.

## Open a pull request

Describe the user-visible change, link any related issue and list the checks you ran. For a visual change, include a screenshot with sample data. Mention migrations, new environment settings or anything an operator needs to do during deployment.

Pull requests run verification. A successful push to `main` can promote the release to production. Keep real calls out of contributor testing. The [outbound runbook](docs/outbound-architecture.md) covers operator verification.
