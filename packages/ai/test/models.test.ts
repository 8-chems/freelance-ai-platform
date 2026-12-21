import { describe, expect, it } from "vitest";
import { getEmbeddingModel, getLanguageModel, resolveModel } from "../models";

const geminiEnv = {
  LLM_EXTRACT: "google:gemini-2.5-flash",
  LLM_CHAT: "google:gemini-2.5-flash",
  LLM_PLAN: "google:gemini-2.5-pro",
  LLM_EMBED: "google:text-embedding-004",
  GOOGLE_GENERATIVE_AI_API_KEY: "test-key",
};

describe("model resolution", () => {
  it("parses provider:model from env", () => {
    expect(resolveModel("extract", geminiEnv)).toEqual({
      provider: "google",
      model: "gemini-2.5-flash",
    });
  });

  it("instantiates Google Gemini language and embedding models", () => {
    const chatModel = getLanguageModel("chat", geminiEnv);
    const embedModel = getEmbeddingModel(geminiEnv);
    expect(chatModel.modelId).toBe("gemini-2.5-flash");
    expect(embedModel.modelId).toBe("text-embedding-004");
  });

  it("throws on unsupported providers", () => {
    expect(() => getLanguageModel("chat", { ...geminiEnv, LLM_CHAT: "unknown:foo" })).toThrow(
      /Unsupported LLM provider/,
    );
  });
});
