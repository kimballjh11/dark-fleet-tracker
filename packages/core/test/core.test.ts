import { describe, expect, it } from "vitest";
import { loadEnv, MAX_AREA_SQ_DEG, redact, ZONES, area } from "../src/index.js";

const good = { OPENWATERS_TOKEN: "t", SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "a", SUPABASE_SERVICE_ROLE_KEY: "s" };

describe("config", () => {
  it("accepts a complete environment and treats blanks as unset", () => {
    expect(loadEnv({ ...good, GFW_TOKEN: " " }).GFW_TOKEN).toBeUndefined();
  });
  it("names bad variables without leaking values", () => {
    expect(() => loadEnv({ ...good, SUPABASE_URL: "not-a-url-hunter2" })).toThrow(/SUPABASE_URL/);
    expect(() => loadEnv({ ...good, SUPABASE_URL: "not-a-url-hunter2" })).not.toThrow(/hunter2/);
  });
});
it("redacts secrets in logs", () => {
  expect(redact({ apiKey: "x", rows: 3 })).toEqual({ apiKey: "[redacted]", rows: 3 });
});
it("keeps all zones inside the token area limit", () => {
  expect(ZONES.reduce((n, z) => n + area(z), 0)).toBeLessThanOrEqual(MAX_AREA_SQ_DEG);
});
