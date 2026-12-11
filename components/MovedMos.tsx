import { TableFrame } from "@/components/DataTable";
import type { MovedMo } from "@/lib/tracking/recordingLog";

// A change's review (a fix on the Log, a parts map line): every MO whose figures move, the engine run with and without
// it. One table wherever a change is reviewed before Confirm.

export function MovedMos({ moved }: { moved: readonly MovedMo[] }) {
  if (moved.length === 0) return <p className="text-sm text-muted">No MO&apos;s figures move.</p>;
  return (
    <TableFrame density="own">
      <table className="erp-table grid-lines w-full border-collapse log-table">
        <thead><tr><th>MO</th><th>Line</th><th>Complete</th><th>Status</th></tr></thead>
        <tbody>
          {moved.map((m) => (
            <tr key={m.mo + m.line}>
              <td className="log-code">{m.mo}</td><td>{m.line}</td>
              {m.was.done === m.now.done && m.was.status === m.now.status
                ? <td colSpan={2} className="text-muted">its stage figures move (complete {m.now.done}{m.now.status ? `, ${m.now.status}` : ""})</td>
                : <>
                  <td className="tabnum">{m.was.done} → <b>{m.now.done}</b></td>
                  <td>{m.was.status === m.now.status ? m.now.status : <>{m.was.status || "—"} → <b>{m.now.status}</b></>}</td>
                </>}
            </tr>
          ))}
        </tbody>
      </table>
    </TableFrame>
  );
}
