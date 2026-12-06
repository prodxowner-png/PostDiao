import "server-only";

import { z } from "zod";

const optionalText = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().min(1).optional(),
);

const optionalEncryptionKey = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().regex(/^[\da-f]{64}$/i).optional(),
);

const optionalEmail = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().email().optional(),
);

const defaultText = (fallback: string) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().min(1).default(fallback),
  );

const serverEnvSchema = z.object({
  SUPABASE_SECRET_KEY: optionalText,
  SUPABASE_SERVICE_ROLE_KEY: optionalText,
  APP_MASTER_ENCRYPTION_KEY: optionalText,
  TOKEN_ENCRYPTION_KEY: optionalEncryptionKey,
  GEMINI_API_KEY: optionalText,
  GEMINI_MODEL: defaultText("gemini-3.8-flash"),
  META_APP_ID: optionalText,
  META_APP_SECRET: optionalText,
  INNGEST_EVENT_KEY: optionalText,
  INNGEST_SIGNING_KEY: optionalText,
  OWNER_EMAIL: optionalEmail,
  ADMIN_EMAILS: z.string().default(""),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function getServerEnv(): ServerEnv {
  return serverEnvSchema.parse({
    SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    APP_MASTER_ENCRYPTION_KEY: process.env.APP_MASTER_ENCRYPTION_KEY,
    TOKEN_ENCRYPTION_KEY: process.env.TOKEN_ENCRYPTION_KEY,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_MODEL: process.env.GEMINI_MODEL,
    META_APP_ID: process.env.META_APP_ID,
    META_APP_SECRET: process.env.META_APP_SECRET,
    INNGEST_EVENT_KEY: process.env.INNGEST_EVENT_KEY,
    INNGEST_SIGNING_KEY: process.env.INNGEST_SIGNING_KEY,
    OWNER_EMAIL: process.env.OWNER_EMAIL,
    ADMIN_EMAILS: process.env.ADMIN_EMAILS,
  });
}

export function requireSupabaseAdminKey(): string {
  const env = getServerEnv();
  const key = env.SUPABASE_SECRET_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY;

  if (!key) {
    throw new Error(
      "Set SUPABASE_SECRET_KEY (preferred) or SUPABASE_SERVICE_ROLE_KEY for server-side admin access.",
    );
  }

  return key;
}
