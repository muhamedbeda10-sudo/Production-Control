// The light / dark choice of this browser. It is kept twice: in the browser's storage, which today's pages read before
// they paint (components/themeChoice.ts), and in a cookie, so the server draws a page in it at once. Pure.
export type ThemeChoice = "light" | "dark";
export const THEME_KEY = "theme";
export const themeChoice = (v: string | null | undefined): ThemeChoice | null => (v === "light" || v === "dark" ? v : null);
