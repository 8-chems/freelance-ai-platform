import PgBoss from "pg-boss";

export class QueueUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QueueUnavailableError";
  }
}

const g = globalThis as unknown as { __pgBossProducer?: Promise<PgBoss> };

/**
 * Producer-only pg-boss client (send + read job state). The schema, queues and
 * maintenance are owned by the worker, so this instance never migrates or supervises.
 * Cached on globalThis so dev hot-reloads don't open a new pool each time.
 */
export function getProducer(): Promise<PgBoss> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    return Promise.reject(new QueueUnavailableError("DATABASE_URL is not set"));
  }
  g.__pgBossProducer ??= (async () => {
    const boss = new PgBoss({
      connectionString,
      max: 2,
      supervise: false,
      schedule: false,
      migrate: false,
    });
    boss.on("error", (err) => console.error("[pg-boss producer]", err));
    await boss.start();
    return boss;
  })().catch((err) => {
    g.__pgBossProducer = undefined; // allow a retry on the next request
    throw err;
  });
  return g.__pgBossProducer;
}
