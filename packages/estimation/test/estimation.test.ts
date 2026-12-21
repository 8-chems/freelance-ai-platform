import { describe, expect, it } from "vitest";
import { criticalPathDuration, estimatePath, pertMean, pertSd } from "../src";

const node = (id: string, min: number, likely: number, max: number) => ({
  id,
  name: id,
  category: "development" as const,
  requiredInputs: [],
  questions: [],
  requiredSkills: [],
  hours: { min, likely, max },
  optional: false,
  maxVisits: 1,
});

describe("estimation", () => {
  it("PERT formulas", () => {
    expect(pertMean({ min: 2, likely: 4, max: 12 })).toBeCloseTo(5);
    expect(pertSd({ min: 2, likely: 4, max: 12 })).toBeCloseTo(10 / 6);
  });
  it("is deterministic with a seed and P80 >= P50", () => {
    const p = [node("a", 4, 8, 16), node("b", 8, 16, 40)];
    const input = { rates: { default: 8000 }, availability: { hoursPerWeek: 20 } };
    const a = estimatePath(p, input);
    expect(a).toEqual(estimatePath(p, input));
    expect(a.effortHours.p80).toBeGreaterThanOrEqual(a.effortHours.p50);
    expect(a.price.p80Cents).toBeGreaterThanOrEqual(a.price.p50Cents);
  });
  it("critical path", () => {
    expect(
      criticalPathDuration([
        { id: "a", duration: 2, dependsOn: [] },
        { id: "b", duration: 3, dependsOn: ["a"] },
        { id: "c", duration: 1, dependsOn: ["a"] },
      ]),
    ).toBe(5);
  });
});
