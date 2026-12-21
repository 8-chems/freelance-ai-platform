"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type JobFailure = "unavailable" | "failed" | "timeout" | "expired" | "rate_limited";
export type JobState<O> =
  | { status: "idle" }
  | { status: "working"; phase: "queued" | "active" }
  | { status: "ready"; output: O }
  | { status: "error"; reason: JobFailure };

/** Enqueues a job through `/api/jobs` and polls it until the worker has produced its output. */
export function useQueueJob<P, O>(queue: string, options: { timeoutMs?: number; pollMs?: number } = {}) {
  const { timeoutMs = 60_000, pollMs = 800 } = options;
  const [state, setState] = useState<JobState<O>>({ status: "idle" });
  const run = useRef(0); // invalidates in-flight polls on reset / unmount / restart

  useEffect(() => {
    return () => {
      run.current += 1;
    };
  }, []);

  const reset = useCallback(() => {
    run.current += 1;
    setState({ status: "idle" });
  }, []);

  const start = useCallback(
    async (payload: P) => {
      const myRun = ++run.current;
      const alive = () => run.current === myRun;
      const fail = (reason: JobFailure) => {
        if (alive()) setState({ status: "error", reason });
      };

      setState({ status: "working", phase: "queued" });
      try {
        const res = await fetch("/api/jobs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type: queue, payload }),
        });
        if (!res.ok) return fail(res.status === 503 ? "unavailable" : res.status === 429 ? "rate_limited" : "failed");
        const { id } = (await res.json()) as { id: string };

        const deadline = Date.now() + timeoutMs;
        while (alive()) {
          if (Date.now() > deadline) return fail("timeout");
          await new Promise((r) => setTimeout(r, pollMs));
          if (!alive()) return;

          const poll = await fetch(`/api/jobs/${id}?queue=${encodeURIComponent(queue)}`, { cache: "no-store" });
          if (poll.status === 404) return fail("expired");
          if (!poll.ok) return fail("unavailable");

          const job = (await poll.json()) as { state: string; output?: O };
          if (job.state === "completed" && job.output) {
            if (alive()) setState({ status: "ready", output: job.output });
            return;
          }
          if (job.state === "failed" || job.state === "cancelled") return fail("failed");
          if (job.state === "active" && alive()) setState({ status: "working", phase: "active" });
        }
      } catch {
        fail("unavailable");
      }
    },
    [queue, timeoutMs, pollMs],
  );

  return { state, start, reset };
}
