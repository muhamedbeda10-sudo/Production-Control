import { partPerBoxTag, partPerBoxWords, type MbPart } from "@/lib/domain/meterBox";

/** Beside a part's name where one box takes several of it (a meter box's
 *  hinge covers ×3, door glass holders ×2): why its figures are the box's
 *  times that. Nothing on a part a box takes one of. */
export function PartPerBoxTag({ part, className = "" }: { part: MbPart; className?: string }) {
  const tag = partPerBoxTag(part);
  if (!tag) return null;
  const words = partPerBoxWords(part);
  // the space keeps the name and the tag apart where the row is read as text (the Excel of the table)
  return (
    <>
      {" "}
      <span className={`shrink-0 font-normal text-muted tabnum ${className}`} title={words ?? undefined}>
        <span aria-hidden>{tag}</span>
        <span className="sr-only">{words}</span>
      </span>
    </>
  );
}
