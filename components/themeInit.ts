// The theme script both root documents (app/layout.tsx and app/global-error.tsx)
// inline in <head>, applied before paint so there is no light/dark flash on
// load: the choice remembered on this browser (ThemeToggle), and with none
// yet, the device's own setting (prefers-color-scheme) — followed while the
// page stays open too, so a device that turns dark in the evening takes an
// open tab with it. Plain string, no React, so a server layout and a client
// error boundary can share it.
export const THEME_INIT_SCRIPT = `(function(){var m=window.matchMedia?window.matchMedia("(prefers-color-scheme: dark)"):null;function k(){try{return localStorage.getItem("theme")}catch(e){return null}}function a(){var t=k();document.documentElement.classList.toggle("dark",t==="dark"||(t!=="light"&&!!m&&m.matches))}a();if(m&&m.addEventListener){m.addEventListener("change",a)}})()`;

// The opening splash (components/AiSplash.tsx) plays once on a browser, the
// first time the app is opened on it: this hides it before paint when it has
// played here already (SPLASH_KEY there) — and where the browser keeps
// nothing, so it does not play at every visit.
export const SPLASH_INIT_SCRIPT = `(function(){try{if(localStorage.getItem("ai-splash")){document.documentElement.dataset.splash="off"}}catch(e){document.documentElement.dataset.splash="off"}})()`;

// The sidebar's width (components/AppNav.tsx): folded down to its icons or
// open with its names, as last left on this browser — applied before paint so
// the page does not jump sideways on load. html[data-side="mini"] is the
// folded one (app/globals.css, --side-w).
export const SIDE_KEY = "side";
export const SIDE_INIT_SCRIPT = `(function(){try{if(localStorage.getItem("${SIDE_KEY}")==="mini"){document.documentElement.dataset.side="mini"}}catch(e){}})()`;
