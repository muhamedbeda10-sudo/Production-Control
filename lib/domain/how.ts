/** How a figure is worked out (Hadi's guide, "Every figure explains itself"): the words of its card
 *  (components/flow/HowCard.tsx). They are written beside the function that works the figure out, never on a page. */
export interface How {
  /** Which rows are in, and which are left out. */ counts: string;
  /** The lines of its sum, the last one the figure itself. */ lines?: { label: string; value: string }[];
  /** The rule, where the sum alone does not say it. */ rule?: string;
  /** The paper, file or system it comes from. */ source?: string;
}
