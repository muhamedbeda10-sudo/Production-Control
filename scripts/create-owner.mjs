// The owner's account on a new database (a local run, a new server): plain
// Node, so it runs inside the production image too, where tsx is not.
//
//   node scripts/create-owner.mjs <email> <name> [password]
//
// Makes the account the OWNER (every right, Users & Permissions) when the
// database has no owner yet. With an owner already there it does nothing —
// pass --reset to set this email's password again (it must be the owner's).
// A password left out is generated and printed once.
import { PrismaClient } from "@prisma/client";
import { randomBytes, scryptSync } from "node:crypto";

const STAND_IN = "owner@atc.local";
const args = process.argv.slice(2);
const reset = args.includes("--reset");
const [email, name, passwordArg] = args.filter((a) => a !== "--reset");
if (!email || !name) {
  console.error("Usage: node scripts/create-owner.mjs <email> <name> [password] [--reset]");
  process.exit(1);
}

// the same hash as lib/server/auth.ts hashPassword
function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
}

const prisma = new PrismaClient();
try {
  const mail = email.trim().toLowerCase();
  const owner = await prisma.user.findFirst({ where: { isOwner: true } });
  // an older local run made its owner under a stand-in address: it moves to the real one
  const standIn = owner?.email === STAND_IN && mail !== STAND_IN;
  if (owner && standIn) {
    const password = passwordArg || randomBytes(9).toString("base64url");
    await prisma.user.update({ where: { id: owner.id }, data: { email: mail, name: name.trim(), passwordHash: hashPassword(password) } });
    console.log(`Owner ready: ${mail} (was ${STAND_IN})`);
    console.log(`Password:    ${password}`);
  } else if (owner && !(reset && owner.email === mail)) {
    console.log(`An owner already exists (${owner.email}) — nothing changed.${reset ? " --reset works only on the owner's own email." : ""}`);
  } else {
    const password = passwordArg || randomBytes(9).toString("base64url");
    const data = { name: name.trim(), passwordHash: hashPassword(password), isAdmin: true, isOwner: true, active: true };
    await prisma.user.upsert({ where: { email: mail }, create: { email: mail, ...data }, update: data });
    console.log(`Owner ready: ${mail}`);
    console.log(`Password:    ${password}`);
  }
} finally {
  await prisma.$disconnect();
}
