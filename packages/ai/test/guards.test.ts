import { describe, expect, it } from "vitest";
import { sanitizeAssistantOutput, validateCitations } from "../guards";

describe("guards", () => {
  it("strips links and markup", () => {
    expect(sanitizeAssistantOutput("hi <b>x</b> https://evil.example")).toBe("hi x [link removed]");
  });
  it("rejects uncited sentences", () => {
    const id = "11111111-1111-1111-1111-111111111111";
    expect(validateCitations(`Knows Python [fact:${id}].`, new Set([id])).ok).toBe(true);
    expect(validateCitations("Knows Python.", new Set([id])).ok).toBe(false);
  });
});
