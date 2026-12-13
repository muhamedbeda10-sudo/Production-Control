"use client";

import { useState, useTransition } from "react";
import { Copy, Plug } from "lucide-react";
import { Modal, ModalActions, ModalSection } from "@/components/Modal";
import { IconButton, Input, Note, Select } from "@/components/primitives";
import { Badge } from "@/components/Badge";
import { TableFrame } from "@/components/DataTable";
import { useConfirm } from "@/components/dialogs";
import { formatDate, formatDateTime } from "@/lib/domain/format";
import { API_TOKEN_DAYS, apiTokenState, type ApiTokenState } from "@/lib/domain/apiTokens";
import { makeUserApiToken, revokeUserApiToken } from "./actions";

// An account's API tokens (ADR 0075): a program outside the browser — a Claude session, a script — works the app
// through /api/v1 as this account, with its rights. The owner makes one here (shown once), sees when each was last
// used, and revokes it. docs/features/api.md says how a session keeps it.

export interface TokenRow {
  id: number;
  name: string;
  hint: string;
  createdAt: Date;
  createdBy: string | null;
  expiresAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
}

const STATE_BADGE: Record<ApiTokenState, { tone: "success" | "neutral" | "danger"; text: string }> = {
  active: { tone: "success", text: "Active" },
  expired: { tone: "neutral", text: "Ended" },
  revoked: { tone: "danger", text: "Revoked" },
};

/** How many of these tokens work now. */
export const activeTokens = (tokens: readonly TokenRow[], now = new Date()): number => tokens.filter((t) => apiTokenState(t, now) === "active").length;

export function ApiTokensModal({ user, tokens, onClose }: { user: { id: number; name: string; email: string; active: boolean }; tokens: TokenRow[]; onClose: () => void }) {
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [made, setMade] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  const now = new Date();

  const make = (form: HTMLFormElement) => startTransition(async () => {
    const r = await makeUserApiToken(new FormData(form));
    if (r.ok) {
      form.reset();
      setMade(r.data);
      setMsg({ ok: true, text: "Token made. Copy it now: it is not shown again." });
    } else setMsg({ ok: false, text: r.error });
  });
  const revoke = async (t: TokenRow) => {
    if (!(await confirm({
      title: `Revoke the token “${t.name}”?`,
      body: "Whatever uses it is refused from its next call. It stays listed as revoked.",
      items: [`…${t.hint}`],
      confirmLabel: "Revoke token",
      danger: true,
    }))) return;
    const fd = new FormData();
    fd.set("id", String(t.id));
    startTransition(async () => {
      const r = await revokeUserApiToken(fd);
      setMsg(r.ok ? { ok: true, text: "Token revoked." } : { ok: false, text: r.error });
    });
  };
  const copy = () => {
    if (!made) return;
    navigator.clipboard?.writeText(made).then(() => setMsg({ ok: true, text: "Copied. Keep it as a secret: never in a file or a chat." }), () => setMsg({ ok: false, text: "Could not copy: select the token and copy it by hand." }));
  };

  return (
    <Modal icon={Plug} tone="people" title={`API tokens — ${user.name}`} sub={user.email} onClose={onClose} busy={pending} width="max-w-3xl">
      {made && (
        <ModalSection title="The new token" hint="Shown this once. Put it where the program keeps its secrets (for a Claude session: the cloud environment's network secret for atc.bedaaps.tech).">
          <div className="flex items-center gap-2">
            <Input readOnly value={made} aria-label="The new API token" className="ltr font-mono text-xs flex-1 min-w-0" onFocus={(e) => e.currentTarget.select()} />
            <IconButton icon={Copy} label="Copy the token" size="md" onClick={copy} />
          </div>
        </ModalSection>
      )}

      <ModalSection title="Tokens" hint="A program with one of these works the app as this account, with exactly its rights: every change it makes is in Change history under this account.">
        {tokens.length === 0 ? (
          <p className="text-sm text-muted">No tokens yet.</p>
        ) : (
          <TableFrame enlarge={false}>
            <table className="table-cards w-full text-sm">
              <thead>
                <tr>
                  <th className="text-start">Name</th>
                  <th className="text-start">Token</th>
                  <th className="text-start">Made</th>
                  <th className="text-start">Last used</th>
                  <th className="text-start">Valid until</th>
                  <th className="text-start">Status</th>
                  <th className="text-end"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {tokens.map((t) => {
                  const state = apiTokenState(t, now);
                  return (
                    <tr key={t.id}>
                      <td data-label="Name" className="font-semibold">{t.name}</td>
                      <td data-label="Token" className="ltr font-mono text-xs" title="Its last four characters">…{t.hint}</td>
                      <td data-label="Made" className="tabnum whitespace-nowrap" title={t.createdBy ? `By ${t.createdBy}` : undefined}>{formatDate(t.createdAt, now)}</td>
                      <td data-label="Last used" className="tabnum whitespace-nowrap">{t.lastUsedAt ? formatDateTime(t.lastUsedAt, now) : <span className="text-muted">Never</span>}</td>
                      <td data-label="Valid until" className="tabnum whitespace-nowrap">{formatDate(t.expiresAt, now)}</td>
                      <td data-label="Status"><Badge tone={STATE_BADGE[state].tone}>{STATE_BADGE[state].text}</Badge></td>
                      <td className="text-end">
                        {state === "active" && <button type="button" className="btn btn-danger btn-sm" disabled={pending} onClick={() => revoke(t)}>Revoke</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableFrame>
        )}
      </ModalSection>

      {user.active ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            make(e.currentTarget);
          }}
        >
          <input type="hidden" name="userId" value={user.id} />
          <ModalSection title="Make a token">
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3">
              <label className="block text-sm">
                <span className="field-label">Name (what will use it)</span>
                <Input name="name" required maxLength={80} placeholder="e.g. Claude sessions" />
              </label>
              <label className="block text-sm">
                <span className="field-label">Valid for</span>
                <Select name="days" defaultValue="90">
                  {API_TOKEN_DAYS.map((d) => <option key={d} value={d}>{d} days</option>)}
                </Select>
              </label>
            </div>
          </ModalSection>
          <ModalActions start={<Note msg={msg} />}>
            <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} disabled={pending}>Close</button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={pending}>Make token</button>
          </ModalActions>
        </form>
      ) : (
        <ModalActions start={<Note msg={msg ?? { ok: false, text: "The account is deactivated: its tokens do not work, and no new one can be made." }} />}>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>Close</button>
        </ModalActions>
      )}
      {confirmDialog}
    </Modal>
  );
}
