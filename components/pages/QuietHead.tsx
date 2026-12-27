/** The question a page answers, for a screen reader alone: the eye reads its bar and its first finding (Beda 23-12 and 27-12: no
 *  page's name written, and nothing between the top and the bar). */
export function QuietHead({ children }: { children: string }) {
  return <h1 className="hd-sr">{children}</h1>;
}
