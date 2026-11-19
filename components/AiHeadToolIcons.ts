import { BookOpen, Brain, Clock, Database, FileText, History, Plus, Settings, type LucideIcon } from "lucide-react";
import type { AiHeadTool } from "@/lib/domain/aiHeadTools";

/** The icon of each tile of the assistant's head (lib/domain/aiHeadTools) — on the head and on its settings list. */
export const AI_HEAD_TOOL_ICON: Record<AiHeadTool, LucideIcon> = {
  new: Plus,
  chats: History,
  reports: FileText,
  stores: Database,
  playbook: BookOpen,
  automations: Clock,
  memory: Brain,
  settings: Settings,
};
