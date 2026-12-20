# Three-minute recording plan

Record locally using synthetic data only. Keep generated credentials, bearer headers, shell history and the secret volume out of the recording. The walkthrough has been recorded locally; the final shortened version is being prepared for submission.

## Prepare before recording

Start a fresh project following README. Sign in as candidate@demo.test. Submit North, South, East with no accessibility requirements. Wait for paid status. Use a separate browser profile for the administrator. Run the default scenario command with seed 42. Its additional North slots seat this demo applicant as well. The scanner includes all seated candidates. Run the release check after both key versions complete. Download the demo candidate's PDF and check QR validity. Save the relevant correlation IDs from Event trace. Prepare a terminal for `docker compose logs -f card` and another for the crash runner.

## Record

* **0:00–0:25** Show the solution diagram. Describe separate PostgreSQL ownership, transactionally recorded work, RabbitMQ redelivery, and immutable files in MinIO.
* **0:25–1:25** Follow the candidate's payment status, eligibility, seat and QR. Switch from the scoring run to the released history. Point to one dropped question, one changed accepted answer and the shift moments. Explain the separate release gate. Show the source and destination event rows for one command. Allocation and scoring start separate correlation roots.
* **1:25–2:35** Run `docker compose run --rm --no-deps tests npm run scenario -- 4`. Show the worker restarting, then the runner's event ID. Look up the corresponding correlation in the card logs. Filter the board trace by that correlation. Explain why the interrupted attempt has no commit, why the second has redelivered=true and why the candidate receives only one current card. The previous release remains an immutable snapshot of the earlier cohort.
* **2:35–2:55** Show the local load table and limitations. Point out the small warm-cache dataset, throughput plateau and the single-provider SMS shortfall. End before three minutes.
