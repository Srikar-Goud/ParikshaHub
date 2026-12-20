# Transport and contracts

PostgreSQL Outbox rows are durable history. A relay reads unsent, due rows and waits for a RabbitMQ publisher confirm before flagging each row. All named queues and their .dead counterparts are durable. Messages are persistent JSON. The queue name is the routing key on the default exchange. There is one destination per event.

|v1 type|Producer → queue → consumer|Aggregate and payload|
|---|---|---|
|ChargeRequested|applications → payments → payment|candidate UUID, amount 500|
|Eligible|applications → roster → allocation|candidate UUID, id, name, DOB, ISO application time at, districts, ground, scribe, status|
|Allocate|examinations → allocation → allocation|job UUID, empty object|
|CancelCentre|examinations → allocation → allocation|job UUID and centre name|
|CardMoved|examinations → urgent → card|replacement UUID, candidate, photo, seat|
|MoveReady|examinations → move → notifications|replacement UUID and candidate. Schedules one WhatsApp dispatch.|
|CardRequested|examinations → cards → card|revision UUID, candidate|
|PhotoReplaced|examinations → urgent → card|new revision UUID, candidate and immutable photo object key|
|Seated|examinations → seated → ingestion|candidate, shift and dob|
|Uploaded|evaluation → ingest → ingestion|upload UUID, digest|
|Score|evaluation → score → scoring|candidate, shift, dob. Event version identifies the run|
|Scored|evaluation → results → publication|run ID, three keys, final flag, overall and shift moments, ordered results with digest, candidate, raw, marks, wrong, shift, rank and breakdown|
|ObjectionFee, RefundDue|evaluation → finance → scoring|objection UUID, amount 100|
|Notify|publication → notify → notifications|dispatch key, channel sms or whatsapp|
|DepartmentDue|publication → department → notifications|dispatch key, channel department|

Envelope fields are id (UUID), type, schema (1), aggregate (string), version (integer, default 1), correlation (root ID), cause (event or request ID), at (UTC ISO creation or scheduled delivery time), producer (relay owner), data (object). Zod checks the envelope, queue routing and domain inputs. Some handlers use only the aggregate key and re-read the owning database. Unknown schema versions fail closed. Redelivery does not create a new event ID. Correlation is per command. Allocation and later board commands create new roots. A supplied X-Correlation-ID UUID can link related requests. The admin trace exposes field names, queue, version and status without raw payloads. Started attempts without completion can be compared with later commits.

## Failure sequence

1. Domain mutation and event insertion share one transaction. Before commit both roll back. After commit the relay can recover unsent work.
2. Loss of a confirm or crash after confirm but before marking sent can publish twice. Inbox insertion with a unique event ID and the consumer mutation commit together. The consumer acknowledges only after this transaction, or after confirming a retry/dead copy. A crash before acknowledgment can therefore redeliver a committed event without repeating the database effect.
3. Queue prefetch is one per consumer channel. Card and urgent have separate channels. Handler exceptions wait 250, 500, 1,000 and 2,000 ms before confirmed republication, then route to queue.dead. A crash during the in-memory wait leaves the original unacknowledged. A broker redelivery after process death doesn't increment the explicit retry header. Poison process crashes can therefore repeat. The delivery ledger counts received attempts separately from this header.
4. Database rollback cannot undo an HTTP charge or object PUT. Retry the same provider operation and object key. Orphan files require reconciliation. A repeated immutable revision is externally visible only after its ready flag commits. Delivery is at least once.
5. For external delivery, business retries are scheduled through new outbox rows, starting at 300 ms, doubling to one hour, capped at 40 attempts including receipt polls. Terminal business failures remain in Dispatch as failed. Transport failures use the regular dead queue. The simulator uses an atomic Redis sorted-set window of 100 new SMS operations per rolling second. Redis loss can reset this window.

## Signed calls

The bundled provider owns payment, receipt and department simulator data. The local demo reads the generated key from /keys/secret with surrounding whitespace removed. For each signed POST, encode the path without query immediately followed by JSON.stringify(body), UTF-8. Sign using HMAC-SHA256 and send lowercase hexadecimal in X-Signature. Both parties preserve JSON property order. A different deployment should provision a separate key per department, rotate keys and use TLS. The simulator shares a local key and stores receipt IDs durably for replay protection.

The POST /department receiver verifies the signature with a constant-time comparison before accepting {id,version,target,selected,reason}. Here target is board and selected is a sorted list of candidate UUIDs. Store the selection snapshot under the unique id and return {id,status:"delivered"} on initial and repeated acceptance. A receiver projecting current state should prefer the highest version when delivery is reordered. POST /failures controls a simulated outage and SMS loss interval. It requires a board administrator. This models one board-wide endpoint. Per-post partitioning and real department provisioning remain open.
