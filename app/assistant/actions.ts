"use server";

import { askIdSchema, askSchema, limitSchema, talkSchema } from "@/lib/schemas/assistant";
import { action } from "@/lib/server/action";
import { ask, changeTalk, setLimit, stop } from "@/lib/server/assistant/talks";

// What a person does with the assistant beside the pages (ADR 0142). What they read of it is app/api/assistant.

export const askAssistant = action(askSchema, { can: "assistant.use" }, (q, { user }) => ask(user.id, q), "ask the assistant");

export const stopAssistant = action(askIdSchema, { can: "assistant.use" }, ({ id }, { user }) => stop(user.id, id), "stop the answer");

export const changeAssistantTalk = action(talkSchema, { can: "assistant.use" }, (c, { user }) => changeTalk(user.id, c), "change the conversation");

export const setAssistantLimit = action(limitSchema, { can: "assistant.limit" }, ({ most }) => setLimit(most), "set the assistant's limit");
