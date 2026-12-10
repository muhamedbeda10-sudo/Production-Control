// Heavy jobs one at a time in this process (audit SCR-7: the report file is up to 240 s of engine runs on a 2-vCPU
// server; two of them at once halve every request's speed): each job waits for the one before it, and is kept by its
// key, so a key asked for again (a second click, a second person) shares the job under way or done.

/** A queue of jobs by key, run one at a time; the last `keep` kept (a failed one is dropped, so it is asked again). */
export function oneAtATime<T>(keep: number) {
  const jobs = new Map<string, Promise<T>>();
  let tail: Promise<unknown> = Promise.resolve();
  return {
    /** The job of `key`: the one kept, else `make` once the jobs before it are done. */
    get(key: string, make: () => Promise<T>): Promise<T> {
      const held = jobs.get(key);
      if (held) { jobs.delete(key); jobs.set(key, held); return held; } // a hit moves to the back
      const job = tail.then(make);
      tail = job.catch(() => undefined);
      jobs.set(key, job);
      job.catch(() => { if (jobs.get(key) === job) jobs.delete(key); });
      while (jobs.size > keep) jobs.delete(jobs.keys().next().value as string);
      return job;
    },
    /** Forgets the jobs whose key `drop` picks (a job under way still runs; its callers still get it). */
    forget(drop: (key: string) => boolean): void {
      for (const k of [...jobs.keys()]) if (drop(k)) jobs.delete(k);
    },
  };
}
