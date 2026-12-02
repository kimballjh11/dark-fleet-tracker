import { z } from "zod";

const optional = z.string().trim().optional().transform((v) => (v ? v : undefined));

export const envSchema = z.object({
  OPENWATERS_TOKEN: z.string().trim().min(1),
  OPENWATERS_USER_AGENT: optional,
  SUPABASE_URL: z.url(),
  SUPABASE_ANON_KEY: z.string().trim().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().trim().min(1),
  GFW_TOKEN: optional,
});
export type Env = z.infer<typeof envSchema>;

/** Validates at startup. Errors name the variables, never their values. */
export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const r = envSchema.safeParse(source);
  if (r.success) return r.data;
  const names = [...new Set(r.error.issues.map((i) => i.path.join(".")))].join(", ");
  throw new Error(`Missing or invalid environment variables: ${names}`);
}
