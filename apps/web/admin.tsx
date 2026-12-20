import { useState } from "react";
import { motion } from "motion/react";
import { Data, api, session, useAction } from "./api";
export const adminPages = (role: string) =>
  role === "hub"
    ? ["Overview"]
    : [
        "Overview",
        "Applications",
        "Centres",
        "Admit cards",
        "Uploads",
        "Scoring",
        "Objections",
        "Publication",
        "Notifications",
        "Event trace",
      ];
type Seats = {
  roster: number;
  seats: { id: string; district: string; holder: string | null }[];
  cards: { candidate: string; ready: boolean }[];
  jobs: { id: string; status: string }[];
};
type Row = Record<string, string | boolean | number>;
function Table({ rows, fields }: { rows: Row[]; fields: string[] }) {
  return !rows.length ? (
    <p className="mt-4">No records yet.</p>
  ) : (
    <div className="overflow-auto mt-5">
      <table>
        <thead>
          <tr>
            {fields.map((f) => (
              <th key={f} className="capitalize">
                {f}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {fields.map((f) => (
                <td key={f}>
                  {f === "summary" && r[f] ? (
                    <details>
                      <summary>Fields</summary>
                      <code>{JSON.stringify(r[f])}</code>
                    </details>
                  ) : (
                    String(r[f] ?? "—")
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function Admin({ page }: { page: string }) {
  const { busy, act, notice } = useAction();
  const [trace, search] = useState("");
  function post(path: string, body: unknown = {}) {
    void act(async () => {
      await api(path, body);
    }, "Request accepted");
  }
  if (session?.role === "hub")
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget).get("file") as File;
          void act(async () => {
            const bytes = new Uint8Array(await f.arrayBuffer());
            const sha = async (b: Uint8Array<ArrayBuffer>) =>
              Array.from(
                new Uint8Array(await crypto.subtle.digest("SHA-256", b)),
                (v) => v.toString(16).padStart(2, "0"),
              ).join("");
            const parts = Math.ceil(bytes.length / 200000);
            const { id } = await api<{ id: string }>("evaluation/uploads", {
              parts,
              digest: await sha(bytes),
            });
            for (let i = 0; i < parts; i++) {
              const piece = bytes.slice(i * 200000, (i + 1) * 200000);
              await api("evaluation/uploads/" + id, {
                index: i,
                data: btoa(
                  Array.from(piece, (b) => String.fromCharCode(b)).join(""),
                ),
                digest: await sha(piece),
              });
            }
          }, "Queued for review or ingestion");
        }}
      >
        <label>
          Encoded simulator sheet
          <input type="file" name="file" accept="image/png" required />
        </label>
        <button className="primary my-4" disabled={busy}>
          Upload sheet
        </button>
        {notice}
      </form>
    );
  return (
    <div className="space-y-4">
      {notice}
      {page === "Applications" ? (
        <Data<Row[]> path="applications/applications">
          {(rows) => (
            <>
              <Table
                rows={rows}
                fields={["id", "status", "districts", "ground", "scribe"]}
              />
              {rows
                .filter((r) => r.status === "pending")
                .map((r) => (
                  <button
                    key={String(r.id)}
                    className="secondary"
                    onClick={() => post("applications/reconcile/" + r.id)}
                  >
                    Reconcile {r.id}
                  </button>
                ))}
            </>
          )}
        </Data>
      ) : page === "Objections" ? (
        <Data<Row[]> path="evaluation/objections">
          {(rows) =>
            rows.length ? (
              rows.map((row) => (
                <article
                  className="py-4 border-b border-slate-200"
                  key={String(row.id)}
                >
                  <b>
                    Version {row.version} · Q{row.question} · {row.state}
                  </b>
                  <p>{row.reason}</p>
                  {row.state === "paid" && (
                    <>
                      <button
                        className="primary"
                        onClick={() =>
                          post("evaluation/objections/" + row.id, {
                            upheld: true,
                          })
                        }
                      >
                        Uphold and refund
                      </button>
                      <button
                        onClick={() =>
                          post("evaluation/objections/" + row.id, {
                            upheld: false,
                          })
                        }
                      >
                        Reject
                      </button>
                    </>
                  )}
                </article>
              ))
            ) : (
              <p>No objections filed.</p>
            )
          }
        </Data>
      ) : page === "Notifications" ? (
        <Data<Row[]> path="publication/notifications">
          {(rows) => (
            <Table
              rows={rows}
              fields={["version", "channel", "target", "state", "attempts"]}
            />
          )}
        </Data>
      ) : page === "Uploads" ? (
        <Data<Row[]> path="evaluation/uploads">
          {(rows) => (
            <>
              {rows
                .filter((row) => String(row.status).startsWith("review:"))
                .map((row) => (
                  <form
                    className="my-3"
                    key={String(row.id)}
                    onSubmit={(e) => {
                      e.preventDefault();
                      post("evaluation/review/" + row.id, {
                        reason: new FormData(e.currentTarget).get("reason"),
                      });
                    }}
                  >
                    <b>
                      {row.status} · {row.id}
                    </b>
                    <label>
                      Reason for excluding this upload
                      <input required minLength={5} name="reason" />
                    </label>
                    <button className="secondary">Close review</button>
                  </form>
                ))}
              <Table rows={rows} fields={["hub", "status", "parts", "id"]} />
            </>
          )}
        </Data>
      ) : page === "Scoring" ? (
        <>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              post("evaluation/keys", {
                keys: [1, 2, 3].map((i) =>
                  String(f.get("s" + i))
                    .trim()
                    .split(/\s+/),
                ),
                expected: Number(f.get("expected")),
                final: f.has("final"),
              });
            }}
          >
            <p>
              Enter 150 space-separated answers per shift. Use AB for multiple
              accepted answers and X for a dropped question.
            </p>
            {[1, 2, 3].map((i) => (
              <label key={i}>
                Shift {i}
                <textarea required name={"s" + i} />
              </label>
            ))}
            <label>
              Expected sheets
              <input required type="number" name="expected" />
            </label>
            <label>
              <input type="checkbox" name="final" />
              Final version
            </label>
            <button disabled={busy} className="primary">
              Start scoring
            </button>
          </form>
          <Data<Row[]> path="evaluation/keys">
            {(rows) => (
              <Table
                rows={rows}
                fields={["version", "expected", "status", "final"]}
              />
            )}
          </Data>
        </>
      ) : page === "Publication" ? (
        <>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              post("publication/publish", {
                version: Number(f.get("version")),
                at: new Date(String(f.get("at"))).toISOString(),
                reason: f.get("reason"),
              });
            }}
          >
            <label>
              Final revision
              <input required type="number" name="version" />
            </label>
            <label>
              Release in your local time
              <input required type="datetime-local" name="at" />
            </label>
            <label>
              Reason
              <input name="reason" required minLength={3} />
            </label>
            <button className="primary">Schedule release</button>
          </form>
          <Data<Row[]> path="publication/revisions">
            {(rows) => (
              <Table
                rows={rows}
                fields={["version", "final", "at", "reason"]}
              />
            )}
          </Data>
        </>
      ) : page === "Event trace" ? (
        <>
          <label>
            Correlation ID
            <input
              value={trace}
              onChange={(e) => search(e.target.value)}
              placeholder="Leave empty for recent events"
            />
          </label>
          {["applications", "examinations", "evaluation", "publication"].map(
            (service) => (
              <details key={service} open>
                <summary className="cursor-pointer font-semibold capitalize">
                  {service}
                </summary>
                <Data<Row[]>
                  path={service + "/events?trace=" + encodeURIComponent(trace)}
                >
                  {(rows) => (
                    <Table
                      rows={rows}
                      fields={[
                        "at",
                        "type",
                        "producer",
                        "consumer",
                        "summary",
                        "redelivered",
                        "state",
                        "correlation",
                        "id",
                        "cause",
                        "attempt",
                        "reason",
                      ]}
                    />
                  )}
                </Data>
              </details>
            ),
          )}
        </>
      ) : (
        <Data<Seats> path="examinations/allocation">
          {(s) => {
            const ready = s.cards.filter((c) => c.ready).length;
            return page === "Centres" ? (
              <>
                <form
                  className="grid sm:grid-cols-2 gap-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    post(
                      "examinations/centres",
                      Object.fromEntries(
                        [...f].map(([k, v]) => [
                          k,
                          ["centre", "district"].includes(k) ? v : Number(v),
                        ]),
                      ),
                    );
                  }}
                >
                  {[
                    "centre",
                    "district",
                    "shift",
                    "capacity",
                    "ground",
                    "scribe",
                  ].map((k, i) => (
                    <label key={k} className="capitalize">
                      {k}
                      <input
                        required
                        name={k}
                        type={i < 2 ? "text" : "number"}
                      />
                    </label>
                  ))}
                  <button className="secondary">Add centre shift</button>
                </form>
                <form
                  className="mt-5 flex items-end gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    post("examinations/cancel", {
                      centre: new FormData(e.currentTarget).get("centre"),
                    });
                  }}
                >
                  <label>
                    Centre to close
                    <input required name="centre" />
                  </label>
                  <button className="secondary text-red-700" disabled={busy}>
                    Close and reallocate
                  </button>
                </form>
                <Table
                  rows={s.seats.map((r) => ({
                    ...r,
                    holder: r.holder ?? "Free",
                  }))}
                  fields={["id", "district", "holder"]}
                />
              </>
            ) : (
              <>
                <h2>
                  {page === "Overview"
                    ? "Allocation and card generation"
                    : "Admit card generation"}
                </h2>
                <p className="mt-3">
                  {ready} cards ready · {s.roster} eligible candidates ·{" "}
                  {s.seats.length} seats
                </p>
                <div
                  role="progressbar"
                  aria-label="Cards ready"
                  aria-valuenow={Math.round((100 * ready) / (s.roster || 1))}
                  className="my-5 h-2 bg-slate-100 rounded"
                >
                  <motion.div
                    className="bg-blue-600 rounded h-full origin-left"
                    animate={{ scaleX: ready / (s.roster || 1) }}
                    transition={{ duration: 0.2 }}
                  />
                </div>
                {page === "Overview" ? (
                  <>
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() => post("examinations/allocate")}
                    >
                      Run allocation
                    </button>
                    <Table rows={s.jobs} fields={["id", "status"]} />
                  </>
                ) : (
                  <Table
                    rows={s.cards}
                    fields={["candidate", "revision", "ready"]}
                  />
                )}
              </>
            );
          }}
        </Data>
      )}
    </div>
  );
}
