"use client";

import { paperKindOf } from "@/components/PaperIcon";
import type { PaperOpen } from "./PaperDialog";
import { paperFile } from "./pictures";
import { fileName, TakeFile } from "./TakeFile";

/** A kept paper out of the chat, named by what it is and not by the name it is stored under. */
export function TakePaper({ paper }: { paper: PaperOpen }) {
  const photo = paperKindOf(paper.name) === "image", title = [paper.title, paper.note].filter(Boolean).join(" ");
  return <TakeFile get={() => paperFile(paper.href, paper.turn, fileName(title, paper.name.split(".").pop() ?? "jpg"))} sample={photo ? ["paper.jpg", "image/jpeg"] : ["paper.pdf", "application/pdf"]} what={title} />;
}
