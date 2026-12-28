import "server-only";
import { existsSync } from "node:fs";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { logError } from "@/lib/server/errorLog";
import { reportWorkbookOf, type ReportBook } from "./excel";

// A report's Excel file is written beside the server, not in its way (ADR 0138, #1423): a long one is several seconds of
// writing, and on the server's own thread every page would wait for it. With no built worker, or one that fails, the
// same writer runs here.

// the bundler must not look for the file: it is built apart, after the app
const FILE = path.join(/* turbopackIgnore: true */ process.cwd(), "scripts/dist/book-worker.cjs");
const HAS_THREAD = process.env.NODE_ENV === "production" && existsSync(FILE);

/** A thread that gave nothing for so long is ended, so the next file does not wait behind it. */
const LONGEST_MS = 5 * 60_000;
/** Such a file is refused, never written here: what held the thread would hold every page. */
class TooLong extends Error {}

function onThread(book: ReportBook): Promise<Uint8Array> {
  return new Promise((done, failed) => {
    const worker = new Worker(FILE, { workerData: book });
    const late = setTimeout(() => { failed(new TooLong("The file took too long to write. Ask for a shorter period.")); void worker.terminate(); }, LONGEST_MS);
    worker.once("message", (bytes: Uint8Array) => { done(bytes); void worker.terminate(); });
    worker.once("error", failed);
    // after a message this says nothing: the promise is settled
    worker.once("exit", () => { clearTimeout(late); failed(new Error("the thread ended before the file")); });
  });
}

// one file at a time: a second one waits its turn, so two long ones never hold every processor
let last: Promise<unknown> = Promise.resolve();

/** The report's file, written on a thread of its own. */
export async function bookOf(book: ReportBook): Promise<Uint8Array> {
  if (!HAS_THREAD) return reportWorkbookOf(book);
  const file = last.then(() => onThread(book));
  last = file.catch(() => undefined);
  try {
    return await file;
  } catch (e) {
    if (e instanceof TooLong) throw e;
    logError("report file: written in the server instead", e);
    return reportWorkbookOf(book);
  }
}
