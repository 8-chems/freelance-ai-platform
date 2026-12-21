import PgBoss from "pg-boss";
import { HANDLERS, QUEUES, QUEUE_OPTIONS } from "./handlers.js";

export { QUEUES };

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("[worker] DATABASE_URL is required");
  process.exit(1);
}

const boss = new PgBoss({
  connectionString,
  // Finished jobs (incl. exported file contents) are not kept for long.
  archiveCompletedAfterSeconds: 60 * 60,
  deleteAfterDays: 1,
});

boss.on("error", (err) => console.error("[pg-boss] error:", err));

await boss.start();

for (const queue of QUEUES) {
  await boss.createQueue(queue, { name: queue, ...QUEUE_OPTIONS[queue] });

  // batchSize 1 is required: pg-boss only stores the handler's return value as the
  // job output (which the web app reads back) when a batch contains a single job.
  await boss.work(queue, { batchSize: 1, pollingIntervalSeconds: 1 }, async (jobs) => {
    const job = jobs[0];
    if (!job) return {};
    const started = Date.now();
    try {
      const output = await HANDLERS[queue](job);
      console.log(`[${queue}] job ${job.id} done in ${Date.now() - started}ms`);
      return output;
    } catch (err) {
      console.error(`[${queue}] job ${job.id} failed:`, err instanceof Error ? err.message : err);
      throw err; // lets pg-boss apply the queue's retry policy
    }
  });
}
console.log(`[worker] started — queues: ${QUEUES.join(", ")}`);

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  console.log(`[worker] ${signal} received, finishing in-flight jobs…`);
  try {
    await boss.stop({ graceful: true, timeout: 25_000 });
    process.exit(0);
  } catch (err) {
    console.error("[worker] shutdown error:", err);
    process.exit(1);
  }
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
