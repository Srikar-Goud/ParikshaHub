import { Client } from "minio";
import { secret } from "./runtime.js";
import { buffer } from "node:stream/consumers";
const s3 = new Client({
  endPoint: process.env.MINIO_HOST ?? "minio",
  port: Number(process.env.MINIO_PORT ?? 9000),
  useSSL: false,
  accessKey: "board",
  secretKey: secret,
});
export async function put(key: string, data: Buffer) {
  if (!(await s3.bucketExists("board")))
    await s3.makeBucket("board").catch(async (e) => {
      if (!(await s3.bucketExists("board"))) throw e;
    });
  await s3.putObject("board", key, data);
}
export async function get(key: string) {
  return buffer(await s3.getObject("board", key));
}
