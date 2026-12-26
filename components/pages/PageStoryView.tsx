"use client";

import { useRouter } from "next/navigation";
import { Decisions, Sign, Story, StoryRows, type SignName } from "hadi-ui";
import type { Told } from "@/components/pages/helpers";

/** The story of the page on screen, told on it in four parts (#1319); from the last one to the next page's. */
export default function PageStoryView({ told, name, sign, chapter, next, onClose }: { told: Told | null; name: string; sign: SignName; chapter: { n: number; of: number }; next?: { page: string; onGo: () => void }; onClose: () => void }) {
  const router = useRouter(), s = told?.story;
  return <Story page={name} sign={<Sign name={sign} />} chapter={chapter} next={next} onClose={onClose} parts={s ? {
    question: s.question,
    now: { ...s.now, body: s.now.bars?.length ? <StoryRows rows={s.now.bars} /> : undefined },
    meaning: s.meaning,
    // the same page may be where it is done, so it is gone to here and the story closes
    decide: { ...s.decide, body: s.decide.ways.length ? <Decisions label="What to decide" items={s.decide.ways.map(({ href, ...w }) => ({ ...w, onGo: () => { onClose(); router.push(href); } }))} /> : undefined },
  } : null} />;
}
