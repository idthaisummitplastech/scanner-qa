import type { Pool, PoolClient, PoolConfig } from 'pg';

export interface PoolResilienceOptions {
    connectionString: string;
    max: number;
    idleTimeoutMillis?: number;
    connectionTimeoutMillis?: number;
    lockTimeoutMs?: number;
    statementTimeoutMs?: number;
    idleInTransactionTimeoutMs?: number;
    applicationName?: string;
}

function parsePositiveEnvInt(name: string, fallback: number, min: number, max: number): number {
    const raw = process.env[name]?.trim();
    if (!raw) return fallback;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < min || n > max) return fallback;
    return Math.floor(n);
}

/**
 * Builds hardened node-postgres Pool configuration with bounded connection limits,
 * TCP keepalive, and server-side PostgreSQL lock/statement/idle-transaction timeouts
 * so concurrent bursts or stalled locks can never wedge or crash the database or API.
 */
export function buildResilientPoolConfig(opts: PoolResilienceOptions): PoolConfig {
    const isTest = process.env.NODE_ENV === 'test';
    const lockTimeoutMs = opts.lockTimeoutMs ?? parsePositiveEnvInt('DB_LOCK_TIMEOUT_MS', 8000, 1000, 60000);
    const statementTimeoutMs =
        opts.statementTimeoutMs ?? parsePositiveEnvInt('DB_STATEMENT_TIMEOUT_MS', 30000, 3000, 300000);
    const idleInTxMs =
        opts.idleInTransactionTimeoutMs ??
        parsePositiveEnvInt('DB_IDLE_IN_TX_TIMEOUT_MS', 30000, 5000, 300000);

    const pgOptions = isTest
        ? undefined
        : [
              `-c lock_timeout=${lockTimeoutMs}`,
              `-c statement_timeout=${statementTimeoutMs}`,
              `-c idle_in_transaction_session_timeout=${idleInTxMs}`,
          ].join(' ');

    return {
        connectionString: opts.connectionString,
        max: opts.max,
        idleTimeoutMillis: opts.idleTimeoutMillis ?? 30000,
        connectionTimeoutMillis: opts.connectionTimeoutMillis ?? 10000,
        allowExitOnIdle: isTest,
        keepAlive: true,
        keepAliveInitialDelayMillis: 10000,
        ...(opts.applicationName ? { application_name: opts.applicationName } : {}),
        ...(pgOptions ? { options: pgOptions } : {}),
    };
}

/**
 * Attaches an 'error' listener to a pg.Pool so idle backend disconnects or transient
 * PostgreSQL restarts never throw an uncaught exception that crashes the Node process.
 */
export function attachPoolErrorHandler(targetPool: Pool, label: string): void {
    targetPool.on('error', (err: Error) => {
        const pgCode = (err as { code?: string })?.code || '';
        console.error(`[pg:${label}] Idle client error (recovered by pool):`, pgCode, err.message);
    });
}

export function getPoolMetrics(targetPool: Pool) {
    return {
        total: targetPool.totalCount,
        idle: targetPool.idleCount,
        waiting: targetPool.waitingCount,
    };
}

export function getPgErrorCode(error: unknown): string {
    if (error && typeof error === 'object' && 'code' in error) {
        const code = (error as { code?: unknown }).code;
        return typeof code === 'string' ? code : '';
    }
    return '';
}

/**
 * Deadlock (40P01) or serialization failure (40001) are safe to retry on an
 * idempotent transaction boundary.
 */
export function isRetryablePgConflict(error: unknown): boolean {
    const code = getPgErrorCode(error);
    return code === '40P01' || code === '40001';
}

/**
 * Runs an async transactional operation with automatic short-jitter retry when
 * PostgreSQL reports a transient deadlock (40P01) or serialization conflict (40001).
 */
export async function runWithDeadlockRetry<T>(
    operation: () => Promise<T>,
    options: { maxRetries?: number; label?: string; baseDelayMs?: number } = {}
): Promise<T> {
    const maxRetries = options.maxRetries ?? 2;
    const baseDelayMs = options.baseDelayMs ?? 45;
    let attempt = 0;

    while (true) {
        try {
            return await operation();
        } catch (error) {
            if (!isRetryablePgConflict(error) || attempt >= maxRetries) {
                throw error;
            }
            attempt += 1;
            const jitterMs = baseDelayMs * attempt + Math.floor(Math.random() * 60);
            console.warn(
                `[dbResilience] Transient PG conflict (${getPgErrorCode(error)}) on ${options.label || 'tx'}, retry ${attempt}/${maxRetries} in ${jitterMs}ms`
            );
            await new Promise((resolve) => setTimeout(resolve, jitterMs));
        }
    }
}

/**
 * Raises statement_timeout locally for a single bulk-import transaction without
 * relaxing the global protection for everyday API requests.
 */
export async function setLocalStatementTimeout(client: Pick<PoolClient, 'query'>, timeoutMs: number): Promise<void> {
    if (process.env.NODE_ENV === 'test') return;
    const safeMs = Math.max(5000, Math.min(300000, Math.floor(timeoutMs)));
    await client.query(`SET LOCAL statement_timeout = '${safeMs}'`).catch(() => undefined);
}

/**
 * Maps PostgreSQL lock, timeout, and pool saturation errors to user-friendly HTTP responses
 * instead of leaking raw 500 crashes during peak concurrency.
 */
export function mapResiliencePgError(error: unknown): { status: number; message: string; retryAfterSec?: number } | null {
    const code = getPgErrorCode(error);
    const rawMsg = error instanceof Error ? error.message : '';

    if (code === '55P03') {
        return {
            status: 503,
            message: 'Data sedang diproses oleh pengguna lain. Silakan coba lagi dalam 1–2 detik.',
            retryAfterSec: 1,
        };
    }
    if (code === '40P01' || code === '40001') {
        return {
            status: 503,
            message: 'Terjadi antrean transaksi bersamaan pada data ini. Silakan coba simpan ulang.',
            retryAfterSec: 1,
        };
    }
    if (code === '57014') {
        return {
            status: 504,
            message: 'Permintaan membutuhkan waktu terlalu lama. Persempit rentang tanggal atau coba lagi.',
        };
    }
    if (
        code === '53300' ||
        code === '53400' ||
        code === '08001' ||
        code === '08006' ||
        /timeout exceeded when trying to connect/i.test(rawMsg) ||
        /Connection terminated unexpectedly/i.test(rawMsg)
    ) {
        return {
            status: 503,
            message: 'Server sedang melayani banyak permintaan bersamaan. Silakan coba lagi beberapa detik lagi.',
            retryAfterSec: 2,
        };
    }
    return null;
}

export function resolvePoolMax(envName: string, fallback: number, min = 5, max = 80): number {
    return parsePositiveEnvInt(envName, fallback, min, max);
}
