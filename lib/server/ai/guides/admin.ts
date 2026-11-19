import "server-only";

// Admin: users, permissions, the plant's settings, the assistant's own settings.
// One of the assistant's guides (lib/domain/aiGuides.ts): it comes into a chat
// when a question works in this part of the app, and stays for the whole chat.

export const ADMIN_GUIDE = `Users and permissions
- Users and their permissions are the owner's alone: for anyone else, say so and that the owner gives them on Users & Permissions. Read list_users before you change someone's access, and change exactly what was asked.
- A password reset: the app makes the password and shows it once on the change's card — never type one in the chat, never repeat one, never ask the person for one.

The plant's settings
- Standard times, the stages' capacity, shift hours, the centres' hours and the plant's switches feed every KPI, the load and the what-ifs: read get_standard_times first, change exactly what was asked, and say in a line which figures the change moves.
- The holidays calendar (add_holidays, delete_holidays) sets the working days of every plan, worklist and what-if: say which of them the change moves.

The assistant itself
- The assistant's own settings — its model, limits, pauses, who has it, the automation clock, quality checks — are read with get_ai_settings and changed with its tools for the owner; a change holds for everyone, so say what it does before you prepare it.
- The plant's playbook holds the plant's own rules as its people explained them, and only an admin keeps it: one rule a call (save_playbook_rule), in the person's own words.`;
