# LiveStar contributor guide

## Product and source

LiveStar is an Arabic/English live-streaming platform with chat, profiles,
follows, promotional DU gifts, PK battles, likes and authorized administration.
The Android app opens the same website inside a Flutter/Kotlin WebView client.
Preserve the existing account and API flows when changing either client.

Work from this directory. The sibling `livestar-android-web-release/` directory
is a staged snapshot. This workspace currently lacks `.git`; inspect available
repository tooling before assuming local Git commands will work. Do not replace
the source with a clone or publish the entire working directory indiscriminately.

## Layout

- `apps/web/`: Next.js App Router, React, TypeScript and Tailwind. Preserve
  `apps/web/AGENTS.md`; read the relevant installed Next.js guides it references
  before web code changes. UI supports Arabic RTL and English LTR.
- `apps/api/src/`: NestJS modules for auth, users, streams, social, DU, battles
  and administration. API routes use `/api/v1`; OpenAPI is development-facing.
- `packages/database/`: Prisma schema/client, PostgreSQL migrations, seed and
  database integration tests. SQL functions enforce important domain rules.
- `packages/money/`: exact monetary arithmetic; historical accounting support
  does not mean real-money purchases or payouts are enabled.
- `apps/mobile/`: separate Flutter project with an owned Kotlin WebView;
  it is not an npm workspace. Read its README for SDK pins and build details.
- `scripts/`, `infra/`, `docs/`: integration/browser checks, deployment and
  operational documentation. `artifacts/` holds ignored verification evidence.

## Local development

Use Node.js `>=22.13 <25`, npm `>=10`, Bash and Docker Compose. From this root:

```sh
if [ ! -f .env ]; then
  cp .env.example .env
fi
source scripts/env.sh
ONNXRUNTIME_NODE_INSTALL=skip npm ci
npm run db:generate
docker compose --profile media --profile mail up -d postgres redis livekit mailpit
npm run db:deploy
npm run dev:live
```

The normal local web address is `http://localhost:3000`, API is
`http://localhost:4001/api/v1`, and Mailpit is `http://localhost:8025`.
Camera/microphone access requires localhost or HTTPS. Real viewing devices must
also be able to reach the configured LiveKit server.

## Verification

- Usual application checks: `npm run build`, `npm run typecheck`, `npm test`.
  `npm run check` also validates the schema and regenerates Prisma.
- Database changes additionally need `npm run db:test` and
  `npm run db:check-static`, with migrations and seed applied to a dedicated
  test database. Do not use a production URL for fixtures or cleanup.
- HTTP/browser tests are separate from `npm test`. Use the relevant
  `test:auth:integration`, `test:live:integration`, `test:du:integration`,
  `test:pk:integration`, `test:profile:integration`, `test:admin:integration`
  or browser script. Read its prerequisites and endpoint overrides first.
- For isolated tests, export `.env.test.example` values in a dedicated shell
  (`set -a; source .env.test.example; set +a`). Start the required local
  dependencies and API/web processes as directed by the test script. Account
  deletion has a direct test: `node --test scripts/account-deletion.browser.test.mjs`.
- Android checks, from `apps/mobile`: `flutter pub get`, `dart format lib test`,
  `flutter analyze`, `flutter test`; then `./gradlew testDebugUnitTest` from
  `android/`. Use the SDK versions in the mobile README and Android workflow.
- Run checks appropriate to the change. Documentation-only edits need link and
  command validation, not the full application or Android build.

## Implementation rules

- Follow existing strict TypeScript, NestJS DTO/service and React hook patterns.
  Validate inputs server-side, bind writes to the authenticated subject and
  enforce permissions server-side. Preserve refresh rotation and Origin checks.
- Keep bilingual labels, RTL layout, mobile widths, loading, failure and retry
  behavior working. Never put credentials in browser code or the native bridge.
- Add new migrations; never rewrite applied migrations or use `prisma db push`
  in place of migration deployment. Keep restricted `DATABASE_URL` separate
  from owner-only `DATABASE_MIGRATION_URL`.
- Use precise integers/decimal strings for balances and money, atomic writes
  and idempotency for spending. Preserve append-only ledger/audit protections.
- DU is free promotional credit. Do not describe it as cash, enable purchases
  or promise withdrawals based on historical accounting tables.
- Preserve WebView origin restrictions, TLS validation, permission scoping and
  background media cleanup. Never bypass browser/network policies to pass tests.

## Release boundaries

The production site is `https://livestar-live-nitq.onrender.com`; source is
`https://github.com/dulyd67-arch/new_liev`. The current hosting budget is zero:
keep the existing free services and do not add paid resources as a routine step.

Local phone-AI files and some local CI changes are unpublished work. The local
conversation model failed semantic readiness checks. Keep the production Android
AI destination disabled until real model quality and the deployed route pass.
Do not claim automated 24-hour hosting or treat model-loading success as readiness.

When available, consult `artifacts/android-release-result.json` and other release
receipts to distinguish working files, published source and deployed behavior.
The mobile README describes the implemented website client. Older phase
documents are historical; verify their scope against current code and receipts.

Release builds are unsigned until the owner's private signing step. Keep keys,
passwords, `.env` values and provider secrets out of public source, CI output and
public archives. Never include the separate private signing backup in an app pack.
Verified build/signature results do not establish physical-device testing or
Google Play publication. Report those states separately and document remaining
store requirements honestly. Preserve unrelated unpublished work when packaging
or deploying a reviewed change.
