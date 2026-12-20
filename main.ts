import { cancel } from "./services/examinations/cancel.js";
import { deliver, moved } from "./workers/notifications.js";
import { channels } from "./simulators/channels/index.js";
import { objections, finance } from "./services/evaluation/objections.js";
import { publication, results } from "./services/publication/index.js";
import { evaluation, seated, score } from "./services/evaluation/index.js";
import { ingest } from "./services/evaluation/uploads.js";
import {
  examinations,
  roster,
  allocate,
} from "./services/examinations/index.js";
import { card } from "./workers/card.js";
import { app, cache, cfg, errors, log } from "./packages/core/runtime.js";
import { startBus, type Handler } from "./packages/core/events.js";
import { applications, payment } from "./services/applications/index.js";
import { gateway } from "./simulators/payment/index.js";
const handlers: Record<string, Handler> = {};
switch (cfg.ROLE) {
  case "notifications":
    handlers.move = moved;
    handlers.notify = deliver;
    handlers.department = deliver;
    break;
  case "publication":
    publication();
    handlers.results = results;
    break;
  case "evaluation":
    objections();
    evaluation();
    break;
  case "ingestion":
    handlers.seated = seated;
    handlers.ingest = ingest;
    break;
  case "scoring":
    handlers.finance = finance;
    handlers.score = score;
    break;
  case "examinations":
    examinations();
    break;
  case "allocation":
    handlers.roster = roster;
    handlers.allocation = (tx, e) =>
      e.type === "CancelCentre" ? cancel(tx, e) : allocate(tx, e);
    break;
  case "card":
    handlers.cards = card;
    handlers.urgent = card;
    break;
  case "applications":
    applications();
    break;
  case "gateway":
    gateway();
    channels();
    break;
  case "payment":
    handlers.payments = payment;
    break;
  default:
    throw Error("Unknown role");
}
await cache.connect();
await startBus(handlers);
app.use(errors);
app.listen(Number(process.env.PORT ?? 3000), "0.0.0.0", () =>
  log.info("ready"),
);
