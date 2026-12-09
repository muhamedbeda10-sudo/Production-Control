import type { Grid } from "./engine";
/** The popup of a link to row k of the Sources (gid 900119) or Details (gid 900118) view; '' for any other. */
export declare function linkNote(gid: number, k: number, src: Grid | null, det: Grid | null): string;
export declare function rsNoteOf_(sr: Grid, k: number): string;
export declare function rsDetNote_(det: Grid, k: number): string;
