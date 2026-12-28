"use server";

import { askIdSchema, askSchema, cardSchema, keepSchema, limitSchema, mendSchema, notedSchema, phoneGoneSchema, phoneSchema, talkSchema } from "@/lib/schemas/assistant";
import { action } from "@/lib/server/action";
import { decideCard, mendCard } from "@/lib/server/assistant/cards";
import { forget, keep, takeBack } from "@/lib/server/assistant/kept";
import { dropPhone, keepPhone } from "@/lib/server/notices";
import { ask, askOf, changeTalk, setLimit, stop } from "@/lib/server/assistant/talks";

// What a person does with the assistant beside the pages (ADR 0142). What they read of it is app/api/assistant.

export const askAssistant = action(askSchema, { can: "assistant.use" }, (q, { user }) => ask(user.id, q), "ask the assistant");

export const stopAssistant = action(askIdSchema, { can: "assistant.use" }, ({ id }, { user }) => stop(user.id, id), "stop the answer");

export const decideAssistantCard = action(cardSchema, { can: "assistant.use" }, ({ id, save }, { user }) => decideCard(user, id, save), "save the change");

export const mendAssistantCard = action(mendSchema, { can: "assistant.use" }, ({ id, edit, yes }, { user }) => mendCard(user, id, edit, { yes }), "put the row right");

export const changeAssistantTalk = action(talkSchema, { can: "assistant.use" }, (c, { user }) => changeTalk(user.id, c), "change the conversation");

/** What it keeps of the person (#1384), changed in the list itself. */
export const keepAssistant = action(keepSchema, { can: "assistant.use" }, ({ id, kept }, { user }) => keep(user.id, kept, id), "keep it");

export const forgetAssistant = action(askIdSchema, { can: "assistant.use" }, ({ id }, { user }) => forget(user.id, id), "remove it");

/** What it remembered by itself (#1410), taken back under its answer. */
export const undoAssistantNoted = action(notedSchema, { can: "assistant.use" }, async ({ id, at }, { user }) => { await takeBack(user.id, id, at); return (await askOf(user.id, id))!; }, "take it back");

export const setAssistantLimit = action(limitSchema, { can: "assistant.limit" }, ({ most }) => setLimit(most), "set the assistant's limit");

/** The notices on this phone (#1429, ADR 0149): turned on, and off again. */
export const keepNoticePhone = action(phoneSchema, { can: "assistant.use" }, ({ first, ...at }, { user }) => keepPhone(user.id, at, first), "turn the notices on");

export const dropNoticePhone = action(phoneGoneSchema, { can: "assistant.use" }, ({ endpoint }, { user }) => dropPhone(user.id, endpoint), "turn the notices off");
