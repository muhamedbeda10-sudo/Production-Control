import type { NextConfig } from "next";
import { SHARED_LOST } from "./lib/domain/phone";

// What every page's Content-Security-Policy carries beside its frame rule (audit SEC-9)
const CSP_BASE = "object-src 'none'; base-uri 'self'; form-action 'self'";

const nextConfig: NextConfig = {
  // The version this build is, baked into the pages and the server alike: an
  // open page compares its own with what /api/version answers to pick up a
  // new deployment (components/newVersion.ts). The Docker image gets it as
  // a build argument (the commit, .github/workflows/deploy.yml). Empty in a
  // local build — that one never asks.
  env: {
    APP_VERSION: process.env.APP_VERSION || "",
  },
  // What each server function carries. Prisma ships a query engine for every
  // database and runtime (MySQL, SQL Server, SQLite, CockroachDB, edge, wasm)
  // and the file tracer copies all of them into every one of the ~35 page
  // functions — ~60 MB each. The app runs
  // the Node library engine against Postgres: runtime/library.js and the
  // native .so.node are all it loads. The project's docs ride
  // along only because the uploads routes read from process.cwd().
  outputFileTracingExcludes: {
    "*": [
      "node_modules/@prisma/client/runtime/*.wasm-base64.*",
      "node_modules/@prisma/client/runtime/*.map",
      "node_modules/@prisma/client/runtime/{binary,client,edge,edge-esm,react-native,index-browser,wasm-compiler-edge,wasm-engine-edge}.*",
      "node_modules/.prisma/client/query_engine_bg.*",
      "node_modules/.prisma/client/{wasm,edge,index-browser}.js",
      "node_modules/.prisma/client/wasm-*-loader.mjs",
      "*.md",
      "tsconfig.tsbuildinfo",
      "package-lock.json",
    ],
  },
  // exceljs is loaded by Node as it is, not bundled (the browser keeps its own build): its unzipper, lifted past
  // its Zip Slip advisory by package.json "overrides" (audit DEBT-17), names @aws-sdk/client-s3 inside a function
  // the app never calls, and the bundler fails the build on a module it cannot find. The image ships node_modules.
  serverExternalPackages: ["exceljs"],
  experimental: {
    serverActions: {
      // note photos go through server actions as multipart FormData — the
      // 1 MB default would reject them
      bodySizeLimit: "12mb",
    },
    // client router cache: hopping between tabs and coming back within a
    // minute reuses the page you had (with its data) instead of a full
    // refetch — the next visit after that refreshes as usual
    staleTimes: {
      dynamic: 60,
      // a page read ahead, under the hand (components/pages/useAhead.ts), is of this moment or read again
      static: 30,
    },
  },
  // Every address of the screens that left (ADR 0130, #1258) opens its place in the five pages; the rest of the query (the
  // day, the line, the search) goes with it. The first rule that fits wins.
  async redirects() {
    const q = (key: string, value?: string) => ({ type: "query" as const, key, ...(value ? { value } : {}) });
    const to = (source: string, destination: string, ...has: ReturnType<typeof q>[]) => ({ source, destination, permanent: false, ...(has.length ? { has } : {}) });
    return [
      // what Android shares to the app is taken by the phone's own worker (public/sw.js, #1424); what reaches the server
      // came before the worker stood, and is asked for once more
      { source: "/ask/share", destination: SHARED_LOST, statusCode: 303 },
      // the pages stood under /new while they were built (ADR 0137)
      to("/new", "/"),
      to("/new/:path*", "/:path*"),
      // Today was the Dashboard; the reports' old addresses
      to("/dashboard/:path*", "/today"),
      to("/report/:path*", "/reports"),
      to("/reports/catalog", "/reports"),
      // Orders was the Plan Tracker and the Log's Delays
      to("/tracker", "/trace", q("mo")),
      to("/tracker", "/plans?view=week", q("view", "weekly")),
      to("/tracker", "/orders?line=MB", q("family", "MB")),
      to("/tracker", "/orders?line=LV", q("family")),
      to("/tracker", "/orders?view=order&only=late&status=", q("status", "delayed")),
      to("/tracker", "/orders?view=order&only=nomap&status=", q("status", "missing")),
      to("/tracker", "/orders"),
      to("/tracker/find", "/orders/find"),
      to("/log/delays", "/orders?view=delays"),
      // the weekly plan, the delay notes and the BoMs are views of the one Orders page (#1271, ADR 0132)
      to("/orders/weekly", "/plans?view=week"),
      to("/orders/delays", "/orders?view=delays"),
      // Records was the Log and Shifts
      to("/log", "/records"),
      to("/log/machines", "/records"),
      to("/shifts", "/records", q("view")),
      to("/shifts", "/records?view=attendance"),
      // the handover stands inside Orders (ADR 0141); before it a page, it was Closing, its dashboard and the Log's MTR
      to("/handover", "/orders?view=handover"),
      to("/log/mtr", "/orders?view=handover&step=mtr"),
      to("/closeout", "/orders?view=handover&step=logged&log=:day", q("day", "(?<day>.+)")),
      to("/closeout", "/orders?view=handover&step=logged"),
      to("/dashboards/closeout", "/orders?view=handover&step=closed"),
      // the data checks are the Report's
      to("/log/quality", "/reports/checks"),
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          // HTTPS only, for a year — a browser ignores it over plain http (a local run)
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
          { key: "X-Frame-Options", value: "DENY" },
          // no plugins, no <base> pointing the page's links elsewhere, no form posting off the site (audit SEC-9);
          // scripts are not limited: Next's own inline scripts would need a nonce on every page
          { key: "Content-Security-Policy", value: `frame-ancestors 'none'; ${CSP_BASE}` },
          { key: "Referrer-Policy", value: "same-origin" },
          // the microphone is the page's own, for dictating to the assistant
          // (lib/speechInput.ts); the camera and the location stay closed
          { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=()" },
        ],
      },
      {
        // a kept PDF paper opens inside the Log's paper viewer (in a frame of this app's own page), never in another
        // site's; no object-src here: the browser's PDF viewer is a plugin of the PDF's own page (its bytes were checked
        // to be a PDF when it was kept, lib/server/uploads.ts)
        source: "/uploads/papers/:name(.+\\.pdf)",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; form-action 'self'" },
        ],
      },
    ];
  },
};

export default nextConfig;
