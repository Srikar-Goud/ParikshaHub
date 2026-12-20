import { PNG } from "pngjs";
export function scan(id: string, answers: string) {
  const image = new PNG({ width: 200, height: 152 });
  image.data.fill(255);
  Array.from(id + answers).forEach(
    (c, i) => (image.data[i * 4] = c.charCodeAt(0)),
  );
  for (let i = 0; i < 150; i++) {
    const choice = "ABCD".indexOf(answers[i]);
    if (choice >= 0)
      image.data.writeUInt32BE(255, 4 * ((i + 1) * 200 + choice * 50 + 25));
  }
  return PNG.sync.write(image);
}
