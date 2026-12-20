import "dotenv/config";
import compression from "compression";
import express from "express";
import { createServer } from "http";
import net from "net";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { serveStatic, setupVite } from "./vite";
import { handleStripeWebhook } from "../stripeWebhook";
import { securityMiddleware } from "../security";
import { avatarUploadRouter } from "../avatarUpload";
import { documentUploadRouter } from "../documentUpload";
import { photoUploadRouter } from "../photoUpload";
import { icalRouter } from "../icalExport";
import { startBackgroundJobs, stopBackgroundJobs } from "../backgroundJobs";
import { invoicePdfRouter } from "../invoicePdf";
import { verifyGoogleOAuthState } from "../googleOAuthState";
import { publicApiRouter, trackApiRouter, subApiRouter, assetApiRouter } from "../publicApi";
import { voiceApiRouter } from "../voiceApi";
import { assertSessionSecretConfigured } from "../auth";
import { recordRequest, normalizeRequestLabel } from "./metrics";
import { asyncRoute } from "./asyncRoute";
import { localStorageRouter } from "../localStorageRouter";
import { logger, captureException } from "../logger";

function isPortAvailable(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const server = net.createServer();
    server.listen(port, () => {
      server.close(() => resolve(true));
    });
    server.on("error", () => resolve(false));
  });
}

async function findAvailablePort(startPort: number = 3000): Promise<number> {
  for (let port = startPort; port < startPort + 20; port++) {
    if (await isPortAvailable(port)) {
      return port;
    }
  }
  throw new Error(`No available port found starting from ${startPort}`);
}

async function isDatabaseAvailable(): Promise<boolean> {
  try {
    const { getDb } = await import("../db");
    const db = await getDb();
    if (!db) return false;
    await db.execute("SELECT 1");
    return true;
  } catch {
    return false;
  }
}

async function startServer() {
  assertSessionSecretConfigured();
  const app = express();
  const server = createServer(app);

  // ── Trust proxy: required for correct req.secure and req.protocol behind
  //    reverse proxies (Nginx, Cloudflare, reverse proxy, etc.) ───────
  app.set("trust proxy", 1);

  // ── Gzip/Brotli compression for all responses ────────────────────────────
  app.use(compression({ level: 6, threshold: 1024 }));

  // Zero-cost request observability: normalized (PII-free) labels, no external APM.
  app.use((req, res, next) => {
    const start = process.hrtime.bigint();
    res.on("finish", () => {
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      recordRequest({ label: normalizeRequestLabel(req.method, req.path), status: res.statusCode, ms });
      if (res.statusCode >= 400) {
        logger.warn("Request failed", { method: req.method, path: req.path, status: res.statusCode, ms: Math.round(ms) });
      }
    });
    next();
  });

  // ── Stripe webhook MUST use raw body — register BEFORE express.json() ──────
  app.post(
    "/api/stripe/webhook",
    express.raw({ type: "application/json" }),
    handleStripeWebhook
  );

  // ── Standard body parsers ─────────────────────────────────────────────────
  // 2 MB is sufficient for JSON API calls; file uploads use multipart (avatarUploadRouter/documentUploadRouter)
  app.use(express.json({ limit: "2mb" }));
  app.use(express.urlencoded({ limit: "2mb", extended: true }));

  // ── Security middleware (rate limiting, blocklist, header hardening) ──────
  // Apply full security (rate limiting + headers) to all routes
  // but only count rate limits for /api/ paths to prevent static assets
  // from consuming the per-IP quota and causing 429 on page load
  app.use(securityMiddleware);

  // ── Cache-Control for API responses (no caching) ─────────────────────────
  // Must be registered before every API route so sensitive JSON, documents,
  // portal pages, and upload responses cannot be cached by an intermediary.
  app.use("/api", (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    next();
  });

  // ── Public REST API v1 (Zapier, custom integrations; Bearer-key auth) ────
  app.use("/api/v1", publicApiRouter);
  app.use("/api/track", trackApiRouter);
  app.use("/api/sub", subApiRouter);
  app.use("/api/asset", assetApiRouter);
  app.use("/api/voice", voiceApiRouter);
  app.use(localStorageRouter);

  // ── Health and readiness checks ──────────────────────────────────────────
  // Keep the anonymous health route dependency-free: load balancers need a
  // liveness signal even while a database is restarting, and this response
  // must not disclose integration state. Use /api/ready for deployment checks.
  app.get("/api/health", (_req, res) => {
    res.status(200).json({ status: "ok", timestamp: new Date().toISOString() });
  });

  app.get("/api/ready", asyncRoute(async (_req, res) => {
    const ready = await isDatabaseAvailable();
    res.status(ready ? 200 : 503).json({
      status: ready ? "ready" : "not_ready",
      timestamp: new Date().toISOString(),
    });
  }));

  // ── Avatar Upload ─────────────────────────────────────────────────────────
  // ── CSRF origin guard on cookie-authenticated write surfaces ─────────────
  // SameSite=Lax is the primary defense; this rejects foreign-Origin POSTs
  // before they reach tRPC or the upload handlers (belt and suspenders).
  const { csrfOriginMiddleware } = await import("../security");
  app.use("/api/trpc", csrfOriginMiddleware);
  app.use("/api/upload", csrfOriginMiddleware);
  app.use("/api/photos/upload", csrfOriginMiddleware);

  app.use(avatarUploadRouter);

  // ── Document Upload ───────────────────────────────────────────────────────────────────────────────────────
  app.use(documentUploadRouter);

  // ── Photo Upload (job photos: estimate / wip / finished / receipt) ────────
  app.use(photoUploadRouter);

  // ── iCal Calendar Export ──────────────────────────────────────────────────
  app.use("/api", icalRouter);

  // ── Invoice PDF Download ─────────────────────────────────────────────────
  app.use(invoicePdfRouter);

  // ── Google Calendar OAuth Callback ───────────────────────────────────────
  app.get("/api/google-calendar/callback", asyncRoute(async (req, res) => {
    const { code, state, error } = req.query as Record<string, string>;
    const fallbackOrigin = `${req.protocol}://${req.get("host")}`;

    if (error || !code) {
      return res.redirect(`${fallbackOrigin}/dashboard?gcal_error=${encodeURIComponent(error || "no_code")}`);
    }

    const oauthState = verifyGoogleOAuthState(state || "", process.env.JWT_SECRET || "");
    if (!oauthState) {
      return res.redirect(`${fallbackOrigin}/dashboard?gcal_error=invalid_state`);
    }
    const { userId, origin } = oauthState;

    try {
      const clientId = process.env.GOOGLE_CLIENT_ID;
      const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
      if (!clientId || !clientSecret) {
        return res.redirect(`${origin}/dashboard?gcal_error=not_configured`);
      }

      // Exchange code for tokens
      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: `${origin}/api/google-calendar/callback`,
          grant_type: "authorization_code",
        }),
      });
      const tokenData = await tokenRes.json() as any;

      if (!tokenData.access_token) {
        logger.error("[Google Calendar] Token exchange failed:", tokenData);
        return res.redirect(`${origin}/dashboard?gcal_error=token_exchange_failed`);
      }

      // Get primary calendar ID
      let calendarId = "primary";
      try {
        const calRes = await fetch("https://www.googleapis.com/calendar/v3/users/me/calendarList/primary", {
          headers: { Authorization: `Bearer ${tokenData.access_token}` },
        });
        const calData = await calRes.json() as any;
        calendarId = calData.id || "primary";
      } catch { /* use 'primary' as fallback */ }

      // Save tokens to DB
      const { getDb } = await import("../db");
      const { googleCalendarTokens } = await import("../../drizzle/schema");
      const { eq } = await import("drizzle-orm");
      const { encryptWebhookSecret } = await import("../workflowWebhookDelivery");
      const db = await getDb();
      if (db) {
        const encryptedAccessToken = encryptWebhookSecret(tokenData.access_token);
        const encryptedRefreshToken = tokenData.refresh_token ? encryptWebhookSecret(tokenData.refresh_token) : null;
        const existing = await db.select({ id: googleCalendarTokens.id, refreshToken: googleCalendarTokens.refreshToken })
          .from(googleCalendarTokens).where(eq(googleCalendarTokens.userId, userId)).limit(1);
        // Google can omit refresh_token on reconnect consent; keep the saved one.
        if (existing.length > 0) {
          await db.update(googleCalendarTokens).set({
            accessToken: encryptedAccessToken,
            refreshToken: encryptedRefreshToken ?? existing[0]?.refreshToken ?? null,
            expiresAt: new Date(Date.now() + (tokenData.expires_in || 3600) * 1000),
            calendarId,
            syncEnabled: true,
          }).where(eq(googleCalendarTokens.userId, userId));
        } else {
          await db.insert(googleCalendarTokens).values({
            userId,
            accessToken: encryptedAccessToken,
            refreshToken: encryptedRefreshToken,
            expiresAt: new Date(Date.now() + (tokenData.expires_in || 3600) * 1000),
            calendarId,
            syncEnabled: true,
          });
        }
      }

      return res.redirect(`${origin}/dashboard?gcal_connected=1`);
    } catch (err) {
      logger.exception(err, "Google Calendar OAuth callback error");
      captureException(err, { step: "oauth_callback" });
      return res.redirect(`${origin}/dashboard?gcal_error=server_error`);
    }
  }));

  // ── tRPC API────────────────────────────────────────────────────────────
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
      onError: ({ path, error }) => {
        logger.exception(error, "tRPC procedure failed", { path });
        captureException(error, { path, procedure: path });
      },
    })
  );

  // ── Scheduled / Heartbeat handlers ─────────────────────────────────────────
  const { dailyDigestHandler } = await import("../digestHandler");
  app.post("/api/scheduled/dailyDigest", dailyDigestHandler);

  // ── Static / Vite ─────────────────────────────────────────────────────────
  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  // ── Global Express error handler ─────────────────────────────────────────
  // 4-argument signature is required by Express to recognise this as an error handler
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: Error & { status?: number; statusCode?: number; type?: string }, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    // Body-parser and other client faults carry a 4xx status. Reporting those as
    // 500 turns a malformed request into a phantom server error (and trains
    // clients to retry a request that can never succeed). Honour the real status.
    const status = Number(err?.status ?? err?.statusCode ?? 500) || 500;
    if (status >= 400 && status < 500) {
      const message =
        err?.type === "entity.parse.failed" ? "Malformed JSON body."
        : err?.type === "entity.too.large" ? "Request body too large."
        : status === 400 ? "Bad request."
        : status === 413 ? "Request body too large."
        : "Request rejected.";
      if (!res.headersSent) res.status(status).json({ error: message });
      return;
    }
    console.error("[Server] Unhandled Express error:", err);
    logger.exception(err, "Unhandled Express error", { path: req.path, method: req.method });
    captureException(err, { path: req.path, method: req.method });
    if (!res.headersSent) {
      res.status(500).json({ error: "Internal server error" });
    }
  });

  const preferredPort = parseInt(process.env.PORT || "3000", 10);
  // Production: bind the exact port the platform assigns. Port-scanning is a
  // development convenience only — a production process that silently binds a
  // different port fails health checks and receives no traffic.
  const isProduction = process.env.NODE_ENV === "production";
  const port = isProduction ? preferredPort : await findAvailablePort(preferredPort);

  if (port !== preferredPort) {
    logger.info(`Port ${preferredPort} is busy, using port ${port} instead`);
  }

  server.listen(port, () => {
    logger.info(`Server running on http://localhost:${port}/`);
    startBackgroundJobs();
  });

  // ── Graceful shutdown ─────────────────────────────────────────────────────
  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`[Server] ${signal} received — shutting down gracefully…`);
    stopBackgroundJobs();
    server.close(() => {
      logger.info("[Server] HTTP server closed.");
      // Drain the MySQL pool so in-flight queries finish before exit (a forced
      // exit can leave a half-written statement behind).
      import("../db").then(({ resetDbConnection }) => resetDbConnection()).finally(() => process.exit(0));
    });
    // Force-exit if connections refuse to drain (platforms cap grace periods anyway)
    setTimeout(() => {
      logger.warn("[Server] Graceful shutdown timed out — forcing exit.");
      process.exit(1);
    }, 10_000).unref();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

// ── Process-level error guards ───────────────────────────────────────────────
process.on("unhandledRejection", (reason) => {
  // Log but do NOT crash — a single transient DB error should not take down all users
  logger.exception(reason, "Unhandled promise rejection");
  captureException(reason);
});

process.on("uncaughtException", (err: any) => {
  // Transient network/DB errors should never crash the server
  const isTransient = err?.code === "ECONNRESET" || err?.code === "ETIMEDOUT" ||
    err?.code === "ECONNREFUSED" || err?.code === "EPIPE" || err?.code === "ENOTFOUND";
  if (isTransient) {
    logger.warn("Transient uncaught exception (ignored)", { code: err?.code, message: err?.message });
    return;
  }
  logger.exception(err, "Uncaught exception — exiting for clean restart");
  captureException(err);
  process.exit(1);
});

startServer().catch((error) => {
  logger.exception(error, "Server startup failed");
  captureException(error);
  process.exitCode = 1;
  process.exit(1);
});
