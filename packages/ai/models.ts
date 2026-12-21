import { createGoogleGenerativeAI } from "@ai-sdk/google";

/** Model roles are configured, not hardcoded: env value is "provider:model". */
export type ModelRole = "extract" | "chat" | "plan" | "embed";
const ENV: Record<ModelRole, string> = {
  extract: "LLM_EXTRACT",
  chat: "LLM_CHAT",
  plan: "LLM_PLAN",
  embed: "LLM_EMBED",
};

/** Optional per-request LLM overrides supplied by the client chatbot / MCP caller. */
export type ClientLlmConfig = {
  provider?: string;
  model?: string;
  apiKey?: string;
  extract?: string;
  chat?: string;
  plan?: string;
  embed?: string;
};

/** Merge client-side LLM overrides onto base server env without mutating baseEnv. */
export function mergeLlmEnv(
  baseEnv: Record<string, string | undefined>,
  client?: ClientLlmConfig,
): Record<string, string | undefined> {
  if (!client) return baseEnv;
  const merged: Record<string, string | undefined> = { ...baseEnv };
  const defaultSpec =
    client.provider && client.model ? `${client.provider}:${client.model}` : undefined;
  if (client.extract ?? defaultSpec) merged.LLM_EXTRACT = client.extract ?? defaultSpec;
  if (client.chat ?? defaultSpec) merged.LLM_CHAT = client.chat ?? defaultSpec;
  if (client.plan ?? defaultSpec) merged.LLM_PLAN = client.plan ?? defaultSpec;
  if (client.embed) merged.LLM_EMBED = client.embed;
  if (client.apiKey) {
    const provider = client.provider ?? resolveModel("chat", merged).provider;
    if (provider === "google") merged.GOOGLE_GENERATIVE_AI_API_KEY = client.apiKey;
  }
  return merged;
}

export function resolveModel(role: ModelRole, env: Record<string, string | undefined>) {
  const raw = env[ENV[role]];
  if (!raw) throw new Error(`Missing ${ENV[role]}`);
  const [provider, ...rest] = raw.split(":");
  const model = rest.join(":");
  if (!provider || !model) throw new Error(`Invalid ${ENV[role]} format (expected provider:model)`);
  return { provider, model };
}

function getGoogleProvider(env: Record<string, string | undefined>) {
  const apiKey = env.GOOGLE_GENERATIVE_AI_API_KEY;
  return createGoogleGenerativeAI(apiKey ? { apiKey } : undefined);
}

/** Resolve a text/structured-output model instance for the given role. */
export function getLanguageModel(
  role: Exclude<ModelRole, "embed">,
  env: Record<string, string | undefined>,
) {
  const { provider, model } = resolveModel(role, env);
  if (provider === "google") {
    return getGoogleProvider(env)(model);
  }
  throw new Error(`Unsupported LLM provider "${provider}" for role "${role}"`);
}

/** Resolve an embedding model instance for the "embed" role. */
export function getEmbeddingModel(env: Record<string, string | undefined>) {
  const { provider, model } = resolveModel("embed", env);
  if (provider === "google") {
    return getGoogleProvider(env).textEmbeddingModel(model);
  }
  throw new Error(`Unsupported embedding provider "${provider}"`);
}
