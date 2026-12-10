// The theme script both root documents (app/layout.tsx and app/global-error.tsx)
// inline in <head>, applied before paint so there is no light/dark flash on
// load: the choice remembered on this browser (ThemeToggle), and with none
// yet, the device's own setting (prefers-color-scheme) — followed while the
// page stays open too, so a device that turns dark in the evening takes an
// open tab with it. Plain string, no React, so a server layout and a client
// error boundary can share it.
/** The browser's bar colour = the top bar's surface (--surface), per theme. */
export const THEME_COLOR = { light: "#ffffff", dark: "#1a1f26" } as const;
// …and the bar follows the app's own theme, not only the device's: every
// change of the `dark` class (this script, ThemeToggle) repaints the
// theme-color metas (both media variants, so whichever the browser reads).
export const THEME_INIT_SCRIPT = `(function(){var d=document.documentElement,m=window.matchMedia?window.matchMedia("(prefers-color-scheme: dark)"):null;function k(){try{return localStorage.getItem("theme")}catch(e){return null}}function a(){var t=k();d.classList.toggle("dark",t==="dark"||(t!=="light"&&!!m&&m.matches))}function c(){var x=d.classList.contains("dark")?"${THEME_COLOR.dark}":"${THEME_COLOR.light}";document.querySelectorAll('meta[name="theme-color"]').forEach(function(e){if(e.getAttribute("content")!==x)e.setAttribute("content",x)})}a();if(m&&m.addEventListener){m.addEventListener("change",a)}if(window.MutationObserver){new MutationObserver(c).observe(d,{attributes:true,attributeFilter:["class"]})}document.addEventListener("DOMContentLoaded",c);c()})()`;

// The opening splash (components/AiSplash.tsx) plays once on a browser, the
// first time the app is opened on it: this hides it before paint when it has
// played here already (SPLASH_KEY there) — and where the browser keeps
// nothing, so it does not play at every visit.
export const SPLASH_INIT_SCRIPT = `(function(){try{if(localStorage.getItem("ai-splash")){document.documentElement.dataset.splash="off"}}catch(e){document.documentElement.dataset.splash="off"}})()`;

