-- The assistant starts over as a chat that only answers: every conversation
-- kept so far goes, with what it carried — its messages and files, the
-- ratings that quoted its answers, the background jobs that held a copy of
-- it — and the log of every question asked and what it cost, so the spend
-- and its caps count from zero. The record of the changes the assistant once
-- made (AiAction) stays, as the audit of what was done; it loses its link
-- to the chat it was made in.

DELETE FROM "AiFeedback";
DELETE FROM "AiJob";
DELETE FROM "AiUsage";
-- the messages and the chat's files go with it (ON DELETE CASCADE); the
-- changes keep their row (ON DELETE SET NULL)
DELETE FROM "AiConversation";
-- a file attached outside any chat
DELETE FROM "AiFile";
