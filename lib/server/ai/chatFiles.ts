import "server-only";
import type { DocumentBlockParam } from "@anthropic-ai/sdk/resources/messages/messages";
import type { User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { CHAT_FILE_TYPES, chatFileKind, chatFileName, sheetsText, type ChatFileKind } from "@/lib/domain/chatFiles";
import { parseCsv } from "@/lib/domain/csv";
import { sha256Hex } from "@/lib/server/importFiles";
import { readWorkbook, textGridOf, WorkbookRefused } from "@/lib/server/workbook";

// A file sent to the assistant with a question (ADR 0075): kept as the chat's file (AiFile) and sent to the model with
// that question only, as a document — a PDF as it is (the model reads its pages, drawings included), a workbook or a
// CSV as text, sheet by sheet. The kept chat names it instead (filePlaceholder).

export interface TurnFile {
  fileId: number;
  name: string;
  kind: ChatFileKind;
  block: DocumentBlockParam;
}

export const NOT_A_FILE = "That file is not one the assistant reads: a PDF, an Excel workbook (.xlsx) or a CSV.";

/** The text the model reads of a workbook or a CSV; a refusal's words when the workbook cannot be read. */
async function textOf(kind: "excel" | "csv", bytes: Buffer): Promise<string | { error: string }> {
  if (kind === "csv") return sheetsText([{ name: "CSV", rows: parseCsv(new TextDecoder().decode(bytes).replace(/^﻿/, "")) }]);
  try {
    const book = await readWorkbook(bytes);
    return sheetsText(book.names.map((name) => ({ name, rows: textGridOf(book, name) })));
  } catch (e) {
    return { error: e instanceof WorkbookRefused ? e.message : "The workbook could not be read: open it in Excel, save it and send it again." };
  }
}

/** A file sent with a question, kept as the chat's file and as the model reads it; a refusal's words when it is no
 *  file the assistant reads. */
export async function keepTurnFile(user: Pick<User, "id">, conversationId: number, rawName: string, bytes: Buffer): Promise<TurnFile | { error: string }> {
  const name = chatFileName(rawName);
  const kind = chatFileKind(name, bytes);
  if (!kind) return { error: NOT_A_FILE };
  const text = kind === "pdf" ? null : await textOf(kind, bytes);
  if (text !== null && typeof text !== "string") return text;
  const sha256 = sha256Hex(bytes);
  const file = await prisma.aiFile.create({
    data: { userId: user.id, conversationId, name, kind, type: CHAT_FILE_TYPES[kind], size: bytes.length, sha256, data: new Uint8Array(bytes) },
    select: { id: true },
  });
  const block: DocumentBlockParam = text === null
    ? { type: "document", title: name, source: { type: "base64", media_type: "application/pdf", data: bytes.toString("base64") } }
    : { type: "document", title: name, source: { type: "text", media_type: "text/plain", data: text } };
  return { fileId: file.id, name, kind, block };
}

/** What the model is told of the file that goes with this question. */
export const fileNote = (f: Pick<TurnFile, "fileId" | "name">) =>
  `The file "${f.name}" with this question is kept as the chat's file #${f.fileId}; it goes with this question only, so act on it now (a parts list: one propose_library_parts card per BoM).`;
