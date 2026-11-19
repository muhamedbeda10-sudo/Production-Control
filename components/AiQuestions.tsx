"use client";

import { useState } from "react";
import { Check, MessageCircleQuestion, Send } from "lucide-react";
import { Modal, ModalActions } from "@/components/Modal";
import { answersText, type AiQuestion, type AiQuestionAnswer } from "@/lib/domain/aiAnswer";

// What the assistant needs the person to decide before it goes on, asked in
// a pop-up: each question with its options to pick (one, or several where it
// says so) and a box to write any other answer. Send hands the answers back
// as the person's next message; closing it leaves them to answer later from
// the button under the answer, or in their own words in the box.

const isAnswered = (a: AiQuestionAnswer) => a.picked.length > 0 || a.other.trim() !== "";

export function AiQuestionsDialog({ questions, onSend, onClose }: {
  questions: readonly AiQuestion[];
  onSend: (text: string) => void;
  onClose: () => void;
}) {
  const [answers, setAnswers] = useState<AiQuestionAnswer[]>(() => questions.map(() => ({ picked: [], other: "" })));
  const text = answersText(questions, answers);
  const answered = answers.filter(isAnswered).length;
  const put = (i: number, a: AiQuestionAnswer) => setAnswers((all) => all.map((x, k) => (k === i ? a : x)));
  const pick = (i: number, q: AiQuestion, option: string) => {
    const a = answers[i];
    const on = a.picked.includes(option);
    // one answer to a single-choice question: a pick replaces anything written
    if (!q.multi) put(i, { picked: on ? [] : [option], other: on ? a.other : "" });
    else put(i, { ...a, picked: on ? a.picked.filter((p) => p !== option) : [...a.picked, option] });
  };
  return (
    <Modal icon={MessageCircleQuestion} tone="ai"
      title="The assistant asks"
      sub={questions.length > 1 ? `${questions.length} questions — answer what you can` : undefined}
      onClose={onClose}
      width="max-w-lg"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (text) onSend(text);
        }}
        className="ai-form"
      >
        <div className="ai-asks">
          {questions.map((q, i) => {
            const a = answers[i];
            const done = isAnswered(a);
            return (
              <fieldset key={q.question} className={`ai-ask ${done ? "ai-ask-done" : ""}`}>
                <legend className="ai-ask-q">
                  <span className="ai-ask-no tabnum" aria-hidden>{done ? <Check size={12} strokeWidth={3} /> : i + 1}</span>
                  <span dir="auto">{q.question}</span>
                  {done && <span className="sr-only">(answered)</span>}
                </legend>
                {q.multi && <p className="ai-field-hint ai-ask-multi">Pick all that apply</p>}
                {q.options.length > 0 && (
                  <div className="ai-picks">
                    {q.options.map((o) => {
                      const on = a.picked.includes(o);
                      return (
                        <label key={o} className={`ai-pick ${on ? "ai-pick-on" : ""}`} dir="auto">
                          <input
                            type={q.multi ? "checkbox" : "radio"}
                            name={`q${i}`}
                            className="sr-only"
                            checked={on}
                            onChange={() => pick(i, q, o)}
                            // a picked radio clicked again lets go of it
                            onClick={() => { if (!q.multi && on) pick(i, q, o); }}
                          />
                          <span className={`ai-pick-mark ${q.multi ? "ai-pick-mark-box" : ""}`} aria-hidden>{on && <Check size={11} strokeWidth={3} />}</span>
                          {o}
                        </label>
                      );
                    })}
                  </div>
                )}
                <input
                  type="text"
                  dir="auto"
                  className="ctl w-full ai-ask-other"
                  aria-label={`${q.question} — your own answer`}
                  placeholder={q.options.length > 0 ? "Other — write your own answer" : "Your answer"}
                  value={a.other}
                  maxLength={300}
                  onChange={(e) => put(i, { picked: !q.multi && e.target.value.trim() ? [] : a.picked, other: e.target.value })}
                />
              </fieldset>
            );
          })}
        </div>
        <ModalActions start={questions.length > 1 ? <span className="tabnum">{answered} of {questions.length} answered</span> : undefined}>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>Answer later</button>
          <button type="submit" className="btn btn-sm btn-ai" disabled={!text}>
            <Send size={14} aria-hidden /> Send
          </button>
        </ModalActions>
      </form>
    </Modal>
  );
}
