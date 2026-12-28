// Writes one report's Excel file on a thread of its own (ADR 0138, #1423), built beside the app (`npm run build:worker`
// -> scripts/dist/book-worker.cjs), started by lib/server/reports/bookThread.ts for the one file and ended with it.
import { parentPort, workerData } from "node:worker_threads";
import { reportWorkbookOf, type ReportBook } from "@/lib/server/reports/excel";

void reportWorkbookOf(workerData as ReportBook).then((bytes) => parentPort!.postMessage(bytes));
