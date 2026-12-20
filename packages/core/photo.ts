import { PNG } from "pngjs";
import { z } from "zod";
import { fail } from "./runtime.js";
export function portrait(input: unknown) {
  const photo = Buffer.from(
    z.base64().min(32).max(600000).parse(input),
    "base64",
  );
  if (photo.readUInt32BE(16) > 1024 || photo.readUInt32BE(20) > 1024)
    fail(400, "Photo must be at most 1024 × 1024");
  try {
    PNG.sync.read(photo);
  } catch {
    fail(400, "Invalid PNG");
  }
  return photo;
}
