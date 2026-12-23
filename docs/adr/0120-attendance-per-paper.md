# Attendance kept per paper; a department shift is the sum of its papers

Beda 16-12 (#977): a paper's attendance block showed the department's total, not the paper's own figures, and was fixed on another page. Two papers of one department shift (e.g. Blanking and Punch of the MB shop) each carry their own crew.

Decided: every paper keeps its own attendance row (one row per department per paper); a department shift's figure is the sum of its live rows, as the engine already reads them (`attendanceOf`). Recording a second paper of a department shift no longer flags or replaces the first; only a figure typed on Shifts (`TYPED_NOTE`) is replaced by a paper's row, and Shifts refuses to type over a department shift that has papers. A row is fixed on the Log itself (LogChange `att`, every column), voided and put back like a production row (put back refused while the same paper holds that department shift).

Supersedes the "one row per department shift, a later paper replaces it" rule of D218 for paper rows. No engine rule changes: the number lock is unchanged.

Changed by ADR 0133 (#1277): a second paper's row that looks like the first's (the same machine in both notes, or the same figures) is asked about before it is added, and putting a row back asks in place of refusing.
