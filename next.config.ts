import type { NextConfig } from "next";

// What every page's Content-Security-Policy carries beside its frame rule (audit SEC-9)
const CSP_BASE = "object-src 'none'; base-uri 'self'; form-action 'self'";

const nextConfig: NextConfig = {
  // The version this build is, baked into the pages and the server alike: an
  // open page compares its own with what /api/version answers to pick up a
  // new deployment (components/UpdateNotice.tsx). The Docker image gets it as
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
      static: 300,
    },
  },
  // the printed daily report is gone; a bookmark to it opens the app.
  // The Material dashboard is gone too: a bookmark to it opens the screen it
  // read. Consumables is gone altogether (24 Nov 2026): its bookmarks open the app.
  async redirects() {
    return [
      { source: "/consumables", destination: "/", permanent: true },
      { source: "/dashboards/consumables", destination: "/", permanent: true },
      // Log › Machine output left the app 16-12 (#910): the Recorded rows hold it
      { source: "/log/machines", destination: "/log", permanent: false },
      { source: "/dashboards/material", destination: "/tracker", permanent: false },
      // the dashboards were taken off to be built again: a bookmark to one not
      // rebuilt yet opens the app (the Closed dashboard is back at /dashboards/closeout)
      { source: "/dashboards", destination: "/", permanent: false },
      { source: "/dashboards/production", destination: "/", permanent: false },
      { source: "/analytics", destination: "/tracker", permanent: false },
      // the Material tab and the 🧱 left the app (Beda 11-12, #397); their records stay in the database
      { source: "/material", destination: "/tracker", permanent: false },
      // the old plan import page, the Orders Registry and Capacity (Beda 15-12: orders and plans come in through the API's
      // cards and are followed on the Plan Tracker; Capacity is gone): their bookmarks open the Plan Tracker
      { source: "/import", destination: "/tracker", permanent: false },
      { source: "/orders/:path*", destination: "/tracker", permanent: false },
      { source: "/capacity/:path*", destination: "/tracker", permanent: false },
      // Plant setup left the app (Beda 15-12, #850, ADR 0114): its machines and shift hours are Factory settings
      { source: "/admin/plant", destination: "/admin/library?table=machines", permanent: false },
      // Feature flags left the app (Beda 15-12): switched on the API's card; the owner's screens are Users
      { source: "/admin/flags", destination: "/admin/users", permanent: false },
      // the planner is a separate application since 15-12 (ADR 0110): its old addresses here, and the Machine plan, open the app
      { source: "/planner", destination: "/", permanent: false },
      { source: "/planning/:path*", destination: "/", permanent: false },
      { source: "/cutplan", destination: "/", permanent: false },
      // the Daily log (Record, Opening, Entries, Report) left the app (Beda 09-12 16:04, D210): recording is Read papers
      // on the Plan Tracker; its records stay in the database
      { source: "/handover/:path*", destination: "/tracker", permanent: false },
      // the Floor (3D floor + the department worklists) left the app (Beda 09-12 17:29); their records stay in the database
      { source: "/floor/:path*", destination: "/tracker", permanent: false },
      { source: "/worklist/:path*", destination: "/tracker", permanent: false },
      // the Dashboard and the sheet-style report views became Reports (ADR 0107), Assembly readiness the Plan Tracker and
      // the two Data quality pages one (ADR 0113: no page kept only to send on): a bookmark opens where it went
      { source: "/dashboard/management", destination: "/reports/production?page=delayed", permanent: false },
      { source: "/dashboard/reports", destination: "/reports/production", permanent: false },
      // /dashboard itself is the Dashboard again (#960): only the old addresses under it go on
      { source: "/dashboard/:path+", destination: "/dashboard", permanent: false },
      { source: "/report/:path*", destination: "/reports", permanent: false },
      { source: "/tracker/assembly", destination: "/tracker", permanent: false },
      { source: "/tracker/quality", destination: "/log/quality", permanent: false },
      { source: "/dashboards/daily/:path*", destination: "/tracker", permanent: false },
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
