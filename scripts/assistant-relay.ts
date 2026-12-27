import { createServer } from "node:http";
import { clientOf, handler } from "@/lib/relay/relay";

// The relay's own container: the app's image, started with `node scripts/dist/assistant-relay.cjs` (DEPLOY.md). It alone
// is given ANTHROPIC_API_KEY.
const key = (process.env.ANTHROPIC_API_KEY ?? "").trim(), secret = (process.env.ASSISTANT_SECRET ?? "").trim();
if (!key || secret.length < 32) {
  console.error("The relay needs ANTHROPIC_API_KEY, and ASSISTANT_SECRET of 32 letters or more.");
  process.exit(1);
}
const port = Number(process.env.PORT) || 3100;
const server = createServer((req, res) => void handler(secret, clientOf(key))(req, res));
server.listen(port, () => console.log(`the assistant's relay listens on ${port}`));
for (const s of ["SIGTERM", "SIGINT"] as const) process.on(s, () => server.close(() => process.exit(0)));
