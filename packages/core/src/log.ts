type Level = "info" | "warn" | "error";
const SECRET = /token|key|password|secret|authorization/i;

export function redact(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, SECRET.test(k) ? "[redacted]" : v]));
}
export function log(level: Level, msg: string, fields: Record<string, unknown> = {}): void {
  console[level](JSON.stringify({ ts: new Date().toISOString(), level, msg, ...redact(fields) }));
}
