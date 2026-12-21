import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

export const env = createEnv({
  server: {
    DATABASE_URL: z.string().url(),
    S3_ENDPOINT: z.string().url(),
    S3_BUCKET: z.string(),
    AWS_REGION: z.string().optional(),
    BETTER_AUTH_SECRET: z.string().min(8),
    LLM_EXTRACT: z.string(),
    LLM_CHAT: z.string(),
    LLM_PLAN: z.string(),
    LLM_EMBED: z.string(),
    GOOGLE_GENERATIVE_AI_API_KEY: z.string().optional(),
  },
  client: {},
  runtimeEnv: {
    DATABASE_URL: process.env.DATABASE_URL,
    S3_ENDPOINT: process.env.S3_ENDPOINT,
    S3_BUCKET: process.env.S3_BUCKET,
    AWS_REGION: process.env.AWS_REGION,
    BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
    LLM_EXTRACT: process.env.LLM_EXTRACT,
    LLM_CHAT: process.env.LLM_CHAT,
    LLM_PLAN: process.env.LLM_PLAN,
    LLM_EMBED: process.env.LLM_EMBED,
    GOOGLE_GENERATIVE_AI_API_KEY: process.env.GOOGLE_GENERATIVE_AI_API_KEY,
  },
  skipValidation: process.env.SKIP_ENV_VALIDATION === "1",
});
