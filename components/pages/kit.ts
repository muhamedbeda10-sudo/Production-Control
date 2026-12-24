"use client";

// Hadi's parts that a server component draws by itself. A server component never imports `hadi-ui`: that sends the
// whole library to the browser, where this file sends the parts it names (docs/performance.md 3). Client components
// import from `hadi-ui` as usual.
export { Empty, Failed, Fold, Link, Loading, PageBar, PageHead, Section, Status } from "hadi-ui";
export { Page } from "hadi-ui/templates";
