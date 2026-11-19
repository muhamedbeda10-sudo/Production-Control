// The per-user Realtime topic — ONE naming convention shared by the server
// (which broadcasts into it) and the browser (which subscribes to its own).
/** A team chat message, at most (characters). */
export const CHAT_MESSAGE_MAX = 2000;

export const chatTopic = (userId: number): string => `chat-user-${userId}`;

/** The chat list's order: unread first, then the latest conversation, then by
 *  name — one rule for the server's list and every live update in the browser. */
export function compareChatContacts(
  a: { unread: number; lastAt: string | null; name: string },
  b: { unread: number; lastAt: string | null; name: string },
): number {
  return (
    Number(!!b.unread) - Number(!!a.unread) ||
    (b.lastAt ?? "").localeCompare(a.lastAt ?? "") ||
    a.name.localeCompare(b.name)
  );
}
