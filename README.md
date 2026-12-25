# Boli

Voice-first multilingual surveys and data collection for the [Sarvam Year-End Hackathon](https://www.sarvam.ai/year-end-hackathon#tracks).

Bun runs the TypeScript API (Hono) and serves the React client built with Vite. PostgreSQL 17 stores data on a named volume. The API applies numbered SQL files from `db/migrations` under a transaction lock before listening.

## Local development

Install Bun 1.5.0 and Docker Compose v2. From a fresh clone run

```sh
cp .env.example .env
bun install --frozen-lockfile
docker compose -f compose.yml -f compose.local.yml up -d --wait db
bun run dev
```

Open http://localhost:5173. Vite forwards `/api` to Bun on port 3000. Postgres listens locally on 55432. Run `bun run db:migrate` to apply migrations independently. To run the production image locally, stop the dev server and use `docker compose -f compose.yml -f compose.local.yml up --build --wait` on port 3000.

## Verification and deployment

- `bun run check` runs Biome, TypeScript, Bun tests and the client build. Database integration tests require a disposable `TEST_DATABASE_URL`.
- `bash deploy/verify.sh` runs the full CI suite, including a fresh Postgres instance, migrations, a Docker build and HTTP checks. It reserves loopback ports 55438 and 3308 and removes its temporary stack on exit.
- Pull requests run verification only. A passing push to `main` advances `production` by fast-forward using GitHub Actions. Dokploy watches that branch through its GitHub App, builds `./compose.yml`, and routes traffic to `web:3000`. Check the deployment log and `/api/health` after promotion. The workflow needs no server API key.
- Keep `POSTGRES_PASSWORD` and `BOLI_ADMIN_TOKEN` in the Dokploy Compose environment. Use independent random hex strings of 32 bytes each. The base Compose file publishes no host ports. Never use local example secrets in production.
- To roll back, revert the offending change on main and let verification run again. Keep migrations backward compatible, back up Postgres before schema changes and preserve the volume across releases. Changing the password variable alone cannot rotate an initialized database.
