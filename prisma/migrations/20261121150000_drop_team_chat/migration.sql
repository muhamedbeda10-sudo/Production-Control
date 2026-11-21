-- The team chat is gone from the app: its messages, groups, members, hidden
-- messages and reactions go with it. Children first; each id sequence is
-- owned by its column and is dropped with its table.

DROP TABLE IF EXISTS "ChatReaction";
DROP TABLE IF EXISTS "ChatMessageHide";
DROP TABLE IF EXISTS "ChatMessage";
DROP TABLE IF EXISTS "ChatGroupMember";
DROP TABLE IF EXISTS "ChatGroup";
