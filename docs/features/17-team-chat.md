# Team chat

`components/ChatClient.tsx` (with `components/ChatParts.tsx`), docked from the nav's chat icon (`components/ChatDock.tsx`) or on `/chat`; the actions are in `app/chat/actions.ts` and the reads in `lib/server/chat.ts`.

- Direct messages and groups in one list, with pinned messages, replies, reactions and an order (MO) chip that opens the order's trace.
- **Pictures and files on a message** (`usePendingFiles` in `components/ChatParts.tsx`, `lib/domain/uploadFiles.ts`, `lib/server/uploads.ts`): images (PNG, JPG, GIF, WebP, BMP), PDF, Excel, CSV and Word, up to 6 a message (`CHAT_MAX_FILES`) and 10 MB each.
  They come from the 📎, from a drop anywhere on the chat while a conversation is open (`useFileDrop` in `lib/fileDrop.tsx`, shared with the assistant's chat), or from a paste (Ctrl+V) of a screenshot or copied files.
  A paste that also carries text (cells copied from Excel) stays text (`pastedFiles`).
  A photo is shrunk in the browser first (`lib/imageCompress.ts`; a PNG, which is a screenshot to be read, keeps up to 2560px a side, a photo 1600px) and waits under the message with a thumbnail of itself; a document waits as a chip with its name and size.
  The type, the size and the count are checked in the browser by the same list the server checks again (`uploadProblem`), so a file that cannot go is said before sending.
  Nothing joins while messages are being selected or no conversation is open, nor from a drop on a dialog over the chat; a file dropped then is refused rather than opened by the browser.
- Stored in Vercel Blob when the deployment has a store; on a machine without one, in the app's own `uploads/chat` folder; on Vercel without a store, photos only (kept inline, 2 MB each).
