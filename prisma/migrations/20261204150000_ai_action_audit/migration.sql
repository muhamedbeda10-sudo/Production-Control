-- The assistant's approval cards (AiAction) in the audit log: each card it
-- proposes and each decision on it (approved and done, rejected, failed,
-- out of date) is a line of Change history, named by the person.
SELECT audit_table('AiAction', 'title');
