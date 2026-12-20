import { z } from "zod";
export const keys = z
  .array(z.array(z.string().regex(/^([ABCD]{1,4}|X)$/)).length(150))
  .length(3);
export function grade(answers: string, key: string[]) {
  const breakdown = key
    .map((k, i) =>
      k === "X"
        ? "D"
        : answers[i] === "-"
          ? "B"
          : k.includes(answers[i])
            ? "C"
            : "W",
    )
    .join("");
  const wrong = breakdown.split("W").length - 1;
  return {
    breakdown,
    wrong,
    raw: breakdown.replace(/[WB]/g, "").length - wrong / 4,
  };
}
export function stats(values: number[]) {
  if (!values.length) throw Error("Empty cohort");
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return {
    mean,
    sd: Math.sqrt(
      values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length,
    ),
  };
}
export function normalize(
  raw: number,
  shift: ReturnType<typeof stats>,
  all: ReturnType<typeof stats>,
) {
  const value = shift.sd
    ? ((raw - shift.mean) / shift.sd) * all.sd + all.mean
    : all.mean;
  return Math.round(value * 100) / 100;
}
