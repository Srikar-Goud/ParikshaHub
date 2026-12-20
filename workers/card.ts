import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { buffer } from "node:stream/consumers";
import { z } from "zod";
import { cache, sign } from "../packages/core/runtime.js";
import { get, put } from "../packages/core/storage.js";
import { emit, type Handler } from "../packages/core/events.js";
import { PNG } from "pngjs";
export const card: Handler = async (tx, e) => {
  const id = z.uuid().parse(e.data.candidate);
  const person = await tx.entrant.findUniqueOrThrow({ where: { id } });
  const seat = await tx.seat.findUniqueOrThrow({ where: { holder: id } });
  const code = e.aggregate + "." + sign("qr:" + e.aggregate);
  const qr = await QRCode.toBuffer(
    (process.env.VERIFY_BASE ?? "http://localhost:3103") + "/verify/" + code,
  );
  const pdf = new PDFDocument({
    size: "A4",
    info: { CreationDate: person.at },
  });
  const bytes = buffer(pdf);
  pdf.fontSize(22).text("ParikshaHub   /   Admit card").moveDown();
  pdf
    .fontSize(12)
    .text(person.name)
    .text(id)
    .moveDown()
    .text("Centre: " + seat.centre)
    .text("Shift: " + seat.shift)
    .text("Seat: " + seat.id);
  try {
    pdf.image(
      await get(z.string().optional().parse(e.data.photo) ?? "photos/" + id),
      410,
      130,
      { fit: [90, 110] },
    );
  } catch (err) {
    if (!["NoSuchKey", "NoSuchBucket"].includes((err as { code: string }).code))
      throw err;
    const image = new PNG({ width: 80, height: 100 });
    for (let i = 0; i < 8000; i++) {
      const x = (i % 80) - 40,
        y = Math.floor(i / 80);
      image.data.writeUInt32BE(
        x * x + (y - 34) ** 2 < 400 || x * x + (y - 96) ** 2 < 1250
          ? 0x334155ff
          : 0xe2e8f0ff,
        i * 4,
      );
    }
    pdf
      .image(PNG.sync.write(image), 410, 130, { width: 80 })
      .text("Demo portrait");
  }
  pdf.image(qr, 68, 320, { width: 150 }).text("Scan to verify", 72, 480);
  pdf.end();
  await put("cards/" + e.aggregate, await bytes);
  // Test-only fault after durable object write but before the database commit and ACK.
  if (await cache.getDel("kill:" + id)) {
    await cache.set("killed:" + id, e.id, { EX: 120 });
    process.kill(process.pid, "SIGKILL");
  }
  if (e.type === "CardMoved")
    await emit(
      tx,
      "MoveReady",
      e.aggregate,
      e.correlation,
      { candidate: id },
      e.id,
      e.version,
    );
  await tx.card.update({ where: { id: e.aggregate }, data: { ready: true } });
};
