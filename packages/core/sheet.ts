import { createHash } from "node:crypto";
import { PNG } from "pngjs";
import { z } from "zod";
export const digest = (b: Buffer) =>
  createHash("sha256").update(b).digest("hex");
export const answers = z.string().regex(/^[ABCD-]{150}$/);
export function decode(bytes: Buffer) {
  if (
    bytes.length < 24 ||
    bytes.readUInt32BE(16) !== 200 ||
    bytes.readUInt32BE(20) !== 152
  )
    throw Error("Unexpected image dimensions");
  const { data } = PNG.sync.read(bytes);
  const text = String.fromCharCode(
    ...Array.from({ length: 186 }, (_, i) => data[i * 4]),
  );
  return {
    candidate: z.uuid().parse(text.slice(0, 36)),
    answers: answers.parse(text.slice(36)),
  };
}
