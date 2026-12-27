import express, { Request, Response, NextFunction } from "express";
import type { Server } from "http";
import cors from "cors";
import helmet from "helmet";
import dotenv from "dotenv";
import path from "path";
import { initDb, pool, UPLOAD_DIR } from "./db";
import { accessPool } from "./access/repository";
import { getPoolMetrics, mapResiliencePgError } from "./utils/dbResilience";
import { ensureTroubleBootstrap } from "./irq/troubleBootstrap";
import { ensurePhase3Bootstrap } from "./irq/phase3Bootstrap";

import authRouter from "./routes/auth";
import scanRouter from "./routes/scan";
import videosRouter from "./routes/videos";
import logsRouter from "./routes/logs";
import usersRouter from "./routes/users";
import computersRouter from "./routes/computers";
import dashboardRouter from "./routes/dashboard";
import rolesRouter from "./routes/roles";
import meRouter from "./routes/me";
import masterRouter from "./routes/master";
import irqRouter from "./routes/irq";
import inspectionsRouter from "./routes/inspections";
import importsRouter from "./routes/imports";
import inspectionDashboardRouter from "./routes/inspectionDashboard";
import auditRouter from "./routes/audit";
import appReleaseRouter from "./routes/appRelease";
import networkRouter, { trackApiRequestLoad } from "./routes/network";
import troubleRouter from "./routes/trouble";
import reoccurrenceRouter from "./routes/reoccurrence";
import carsRouter from "./routes/cars";
import scrapRouter from "./routes/scrap";
import qgateChainRouter from "./routes/qgateChain";
import presenceRouter from "./routes/presence";
import sopRouter from "./routes/sop";
import appConfigRouter from "./routes/appConfig";
import { apiStudioAdminRouter, externalApiConsumerRouter } from "./routes/apiStudio";

dotenv.config();
dotenv.config({ path: path.join(__dirname, "../.env") });
dotenv.config({ path: path.join(process.cwd(), "server/.env") });

const app = express();
const PORT = process.env.PORT || 3010;

// Security headers via Helmet (hsts: false for HTTP deployment behind IIS)
app.use(
  helmet({
    hsts: false,
    crossOriginResourcePolicy: { policy: "cross-origin" },
    contentSecurityPolicy: false,
  })
);

// Configurable trust proxy (default: disabled)
const trustProxyEnv = process.env.TRUST_PROXY;
if (trustProxyEnv && trustProxyEnv !== 'false' && trustProxyEnv !== '0') {
  if (trustProxyEnv === 'true') {
    app.set('trust proxy', true);
  } else if (!isNaN(Number(trustProxyEnv))) {
    app.set('trust proxy', Number(trustProxyEnv));
  } else {
    app.set('trust proxy', trustProxyEnv);
  }
}

// Whitelist CORS configuration (NEW-02)
app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (e.g. same-origin, curl, server-to-server)
      if (!origin) {
        return callback(null, true);
      }
      const defaultOrigins = [
        'http://localhost:3010',
        'http://localhost:5001',
        'http://127.0.0.1:3010',
        'http://localhost',
        'https://localhost',
        'capacitor://localhost',
      ];
      const envOrigins = (process.env.CORS_ORIGIN || '')
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean);
      const allowed = new Set([...defaultOrigins, ...envOrigins]);
      if (allowed.has(origin)) {
        return callback(null, true);
      }
      // Untrusted origin: do not send Access-Control-Allow-Origin header
      return callback(null, false);
    },
    credentials: true,
    exposedHeaders: ['Content-Disposition'],
  }),
);

app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));
app.use(trackApiRequestLoad);

// Health check (lightweight liveness — zero DB blocking so load bursts don't cause false restarts)
app.get("/api/health", (_req: Request, res: Response) => {
  res.json({
    status: "online",
    app: "System-QGate Backend API",
    timestamp: new Date().toISOString(),
  });
});

// Readiness check (verifies PostgreSQL connectivity and reports safe pool pressure metrics)
app.get("/api/health/ready", async (_req: Request, res: Response) => {
  const startNs = process.hrtime.bigint();
  try {
    await pool.query("SELECT 1");
    const dbLatencyMs = Number((Number(process.hrtime.bigint() - startNs) / 1_000_000).toFixed(2));
    return res.json({
      status: "ready",
      dbOk: true,
      dbLatencyMs,
      pools: {
        main: getPoolMetrics(pool),
        access: getPoolMetrics(accessPool),
      },
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("Readiness DB check failed:", error instanceof Error ? error.message : error);
    return res.status(503).json({
      status: "degraded",
      dbOk: false,
      pools: {
        main: getPoolMetrics(pool),
        access: getPoolMetrics(accessPool),
      },
      timestamp: new Date().toISOString(),
    });
  }
});

// API Routes
app.use("/api/auth", authRouter);
app.use("/api/scan", scanRouter);
app.use("/api/videos", videosRouter);
app.use("/api/logs", logsRouter);
app.use("/api/users", usersRouter);
app.use("/api/computers", computersRouter);
app.use("/api/dashboard", dashboardRouter);
app.use("/api/roles", rolesRouter);
app.use("/api/me", meRouter);
app.use("/api/master", masterRouter);
app.use("/api/irq", irqRouter);
app.use("/api/inspections", inspectionsRouter);
app.use("/api/imports", importsRouter);
app.use("/api/inspection-dashboard", inspectionDashboardRouter);
app.use("/api/audit-logs", auditRouter);
app.use("/api/app-release", appReleaseRouter);
app.use("/api/network", networkRouter);
app.use("/api/trouble", troubleRouter);
app.use("/api/reoccurrence", reoccurrenceRouter);
app.use("/api/cars", carsRouter);
app.use("/api/scrap", scrapRouter);
app.use("/api/qgate-chain", qgateChainRouter);
app.use("/api/presence", presenceRouter);
app.use("/api/sop", sopRouter);
app.use("/api/app-config", appConfigRouter);
app.use("/api/studio", apiStudioAdminRouter);
app.use("/api/external/v1", externalApiConsumerRouter);

// Note: /uploads is NOT statically exposed to prevent bypassing HMAC-signed URL authorization (NEW-01)

// Serve client static files in production with strict no-cache on entry/SW files
// so Firefox, Chrome, Edge, and PWA clients always load the newest deployed bundle.
const clientDistPath = path.resolve(__dirname, "../../client/dist");
const setNoCacheHeaders = (res: Response) => {
  res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
};
app.use(
  express.static(clientDistPath, {
    setHeaders: (res, filePath) => {
      const base = path.basename(filePath).toLowerCase();
      if (
        base === "index.html" ||
        base === "sw.js" ||
        base === "registersw.js" ||
        base === "manifest.webmanifest"
      ) {
        setNoCacheHeaders(res);
      } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      }
    },
  }),
);

// SPA fallback: serve index.html for all non-API routes
app.get("/{*path}", (_req: Request, res: Response, next: NextFunction) => {
  // Skip API routes
  if (_req.path.startsWith("/api/") || _req.path.startsWith("/uploads")) {
    return next();
  }
  setNoCacheHeaders(res);
  res.sendFile(path.join(clientDistPath, "index.html"));
});

// Global error handler
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  void _next;
  console.error("Unhandled server error:", err);
  if (res.headersSent) {
    return;
  }
  const pgMapped = mapResiliencePgError(err);
  if (pgMapped) {
    if (pgMapped.retryAfterSec) {
      res.setHeader("Retry-After", String(pgMapped.retryAfterSec));
    }
    res.status(pgMapped.status).json({
      success: false,
      message: pgMapped.message,
    });
    return;
  }
  const status = typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status?: unknown }).status === 'number'
    ? (err as { status: number }).status
    : 500;
  const message =
    status >= 500 && process.env.NODE_ENV === "production"
      ? "Terjadi kesalahan internal pada server. Silakan coba lagi."
      : err instanceof Error
        ? err.message
        : "Terjadi kesalahan internal pada server.";
  res.status(status).json({
    success: false,
    message,
  });
});

let httpServer: Server | null = null;
let isShuttingDown = false;

async function gracefulShutdown(signal: string, exitCode = 0) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.warn(`[shutdown] Received ${signal}. Draining HTTP connections and closing DB pools...`);

  const forceTimer = setTimeout(() => {
    console.error("[shutdown] Force exiting after 10s drain timeout.");
    process.exit(exitCode || 1);
  }, 10000);
  forceTimer.unref();

  try {
    if (httpServer) {
      await new Promise<void>((resolve) => {
        httpServer!.close(() => resolve());
      });
    }
  } catch (err) {
    console.error("[shutdown] Error closing HTTP server:", err);
  }

  await Promise.allSettled([
    pool.end().catch(() => undefined),
    accessPool.end().catch(() => undefined),
  ]);

  console.log("[shutdown] Clean shutdown complete.");
  process.exit(exitCode);
}

// Start server and initialize PostgreSQL schema
async function startServer() {
  try {
    // Warn if production mode but TRUST_PROXY is not configured
    if (process.env.NODE_ENV === 'production' && (!trustProxyEnv || trustProxyEnv === 'false' || trustProxyEnv === '0')) {
      console.warn('⚠️  WARNING: NODE_ENV=production but TRUST_PROXY is not active.');
      console.warn('   If running behind a reverse proxy (IIS/Nginx), set TRUST_PROXY=1');
      console.warn('   so that req.ip reflects the real client IP from X-Forwarded-For.');
    }

    await initDb();
    await ensureTroubleBootstrap(pool);
    await ensurePhase3Bootstrap(pool);
    httpServer = app.listen(PORT, () => {
      console.log(`=================================================`);
      console.log(`🚀 System-QGate Server running on http://localhost:${PORT}`);
      console.log(`📁 Upload directory: ${UPLOAD_DIR}`);
      if (trustProxyEnv && trustProxyEnv !== 'false' && trustProxyEnv !== '0') {
        console.log(`🔒 Trust proxy: ${trustProxyEnv} (client IP from X-Forwarded-For)`);
      }
      console.log(`=================================================`);
    });

    // Harden HTTP keep-alive and request timeouts (keepAliveTimeout > standard 60s IIS/Nginx proxy timeout)
    httpServer.keepAliveTimeout = 65000;
    httpServer.headersTimeout = 66000;
    httpServer.requestTimeout = 120000;

    process.on("SIGTERM", () => void gracefulShutdown("SIGTERM", 0));
    process.on("SIGINT", () => void gracefulShutdown("SIGINT", 0));
    process.on("unhandledRejection", (reason) => {
      console.error("[process] Unhandled Promise Rejection (kept server alive):", reason);
    });
    process.on("uncaughtException", (err) => {
      console.error("[process] Fatal Uncaught Exception:", err);
      void gracefulShutdown("uncaughtException", 1);
    });
  } catch (error) {
    console.error("Fatal error starting server:", error);
    process.exit(1);
  }
}

if (process.env.NODE_ENV !== 'test') {
  startServer();
}

export { app };
