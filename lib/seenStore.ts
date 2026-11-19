// What a popup has already shown a person, kept in the browser — so it opens
// by itself only for what is new to them. One list of keys per person under
// the popup's own prefix; unseenKeys and pruneSeen (below) say which keys
// are new and which to keep. A browser that refuses storage
// simply remembers nothing. Client-only module.

export interface SeenStore {
  read(userId: number): Set<string>;
  write(userId: number, keys: string[]): void;
}

export function seenStore(prefix: string): SeenStore {
  const key = (userId: number) => `${prefix}.${userId}`;
  return {
    read(userId) {
      try {
        const raw = JSON.parse(localStorage.getItem(key(userId)) ?? "[]");
        return new Set(Array.isArray(raw) ? raw.filter((x) => typeof x === "string") : []);
      } catch {
        return new Set();
      }
    },
    write(userId, keys) {
      try { localStorage.setItem(key(userId), JSON.stringify(keys)); } catch {}
    },
  };
}

/** The keys not seen yet, in their order. */
export function unseenKeys(keys: readonly string[], seen: ReadonlySet<string>): string[] {
  return keys.filter((k) => !seen.has(k));
}

/** What is kept as "seen": only keys still live, so the list never grows
 *  without end and an item that comes back later shows again. */
export function pruneSeen(seen: Iterable<string>, live: readonly string[]): string[] {
  const alive = new Set(live);
  return [...new Set(seen)].filter((k) => alive.has(k));
}
