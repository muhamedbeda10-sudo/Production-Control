import { useCallback } from "react";
import { useToast } from "hadi-ui";

/** Copies an order's or a BoM's number, and says so. */
export function useCopy(): (words: string) => void {
  const toast = useToast();
  return useCallback((words: string) => {
    void (async () => {
      try { await navigator.clipboard.writeText(words); toast(`${words} copied`); }
      catch { toast("The browser refused the copy. Allow the clipboard for this site and try again"); }
    })();
  }, [toast]);
}
