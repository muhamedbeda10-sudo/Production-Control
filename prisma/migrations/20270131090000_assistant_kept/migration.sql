-- What the assistant keeps of a person (#1384): how they like to be answered, their named ways of working, their own
-- words for things and what they decided. A new table; nothing is changed or dropped.
CREATE TABLE "AssistantKept" (
  "id" SERIAL NOT NULL,
  "userId" INTEGER NOT NULL,
  "kind" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "words" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AssistantKept_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AssistantKept_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "AssistantKept_userId_kind_name_key" ON "AssistantKept"("userId", "kind", "name");
-- a person's own words to it: not for the assistant's SQL login
REVOKE ALL ON TABLE "AssistantKept" FROM ai_reader;
-- Every change in Change history: a thing removed can be read there and said again.
SELECT audit_table('AssistantKept', 'id');
