-- #341: a recorded row deleted on the Shifts page (a machine stop, a department's day) or a per-unit material
-- figure cleared keeps its old values in "AuditLog", as the Closing rows already do (docs/database.md).
SELECT audit_table('MachineDowntime', 'machineId,customName');
SELECT audit_table('ShiftEntry', 'dept,workerId');
SELECT audit_table('DeptDayHours', 'dept');
SELECT audit_table('MoMaterialSpec', 'mo,item,code');
