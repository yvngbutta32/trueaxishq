// Structured logger for TrueAxis HQ.
// Outputs JSON lines to stdout/stderr so log aggregators (Datadog, Loki, etc.)
// can parse them. Set LOG_LEVEL=debug|info|warn|error to control verbosity.
// Set SENTRY_DSN to forward errors to Sentry (requires @sentry/node installed).

type LogLevel = "debug" | "info" | "warn" | "error";

const LEVELS: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const minLevel = LEVELS[(process.env.LOG_LEVEL as LogLevel) || "info"] ?? 20;

function shouldLog(level: LogLevel): boolean {
  return LEVELS[level] >= minLevel;
}

function formatError(err: unknown): Record<string, unknown> {
  if (err instanceof Error) {
    return { name: err.name, message: err.message, stack: err.stack };
  }
  return { message: String(err) };
}

function write(level: LogLevel, message: string, context?: Record<string, unknown>): void {
  if (!shouldLog(level)) return;
  const entry: Record<string, unknown> = {
    timestamp: new Date().toISOString(),
    level,
    message,
    ...context,
  };
  const line = JSON.stringify(entry);
  if (level === "error" || level === "warn") {
    process.stderr.write(line + "\n");
  } else {
    process.stdout.write(line + "\n");
  }
}

export const logger = {
  debug(message: string, context?: Record<string, unknown>) {
    write("debug", message, context);
  },
  info(message: string, context?: Record<string, unknown>) {
    write("info", message, context);
  },
  warn(message: string, context?: Record<string, unknown>) {
    write("warn", message, context);
  },
  error(message: string, context?: Record<string, unknown>) {
    write("error", message, context);
  },
  // Convenience: log an Error object with its stack trace.
  exception(err: unknown, message?: string, context?: Record<string, unknown>) {
    write("error", message || (err instanceof Error ? err.message : String(err)), {
      ...context,
      error: formatError(err),
    });
  },
};

// Optional Sentry integration. If @sentry/node is installed and SENTRY_DSN is set,
// forward errors. This is a no-op when the package is absent.
let sentryModule: any = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  sentryModule = require("@sentry/node");
} catch {
  sentryModule = null;
}

const sentryDsn = process.env.SENTRY_DSN;
if (sentryModule && sentryDsn) {
  sentryModule.init({ dsn: sentryDsn, environment: process.env.NODE_ENV || "development" });
  logger.info("Sentry initialized", { environment: process.env.NODE_ENV || "development" });
}

export function captureException(err: unknown, context?: Record<string, unknown>): void {
  if (sentryModule && sentryDsn) {
    sentryModule.captureException(err, { extra: context });
  }
}

export function captureMessage(message: string, level: LogLevel = "info", context?: Record<string, unknown>): void {
  if (sentryModule && sentryDsn) {
    sentryModule.captureMessage(message, { level, extra: context });
  }
}
