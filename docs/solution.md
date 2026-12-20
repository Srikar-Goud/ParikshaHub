# ParikshaHub engineering decisions

The fictional Saptagiri board has one exam, three papers over two days, 30 districts, about 450 centres and 3,200 posts. The intended 900,000 applicants are a sizing input. The repository demonstrates the core on small cohorts. The updated instructions supersede the PDF deadline and deployment requirement. Submit by **20 December 2026 at 17:00 IST**, without a public deployment.

## Boundaries

```mermaid
flowchart LR
  Browser --> Web[Vite proxy]
  Web --> A[Applications]
  Web --> E[Examinations]
  Web --> S[Evaluation]
  Web --> P[Publication]
  A -->|charge request| Q[(RabbitMQ)]
  Q --> Pay[Payment worker]
  Pay --> G[Local providers]
  Pay --> ADB[(Applications DB)]
  A -->|eligible| Q
  Q --> Alloc[Allocation worker]
  Alloc --> EDB[(Examination DB)]
  E -->|seat and card events| Q
  Q --> Card[PDF worker]
  Card --> M[(MinIO)]
  Q --> Scan[Ingestion worker]
  Scan --> M
  Scan --> SDB[(Evaluation DB)]
  S -->|score and snapshot| Q
  Q --> Score[Scoring and objection worker]
  Score --> SDB
  Score --> G
  Q --> P
  P --> PDB[(Publication DB)]
  P -->|due work| Q
  Q --> Notify[Delivery worker]
  Notify --> G
```

* **Decision 1.** Separate logical databases and login roles on PostgreSQL 16. Each process connects to its owner's database. One Prisma schema template and migration chain provision every database, so some tables remain empty in each. This reduces setup at the cost of coupled schema deployment. The audit runner alone connects to multiple owners. Data crosses the boundary by events and signed provider calls.
* **Decision 2.** Express APIs relay their local outboxes. RabbitMQ offers durable queues, explicit ACKs, confirms and prefetch. No distributed transaction or exactly-once transport. See [event contracts](events.md). Redis is useful for counters, simulator controls and expiring read cache. It cannot settle payments or recover authoritative marks.
* **Decision 3.** A workspace shares one Node build and common configuration, storage, HTTP and messaging helpers under packages/core. main.ts selects a process. Worker handlers that update one domain live with that domain. The standalone PDF and notification handlers live under workers. Simulators share a provider host, while the scanner is a deterministic image generator driven by the scenario runner. Separate queues can make progress independently. Allocation and roster share a process, as do scoring and objection finance.
* **Decision 4.** Prisma transactions, row locks and a transaction-scoped allocation advisory lock handle competing operations. Parameterized SQL is limited to locking and health probes. Object storage is private to the Compose network. An upload writes content before metadata is committed. Failed writes may leave orphan objects. Repeated card generation targets the same revision path.
* **Decision 5.** React, Vite and strict TypeScript provide a small client. TanStack Query handles refetch and retries, Motion signals page and progress changes, Tailwind and Inter provide local styling, and Lucide provides icons. No external UI or identity service. Zod validates requests and events. Pino emits identifiers and error classes. PDFKit and qrcode create printable cards. pngjs reads and writes simulator rasters. Vitest, Supertest, fast-check and k6 each exercise a different boundary.

## Ten invariants and limits

|#|Requirement|Enforcement or remaining risk|
|---|---|---|
|1|Charge the exam fee at most once and refund each upheld challenge once|Application primary key and stable external operation ID. Provider ledger keys are candidate, fee/objection and refund/objection. Pending timeouts query provider truth. Refund ledger rejects mutation. Eventual settlement assumes the provider recovers and dead work is replayed.|
|2|Never exceed centre-shift capacity|Create one Seat per physical slot. Assign by updating the slot under the allocator lock. Unique seat IDs prevent adding the same centre-shift twice.|
|3|One deterministic seat per candidate|Unique holder, then verify the whole plan before writing. Only allocated eligible candidates hold seats. A new application cannot hold one before allocation. If capacity is inadequate, fail the batch with IDs and requested districts.|
|4|No lost or double-scored sheet|Persist chunk hashes and session offsets. Candidate primary key plus unique content checksum and per-version mark key. Preserve conflicting submissions for review. Blob durability assumes retained volumes.|
|5|Explain every mark|Each mark names its original digest and run. A run is both key version and normalisation version, with mean and deviation snapshots. C/W/B/D encode the disposition of every question.|
|6|Only complete final results at the announced time|Board supplies expected count. Validate all three shifts, roster and sheet counts, and unresolved sessions. Last scoring job locks run and atomically ranks, stores moments and emits a snapshot. Release requires final=true and one write-once timestamp. Clock check precedes cache lookup. Board must close admissions and wait for all roster events before starting a run. No global distributed freeze or clock synchronisation.|
|7|Visible numbered corrections|Each scoring run creates a new immutable candidate projection. Scheduling requires a reason. Past published versions are retained. No full correction workflow across departments.|
|8|Superseded cards and selections invalid|Card lookup and QR check require latest revision. Old QR becomes invalid immediately. A downloaded PDF cannot be recalled. The active selection uses the highest released version. No selection credential revocation service.|
|9|Notify through at least one channel without per-channel duplicates|Idempotency keys per target, version and channel. Unknown SMS triggers another channel. Finite retries can exhaust. Guaranteed delivery is impossible under indefinite outage.|
|10|Candidate isolation|Signed one-hour bearer token, scrypt password hashes, server role and subject checks, minimal public QR verdict and no direct storage URLs. Local processes share trust. PostgreSQL trust authentication, a shared demo key, unencrypted loopback HTTP and sessionStorage make this unsuitable for public hosting.|

## Ambiguities resolved

1. Finance trusts the provider's persisted operation, never the callback assertion. An admin grants a full waiver before submission. Otherwise submission starts a ₹500 operation. Provisional objections cost ₹100 per candidate, key version and question. Only the candidate's shift is implied. Objections require a completed provisional run. There is no automated objection deadline or decision-to-key editing.
2. Iterate first choices for everyone before any second choice, then third. Sort by application timestamp and ID. Consume ordinary seats before ground-floor seats before scribe seats, tie by slot ID. Scribe implies ground floor. Previously assigned candidates remain fixed. Greedy allocation can fail despite a feasible global rearrangement. District strings must match exactly. Capacity is per shift. Small fixtures relax the PDF's 200-seat lower bound.
3. Each PNG carries machine-readable ID and 150 responses in the first row and synthetic marks below. This is a scanner simulator, not OCR. All unresolved uploads block a scoring run. An admin can exclude a corrupt duplicate with a reason. A missing sheet still requires a new valid upload. Absence, offline attendance and human transcription remain open.
4. Use population moments over every raw score, including negative scores, in stable candidate order. Score +1 correct, −0.25 wrong, 0 blank, +1 dropped even when blank. Accept any listed letter. Compute `(raw - shiftMean) / shiftSD * overallSD + overallMean`. A constant shift receives the overall mean. Empty shifts block scoring. Round once using JS Math.round(value × 100) / 100, ties toward positive infinity, subject to binary floating point. Order by rounded marks descending, wrong count ascending, DOB ascending then candidate ID ascending. Top 3,200 are selected by default. There are no department quotas in the brief.
5. Treat scheduled time as an instant, with browser local input converted to UTC. A prepared revision is visible on the first read at or after that instant. Avoid a timed cache invalidation race by querying the active version every time. No promise of exact simultaneous network delivery. Gate all provisional score history behind release. Public answer keys alone do not expose individual marks.

## Assessment coverage

|Scenario|Evidence or outstanding work|
|---|---|
|1|Passed timeout, duplicate success at +3600 simulated seconds, conflicting failure and concurrent provider requests.|
|2|Passed scaled seat and accessibility checks, concurrent reruns and randomized plan tests.|
|3|Passed insufficient-capacity rollback and same-shift relocation of three people, reissue, QR invalidation and notification.|
|4|Passed real process death between PUT and commit with a new worker UUID and broker redelivery.|
|5|Passed replacement and QR checks. Separate urgent consumer and relay precedence. Bulk saturation latency unmeasured.|
|6|Passed eight concurrent readers during live regeneration. No full-scale test.|
|7|Passed interrupted request, invalid chunk and cross-hub duplicates. Randomized concurrent ingestion covered.|
|8|Partial. Review and exclusion supported. No 3,000-sheet trial or parallel provisional scoring during review.|
|9|Passed one scaled objection with competing decisions and repeated refunds.|
|10|Passed three answer changes, one drop, three shifts, independent recomputation and released change history.|
|11|Passed scoring SIGKILL and redelivery on revised run.|
|12|Clock gate checked. Warm-cache lookup measured with evaluation stopped. No production peak claim.|
|13|Passed 28-subject simulation with nine silent losses, fallback and a temporary department outage.|
|14|Partial numbered releases. No end-to-end day-long outage and cross-department correction test.|
|15|Offline attendance outstanding.|
|16|Passed corrupt PNG isolation and operator review. Alert is visible in console only.|
|17|Schema version 1 only. No mixed-version migration.|
|18|History retained. No tested destructive rebuild.|

## AI assistance and verification

Codex extracted the emailed PDF, proposed the boundaries, wrote code, generated synthetic fixtures and ran tests. Checks included provider ledger queries, independent moment calculations, original file byte comparison, API access control, SIGKILL and Docker restart evidence. An initial container crash test was rejected when the restart count contradicted its output. See [progress](progress.md) for qualifications. No human review, public upload or video recording is implied.
