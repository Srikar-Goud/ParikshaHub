import { createRoot } from "react-dom/client";
import { useState } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { motion, MotionConfig } from "motion/react";
import {
  Landmark,
  LayoutDashboard,
  ArrowRight,
  IdCard,
  ScrollText,
  ChartNoAxesColumn,
  LogOut,
  ShieldCheck,
  Download,
  CheckCircle2,
  Menu,
  FileText,
} from "lucide-react";
import { Hall } from "./hall";
import {
  api,
  session,
  login,
  client,
  useAction,
  Data,
  type Session,
} from "./api";
import { Admin, adminPages } from "./admin";
import "./style.css";
function Brand() {
  return (
    <div className="flex items-center gap-3 text-xl font-bold tracking-tight">
      <div className="bg-blue-600 p-2 rounded-lg">
        <Landmark size={24} />
      </div>
      ParikshaHub
    </div>
  );
}
function Access({ enter }: { enter: () => void }) {
  const [register, toggle] = useState(false);
  const { act, busy, notice } = useAction();
  return (
    <main className="min-h-screen grid lg:grid-cols-[46%_1fr]">
      <div className="bg-[#102345] text-white flex flex-col justify-between px-7 py-6 lg:p-[10%]">
        <Brand />
        <div className="hidden lg:block pt-16">
          <div className="text-blue-200 text-xs uppercase tracking-[.18em] font-semibold mb-5">
            Saptagiri State Recruitment Board
          </div>
          <div className="text-[clamp(32px,3.3vw,56px)] leading-[1.15] font-semibold tracking-tight">
            Recruitment
            <br />
            examination portal
          </div>
          <div className="mt-6 text-slate-300 text-base max-w-sm">
            Manage your application, download your admit card and review your
            examination results.
          </div>
        </div>
        <div className="hidden lg:block mt-10">
          <Hall />
        </div>
      </div>
      <div className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-[410px]">
          <div className="text-blue-700 font-semibold mb-3 flex gap-2 items-center">
            <ShieldCheck size={18} /> Secure access
          </div>
          <h1>
            {register ? "Create a candidate account" : "Sign in to ParikshaHub"}
          </h1>
          <p className="mt-2 mb-7">
            {register
              ? "Enter your details as shown on your ID."
              : "Use your registered email address to continue."}
          </p>
          <form
            className="space-y-5"
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              void act(async () => {
                const photo = data.get("photo") as File | null;
                const encoded = photo?.size
                  ? btoa(
                      Array.from(
                        new Uint8Array(await photo.arrayBuffer()),
                        (b) => String.fromCharCode(b),
                      ).join(""),
                    )
                  : undefined;
                login(
                  await api<Session>(
                    "applications/" + (register ? "register" : "login"),
                    { ...Object.fromEntries(data), photo: encoded },
                  ),
                );
                enter();
              });
            }}
          >
            {register && (
              <>
                <label>
                  Full name
                  <input name="name" required />
                </label>
                <label>
                  Date of birth
                  <input type="date" name="dob" required />
                </label>
                <label>
                  Photo · PNG up to 440 KB
                  <input type="file" accept="image/png" name="photo" />
                </label>
              </>
            )}
            <label>
              Email address
              <input
                name="email"
                type="email"
                placeholder="name@example.com"
                required
              />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                placeholder={
                  register ? "At least 10 characters" : "Enter your password"
                }
                minLength={10}
                required
              />
            </label>
            {notice}
            <button disabled={busy} className="primary w-full">
              {busy ? "Please wait…" : register ? "Create account" : "Sign in"}
              <ArrowRight size={17} />
            </button>
          </form>
          <div className="text-center border-t border-slate-200 mt-8 pt-5 text-slate-600">
            {register ? "Already registered?" : "New candidate?"}
            <button className="text-blue-700" onClick={() => toggle(!register)}>
              {register ? "Sign in" : "Create account"}
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}
const pages = [
  "Overview",
  "Application",
  "Admit card",
  "Answer keys",
  "Result",
  "Objections",
];
const icons = [
  LayoutDashboard,
  FileText,
  IdCard,
  ScrollText,
  ChartNoAxesColumn,
];
type Application = {
  status: string;
  districts: string[];
  ground: boolean;
  scribe: boolean;
};
type Card = { ready: boolean; revision: number };
type Result = {
  selected: boolean;
  history: {
    version: number;
    marks: number;
    rank: number;
    shift: number;
    wrong: number;
    raw: number;
    reason: string;
    breakdown: string;
  }[];
};
function Candidate({ page, go }: { page: string; go: (p: string) => void }) {
  const { act, busy, notice } = useAction();
  if (page === "Result")
    return (
      <Data<Result | null> path="publication/result">
        {(r) =>
          r ? (
            <>
              <h2>
                {r.selected ? "Selected" : "Not selected"} · Rank{" "}
                {r.history[0].rank}
              </h2>
              {r.history.map((m, i) => (
                <section
                  key={m.version}
                  className="mt-5 border-t border-slate-200 pt-4"
                >
                  <h2>
                    Revision {m.version} · {m.marks.toFixed(2)} marks
                  </h2>
                  <p>
                    Shift {m.shift} · Raw {m.raw} · {m.wrong} wrong ·{" "}
                    {m.reason ?? "Provisional"}
                  </p>
                  {r.history[i + 1] && (
                    <p className="mt-3">
                      Changed questions{" "}
                      {Array.from(m.breakdown, (c, j) =>
                        c !== r.history[i + 1].breakdown[j]
                          ? j +
                            1 +
                            " (" +
                            r.history[i + 1].breakdown[j] +
                            " → " +
                            c +
                            ")"
                          : null,
                      )
                        .filter(Boolean)
                        .join(", ") || "None"}
                      . C correct, W wrong, D dropped, B blank. Marks are
                      standardised against the full cohort.
                    </p>
                  )}
                </section>
              ))}
            </>
          ) : (
            <p>No result has been released for your account.</p>
          )
        }
      </Data>
    );
  if (page === "Objections")
    return (
      <>
        <h2>Challenge a provisional answer</h2>
        <p className="mt-2">
          Each submission costs ₹100. An upheld objection receives a full
          refund.
        </p>
        <form
          className="my-5 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void act(async () => {
              await api("evaluation/objections", {
                version: Number(f.get("version")),
                question: Number(f.get("question")),
                reason: f.get("reason"),
              });
            }, "Objection received. Payment queued.");
          }}
        >
          <label>
            Provisional key version
            <input type="number" required min={1} name="version" />
          </label>
          <label>
            Question number
            <input type="number" required min={1} max={150} name="question" />
          </label>
          <label>
            Reason
            <textarea required name="reason" minLength={5} />
          </label>
          <button className="primary" disabled={busy}>
            Submit and pay ₹100
          </button>
          {notice}
        </form>
        <Data<
          { id: string; version: number; question: number; state: string }[]
        > path="evaluation/objections">
          {(rows) =>
            rows.length ? (
              rows.map((r) => (
                <p key={r.id}>
                  Version {r.version} · Question {r.question} ·{" "}
                  {r.state.replaceAll("_", " ")}
                </p>
              ))
            ) : (
              <p>No objections filed.</p>
            )
          }
        </Data>
      </>
    );
  if (page === "Answer keys")
    return (
      <Data<
        { keys: string[][]; version: number; final: boolean }[]
      > path="evaluation/keys">
        {(runs) =>
          runs.length ? (
            runs.map((run) => (
              <details key={run.version} className="py-3">
                <summary className="cursor-pointer font-semibold">
                  Version {run.version} · {run.final ? "Final" : "Provisional"}
                </summary>
                {run.keys.map((k, i) => (
                  <div key={i} className="my-4">
                    <b>Shift {i + 1}</b>
                    <p className="leading-7">
                      {k
                        .map(
                          (a, j) => j + 1 + ". " + (a === "X" ? "Dropped" : a),
                        )
                        .join("   ·   ")}
                    </p>
                  </div>
                ))}
              </details>
            ))
          ) : (
            <p>Answer keys have not been issued.</p>
          )
        }
      </Data>
    );
  return (
    <Data<Application | null> path={"applications/application/" + session!.id}>
      {(a) => {
        if (page === "Application")
          return a ? (
            <>
              <h2>Payment · {a.status}</h2>
              <p className="my-3">Districts in order of preference</p>
              {a.districts.join(" → ")}
              <p>
                Ground floor {a.ground ? "required" : "optional"} · Scribe{" "}
                {a.scribe ? "required" : "not requested"}
              </p>
            </>
          ) : (
            <form
              className="max-w-lg space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                void act(async () => {
                  await api("applications/apply", {
                    districts: f.getAll("district"),
                    ground: f.has("ground"),
                    scribe: f.has("scribe"),
                  });
                });
              }}
            >
              <h2>District preferences</h2>
              {[1, 2, 3].map((i) => (
                <label key={i}>
                  Preference {i}
                  <input required name="district" list="districts" />
                </label>
              ))}
              <datalist id="districts">
                {["North", "South", "East"].map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </datalist>
              <label>
                <input type="checkbox" name="ground" />
                Ground-floor seating
              </label>
              <label>
                <input type="checkbox" name="scribe" />
                Scribe assistance
              </label>
              <p>
                Submitting requests a simulated ₹500 payment unless a waiver has
                been granted.
              </p>
              {notice}
              <button disabled={busy} className="primary">
                Submit application
              </button>
            </form>
          );
        return (
          <Data<Card | null> path="examinations/card">
            {(card) => {
              if (page === "Admit card")
                return card?.ready ? (
                  <>
                    <button
                      className="primary"
                      onClick={() =>
                        act(async () => {
                          const a = document.createElement("a");
                          a.href = URL.createObjectURL(
                            await api<Blob>("examinations/card?download=1"),
                          );
                          a.download = "admit-card.pdf";
                          a.click();
                          setTimeout(() => URL.revokeObjectURL(a.href), 10000);
                        }, "Download started")
                      }
                    >
                      <Download size={16} /> Download revision {card.revision}
                    </button>
                    <form
                      className="mt-6 space-y-4"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const file = new FormData(e.currentTarget).get(
                          "photo",
                        ) as File;
                        void act(async () => {
                          if (file.size > 450000)
                            throw Error("Choose a PNG under 440 KB");
                          await api("examinations/photo", {
                            photo: btoa(
                              Array.from(
                                new Uint8Array(await file.arrayBuffer()),
                                (b) => String.fromCharCode(b),
                              ).join(""),
                            ),
                          });
                        }, "Old card invalidated. Your replacement is queued.");
                      }}
                    >
                      <label>
                        Replacement photo · PNG
                        <input
                          type="file"
                          required
                          accept="image/png"
                          name="photo"
                        />
                      </label>
                      <button disabled={busy} className="secondary">
                        Replace photo and invalidate old card
                      </button>
                    </form>
                    {notice}
                  </>
                ) : (
                  <p>
                    {card
                      ? "Generating your PDF…"
                      : "No seat has been allocated yet."}
                  </p>
                );
              return (
                <Data<Result | null> path="publication/result">
                  {(result) => {
                    const step = result
                      ? 4
                      : card?.ready
                        ? 3
                        : a && a.status !== "pending"
                          ? 2
                          : a
                            ? 1
                            : 0;
                    return (
                      <>
                        <p className="text-xs font-semibold uppercase tracking-widest mb-2">
                          Current stage
                        </p>
                        <h2>
                          {
                            [
                              "Applications open",
                              "Payment pending",
                              "Awaiting admit card",
                              "Admit card ready",
                              "Result released",
                            ][step]
                          }
                        </h2>
                        <button
                          className="primary my-5"
                          onClick={() => go(pages[[1, 1, 2, 2, 4][step]])}
                        >
                          {
                            [
                              "Start application",
                              "Check payment",
                              "Check status",
                              "View admit card",
                              "View result",
                            ][step]
                          }
                          <ArrowRight size={16} />
                        </button>
                        <div className="border-t border-slate-200 pt-5 space-y-4">
                          {[
                            "Application submitted",
                            "Fee paid or waived",
                            "Admit card issued",
                            "Result published",
                          ].map((s, i) => (
                            <div className="flex items-center gap-3" key={s}>
                              <CheckCircle2
                                size={19}
                                className={
                                  step > i
                                    ? "text-emerald-600"
                                    : "text-slate-300"
                                }
                              />
                              {s}
                            </div>
                          ))}
                        </div>
                      </>
                    );
                  }}
                </Data>
              );
            }}
          </Data>
        );
      }}
    </Data>
  );
}
function App() {
  const [user, set] = useState(session),
    [page, go] = useState("Overview"),
    [open, toggle] = useState(false);
  if (!user) return <Access enter={() => set(session)} />;
  const admin = user.role !== "candidate";
  return (
    <div className="md:flex min-h-screen">
      <aside className="bg-slate-900 text-white md:w-64 shrink-0 p-5">
        <div className="flex justify-between items-center">
          <Brand />
          <button
            className="md:hidden"
            aria-label="Navigation"
            onClick={() => toggle(!open)}
          >
            <Menu />
          </button>
        </div>
        <nav
          className={(open ? "block " : "hidden ") + "md:block mt-8 space-y-1"}
        >
          {(admin ? adminPages(user.role) : pages).map((s, i) => {
            const Icon = icons[i] ?? FileText;
            return (
              <button
                key={s}
                onClick={() => {
                  go(s);
                  toggle(false);
                }}
                className={
                  "w-full justify-start! " +
                  (page === s
                    ? "bg-blue-600"
                    : "text-slate-300 hover:bg-slate-800")
                }
              >
                <Icon size={18} />
                {s}
              </button>
            );
          })}
        </nav>
      </aside>
      <main className="flex-1 min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 flex items-center justify-between px-6">
          <b className="capitalize">{user.role} portal</b>
          <button
            onClick={() => {
              login(null);
              set(null);
              go("Overview");
            }}
          >
            <LogOut size={16} />
            Sign out
          </button>
        </header>
        <motion.div
          key={page}
          initial={{ opacity: 0, y: 5 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18 }}
          className="max-w-5xl mx-auto p-5 md:p-10"
        >
          <p className="mb-2">Saptagiri State Recruitment Board</p>
          <h1 className="mb-6">{page}</h1>
          <section className="panel overflow-auto">
            {admin ? <Admin page={page} /> : <Candidate page={page} go={go} />}
          </section>
        </motion.div>
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <MotionConfig reducedMotion="user">
      <App />
    </MotionConfig>
  </QueryClientProvider>,
);
