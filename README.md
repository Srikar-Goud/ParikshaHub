# ParikshaHub

Local examination management for the fictional Saptagiri State Recruitment Board. Applications, seat assignment, PDF generation, scanned sheets, objections, scoring and publication run against real local infrastructure. External payment, delivery, scanning and department systems are simulators.

**Updated deadline** 20 December 2026, 5 PM IST. Public deployment is not required under the updated instructions. No live URL or paid infrastructure. **Walkthrough video:** recorded locally; final shortened video link will be supplied with the assessment submission.

## Start with Docker Compose

Use Docker with the Compose v2 plugin and Linux containers. In a fresh clone, from the directory containing docker-compose.yml, run

```sh
docker compose up -d --wait --wait-timeout 600
```

First start downloads images, npm packages and Prisma engines. No host Node, .env file or database setup is required. Use an ordinary Docker storage driver with sufficient free disk. Local ports 3000 and 3101–3105 must be free. The setup container builds the locked workspaces into a shared volume, deploys migrations and seeds the candidate. It should exit 0. If setup fails, inspect `docker compose logs setup postgres minio`. After changing source, run `docker compose down` followed by the start command to rebuild the shared bundle. Keep the named volumes. Removing them loses all local records.

Open [ParikshaHub](http://localhost:3000). Show the generated demo passwords locally with

```sh
docker compose run --rm --no-deps tests node dist/scripts/demo.js --show
```

|Login|Scope|
|---|---|
|candidate@demo.test|Starts without an application. Submit preferences and follow your own card and result.|
|admin@demo.test|Manage centre shifts, allocations, appeals, keys, review, publication and trace inspection.|
|hub@demo.test|Upload encoded simulator PNGs.|

These are the three interactive roles inferred from the brief. Department delivery uses signed service calls. Passwords are generated per installation. Do not share terminal output or volume contents. The assessment PDF is excluded from the repository. On a shared computer use separate browser profiles for demo roles.

## Reproduce the evidence

Use a dedicated local dataset. The runner creates new records, triggers real process death and can schedule results or change simulator controls. It assumes control of the entire demo examination. Running it in a database with unrelated applications or uploads can invalidate fixture expectations. To isolate runs, set COMPOSE_PROJECT_NAME before starting and keep ports free.

```sh
docker compose run --rm --no-deps tests npm test
docker compose run --rm --no-deps tests npm run check
docker compose run --rm --no-deps tests npm run lint
docker compose run --rm --no-deps -e SEED=42 tests npm run scenario
docker compose run --rm --no-deps -e OWNER=evaluation tests npx tsx tests/duplicates.ts
docker compose run --rm --no-deps -e OWNER=publication tests node dist/tests/release.js
```

Run the release check once per fresh final key. It schedules that revision two seconds ahead, checks the early response, then verifies every subject's two key histories. The candidate account is independent of generated users. For a portal walkthrough, use [the demo sequence](docs/walkthrough.md).

For a single scenario append its number, for example `docker compose run --rm --no-deps tests npm run scenario -- 4`. Default order is 1, 2, 4, 7, 10. Additional tests are 3 (closure), 5 (photo), 9 (objection), 11 (scoring crash), 13 (delivery and department outage) and 16 (corrupt scan). Scenario 12 uses the separate release and load commands below. Run each extra on a clean project or after the default sequence. Use small nonnegative integer seeds. Synthetic identities are namespaced with a new UUID per invocation to avoid collisions, so UUIDs, timestamps and total accumulated counts vary. The seed controls fixture variation, not wall time or generated IDs.

### Card and result load tests

After the default suite, test concurrent card downloads while replacing nine synthetic photos. This command invalidates the prior cards for the selected fixtures. Use it only on the dedicated synthetic cohort.

```sh
docker compose run --rm --no-deps -e OWNER=examinations -e USERS=8 -e ROUNDS=12 tests npx tsx tests/load/cards.ts
```

See [raw card counters](docs/evidence/cards.json).

After the release check, export short-lived test tokens to a private Docker volume. CANDIDATES caps the sample at the number of published rows. Then stop the scoring side and run k6. Change USERS and DURATION to repeat the measurement.

```sh
docker compose run --rm --no-deps -e CANDIDATES=19 accounts
docker compose stop scoring ingestion evaluation
docker compose run --rm --no-deps -e USERS=12 -e DURATION=10s load
docker compose start evaluation ingestion scoring
```

The recorded 19-subject warm-cache runs are in [operations](docs/operations.md). Treat these as development measurements. They establish neither 900,000-subject capacity nor a production lookup SLA.

### Worker operations

```sh
docker compose up -d --no-deps --scale card=3 card
docker compose logs -f card
docker compose kill -s SIGKILL card
docker compose start card
docker compose up -d --no-deps --scale card=1 card
docker compose exec rabbit rabbitmqctl list_queues name messages_ready messages_unacknowledged
```

The kill command above targets every replica of that service. To terminate only the first, use `docker kill --signal=KILL $(docker compose ps -q card | head -n 1)` in a POSIX shell, then start the stopped replica with Compose. The scenario runner's one-shot worker kill is synchronized to an uncommitted delivery. Independent process names are payment, allocation, card, ingestion, scoring and notifications. Do not scale a fixed-port API without adding a router.

## Architecture and evidence

|Port|Owner|
|---|---|
|3101|Applications, identity, fees|
|3102|Simulated gateway, SMS, WhatsApp and department|
|3103|Examinations, seats and cards|
|3104|Evaluation, uploads, keys and objections|
|3105|Publication read model, releases and dispatch|

PostgreSQL owns durable state. RabbitMQ transports at-least-once events between independently restartable processes. Redis holds cache, counters and simulator controls. MinIO stores private objects. The React portal proxies requests to Express. This is a local assessment system. Do not expose it to an untrusted network.

* [Requirements, decisions, invariants and gaps](docs/solution.md)
* [Live verification ledger](docs/progress.md)
* [OpenAPI 3.1](docs/openapi.yaml)
* [Events, retries and signed webhook verification](docs/events.md)
* [Operations, costs and measurements](docs/operations.md)
* [Three-minute walkthrough plan](docs/walkthrough.md)

The board-scale scenarios remain scaled down. Review the limitations before presenting. The source is available in this public repository. No public application deployment is required or claimed.
