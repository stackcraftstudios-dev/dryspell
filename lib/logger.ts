/**
 * Safe structured logger.
 * Strips potentially sensitive keys (tokens, secrets, bodies, subjects, snippets)
 * so email content and credentials can never appear in logs.
 */

const BLOCKED_KEY_PATTERN = /(token|secret|password|authorization|cookie|body|subject|snippet|content|api_?key)/i;

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[truncated]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
    };
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (BLOCKED_KEY_PATTERN.test(key)) {
        out[key] = "[redacted]";
      } else {
        out[key] = sanitizeValue(val, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

type LogLevel = "info" | "warn" | "error";

function emit(level: LogLevel, event: string, context?: Record<string, unknown>): void {
  const payload = {
    ts: new Date().toISOString(),
    level,
    event,
    ...(context ? (sanitizeValue(context) as Record<string, unknown>) : {}),
  };
  const line = JSON.stringify(payload);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.info(line);
  }
}

export const logger = {
  info: (event: string, context?: Record<string, unknown>): void => emit("info", event, context),
  warn: (event: string, context?: Record<string, unknown>): void => emit("warn", event, context),
  error: (event: string, context?: Record<string, unknown>): void => emit("error", event, context),
};
