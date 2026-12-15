-- approved-destructive: #794
-- The feature flags leave the app (ADR 0105, Beda 15-12: one user, nothing to roll out step by step). The one key
-- left, `whatsapp`, stood at "owner"; the WhatsApp number on an account is now the channel's only gate. The flags'
-- past changes stay in Change history (AuditLog, by the table's name). Dropping the table drops its audit trigger.
DROP TABLE IF EXISTS "FeatureFlag";
