import { expect, test } from "vitest";
import { grade, normalize, stats, keys } from "../services/evaluation/math.js";
test("multi-answer, blank, wrong and dropped blank", () => {
  expect(grade("B-D-", ["AB", "C", "A", "X"])).toEqual({
    raw: 1.75,
    wrong: 1,
    breakdown: "CBWD",
  });
  expect(keys.safeParse([["A"]]).success).toBe(false);
});
test("population moments, constant shift and rounding", () => {
  expect(stats([1, 3])).toEqual({ mean: 2, sd: 1 });
  expect(normalize(1, stats([1, 1]), stats([3, 4]))).toBe(3.5);
  expect(normalize(1, stats([1, 3]), stats([1, 1, 2]))).toBe(0.86);
});
