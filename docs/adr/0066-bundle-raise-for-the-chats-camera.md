# The /ai bundle baseline raised for the chat's camera

Beda, 12-12 (#520, ADR 0061): the assistant must take a shift paper's photo in the app's chat, as it does on WhatsApp (ADR 0064). The chat's box gains a camera button, the photo's chip and the sent photo in the question's bubble; /ai grows 309.8 → 310.5 kB first-load JS, over its exception limit (`tests/guards/baseline/bundleBudget.json`, ADR 0037).

Already trimmed in the same change: the photo shrinking (`lib/photoShrink.ts`) loads only when a photo is picked, and the clicked-on chip and the photo chip are one component. No engine code reaches a client chunk (checked by the same script). Only /ai's figure is re-taken, as it stood on this change's build; the rule stays: an exception may only shrink, a later raise needs its own ADR (docs/performance.md 5).

## Considered Options

- Load the whole box's extras (dictation, camera, chips) with next/dynamic: saves more, but the box would draw in two steps on every chat open. Left for an /ai trim in its own PR.
- Photos on WhatsApp only: rejected; the app's chat is the front door (Beda 12-12, two priorities) and Read papers' photo already lives in the app.

_No rule test: the rule is enforced by `scripts/bundle-budget.mjs` after `next build` (`npm run check:premerge`), which reads the baseline this ADR re-took._
