"use client";

import { isValidElement, type ButtonHTMLAttributes, type ComponentType, type InputHTMLAttributes, type ReactElement, type ReactNode, type SelectHTMLAttributes } from "react";
import Link from "next/link";
import { AlertCircle, Loader2, type LucideProps } from "lucide-react";
import { toneFor } from "@/lib/domain/tones";
import { formatFigure } from "@/lib/domain/format";
import type { Failed } from "@/lib/domain/result";

// The small shared pieces every screen is built from: an empty state, a
// switch, a row of tabs, a settings row and a section card. One look for
// each, so the assistant's tabs, its settings and (later) the rest of the
// app read as one product. Styles live in globals.css under the same names.

type Icon = ComponentType<LucideProps>;
/** An icon as a component, or already rendered — a server component cannot
 *  hand a client component a function, so it passes the element instead. */
export type IconProp = Icon | ReactElement;
const drawIcon = (icon: IconProp, size: number) => (isValidElement(icon) ? icon : (() => { const I = icon as Icon; return <I size={size} aria-hidden />; })());

/** Nothing here yet — an icon, a line that says so, and what to do about it.
 *  An `action` that draws nothing (a PageLink the account may not follow) takes no room. */
export function EmptyState({ icon, title, hint, action, compact = false }: { icon: IconProp; title: ReactNode; hint?: ReactNode; action?: ReactNode; compact?: boolean }) {
  return (
    <div className={`empty ${compact ? "empty-compact" : ""}`}>
      <span className="empty-icon">{drawIcon(icon, compact ? 18 : 22)}</span>
      <p className="empty-title">{title}</p>
      {hint && <p className="empty-hint">{hint}</p>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

export interface TabItem {
  id: string;
  label: string;
  icon?: Icon;
  count?: number;
}

/** A row of tabs under a line, the open one underlined in the brand green.
 *  `iconsOnly` names only the open tab (the docked panel is narrow). */
export function Tabs({ items, value, onChange, label, iconsOnly = false, fill = false, className = "", end }: {
  items: TabItem[];
  value: string;
  onChange: (id: string) => void;
  label: string;
  iconsOnly?: boolean;
  /** The tabs share the row's width (a narrow window's few tabs). */
  fill?: boolean;
  className?: string;
  /** What sits at the end of the row (buttons). */
  end?: ReactNode;
}) {
  return (
    <div className={`tab-strip flex items-center gap-1 ${className}`}>
      <div role="tablist" aria-label={label} className={`no-scrollbar flex items-center min-w-0 ${fill ? "flex-1" : ""}`}>
        {items.map((t) => {
          const on = t.id === value;
          return (
            <button key={t.id} type="button" role="tab" aria-selected={on} onClick={() => onChange(t.id)} title={t.label} className={`tab ${on ? "tab-active" : ""} ${iconsOnly && !on ? "tab-icon" : ""} ${fill ? "flex-1 justify-center" : ""}`}>
              {t.icon && <t.icon size={15} aria-hidden />}
              <span className={iconsOnly && !on ? "sr-only" : ""}>{t.label}</span>
              {t.count !== undefined && t.count > 0 && <span className="tab-count">{t.count > 99 ? "99+" : t.count}</span>}
            </button>
          );
        })}
      </div>
      {end && <div className="ms-auto flex items-center gap-0.5 shrink-0 ps-2">{end}</div>}
    </div>
  );
}

/** One choice of a Segmented: a button (the row's `onChange`) or, with `href`, a link to the page it opens. */
export type SegOption<T extends string> = {
  value: T;
  /** Its name: the tooltip, and what a screen reader says for an icon alone. Shown as the words when there is no icon. */
  label: string;
  icon?: ReactNode;
  /** The words beside the icon (left out: the icon alone, named by `label`); without an icon, shorter words than the label. */
  word?: ReactNode;
  /** A figure after the words (how many rows it holds; "18 of 246" where a part of them is shown). */
  count?: number | string;
  /** What follows (a badge). */
  extra?: ReactNode;
  /** A longer tooltip than the label. */
  title?: string;
  /** A class of its own (a line's colour: line-tr). */
  className?: string;
  href?: string;
};

/** The one switch between a few choices (docs/design-system.md 5): icon and word, the lit one pressed
 *  (`aria-pressed`) or, for links, the page (`aria-current`). `wordsOnPhone={false}` leaves a phone the icons
 *  alone; `onHover` tells a screen which choice the mouse rests on (it fetches that page ahead). */
export function Segmented<T extends string>({ label, options, value, onChange, onHover, disabled, wordsOnPhone = true, scroll, tabs = false, className = "" }: {
  label: string;
  options: readonly SegOption<T>[];
  value: T | null;
  onChange?: (v: T) => void;
  onHover?: (v: T | null) => void;
  disabled?: boolean;
  wordsOnPhone?: boolean;
  /** A link's scroll to the top (next/link): off where the page stays put. */
  scroll?: boolean;
  /** The page's own tabs (its views, its pages, a section's tabs): the open one underlined, not filled (#842).
   *  A filter (a line, a shift) stays a filled switch. */
  tabs?: boolean;
  className?: string;
}) {
  const links = options.some((o) => o.href);
  const Row = links ? "nav" : "div";
  return (
    <Row className={`seg ${tabs ? "seg-tabs hd-tabs" : "hd-segmented"} ${className}`} role={links ? undefined : "group"} aria-label={label}>
      {options.map((o) => {
        const on = o.value === value;
        const face = (
          <>
            {o.icon}
            {o.icon ? o.word !== undefined && <span className={wordsOnPhone ? "seg-word" : "seg-label"}>{o.word}</span> : (o.word ?? o.label)}
            {o.count !== undefined && <b className="tabnum">{o.count}</b>}
            {o.extra}
          </>
        );
        const props = {
          className: `${o.icon ? "seg-icon" : ""} ${o.className ?? ""} ${on ? "on" : ""}`,
          title: o.title ?? (o.icon ? o.label : undefined),
          "aria-label": o.icon && o.word === undefined ? o.label : undefined,
          onPointerEnter: onHover ? () => onHover(o.value) : undefined,
          onPointerLeave: onHover ? () => onHover(null) : undefined,
        };
        return o.href
          ? <Link key={o.value} href={o.href} scroll={scroll} aria-current={on ? "page" : undefined} {...props}>{face}</Link>
          : <button key={o.value} type="button" aria-pressed={on} disabled={disabled} onClick={() => onChange?.(o.value)} {...props}>{face}</button>;
      })}
    </Row>
  );
}

/** A card with a titled head: an icon, the title, a line under it, and
 *  whatever sits at the end of the head (a pill, a button). */
export function SectionCard({ icon, title, description, end, children, className = "", padded = true }: {
  icon?: IconProp;
  title: ReactNode;
  description?: ReactNode;
  end?: ReactNode;
  children: ReactNode;
  className?: string;
  padded?: boolean;
}) {
  return (
    <section className={`section-card ${className}`}>
      <header className="section-head" title={typeof description === "string" ? description : undefined}>
        {/* a tile in the card's own colour, steady across visits */}
        {icon && <span className={`section-icon tone-tile ${toneFor(typeof title === "string" ? title : "")}`}>{drawIcon(icon, 16)}</span>}
        {/* the title keeps room to read; actions that do not fit beside it
            (a phone) move under it instead of squeezing it to a word a line */}
        <div className="min-w-0 flex-[1_1_12rem]">
          {/* h2: a card is a part of the page under its one h1 (heading order, audit 10-12) */}
          <h2 className="section-title">{title}</h2>
          {description && <p className="section-desc">{description}</p>}
        </div>
        {end && <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">{end}</div>}
      </header>
      <div className={padded ? "px-4 pb-4 md:px-5 md:pb-5" : ""}>{children}</div>
    </section>
  );
}

/** A form field: its small label over the control. `hint` is the tooltip;
 *  `note` a line under the control, on screen (a rule the value breaks, what
 *  the setting does). `layout`: "inline" sits in a row of filters, "stack"
 *  takes its grid cell's width, "block" is a form's full-width field (the
 *  popups' forms). */
export function Field({ label, hint, note, layout = "inline", className = "", children }: { label: string; hint?: string; note?: ReactNode; layout?: "inline" | "stack" | "block"; className?: string; children: ReactNode }) {
  const under = note && <span className="text-xs font-normal text-muted">{note}</span>;
  if (layout === "block") {
    return (
      <label className={`block ${className}`}>
        <span className="field-label" title={hint}>{label}</span>
        {children}
        {under}
      </label>
    );
  }
  return (
    <label className={`${layout === "stack" ? "flex gap-1 min-w-0" : "inline-flex gap-0.5"} flex-col ${className}`} title={hint}>
      <FieldLabel>{label}</FieldLabel>
      {children}
      {under}
    </label>
  );
}

/** The small-caps label over a field, or over a group of them (`as="legend"`
 *  in a fieldset): the one label look of a form or a filter row. */
export function FieldLabel({ as: Tag = "span", className = "", children }: { as?: "span" | "legend"; className?: string; children: ReactNode }) {
  return <Tag className={`text-label font-bold text-muted ${className}`}>{children}</Tag>;
}

/** A tick with its words beside it (the box itself is the app's own, app/(now)/globals.css), and a `hint` under them.
 *  `warn` is the tick that overrides a check ("Record anyway"): framed, amber while ticked, in the size around it.
 *  A tick with no words beside it (a table row's) stays a bare input with an aria-label. */
export function Checkbox({ label, hint, warn = false, title, className = "", ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { label: ReactNode; hint?: ReactNode; warn?: boolean }) {
  // a plain tick is a row of its own in a list; the warn one sits in a line of words
  const look = warn ? `inline-flex items-center rounded border px-1.5 py-0.5 font-semibold ${rest.checked ? "border-warn-fg/40 bg-warn-bg text-warn-fg" : "border-border-strong"}` : "flex items-start text-sm";
  return (
    <label className={`gap-1.5 cursor-pointer ${look} ${className}`} title={title}>
      <input type="checkbox" className={warn ? undefined : "mt-0.5 shrink-0"} {...rest} />
      {hint ? <span>{label}<span className="block text-xs text-muted">{hint}</span></span> : label}
    </label>
  );
}

/** A text field: a form's full-width control, or `compact` (.ctl) in a filter
 *  row. A plain field by default; pass `type` for any other kind. */
export function Input({ compact = false, className = "", type = "text", ...rest }: InputHTMLAttributes<HTMLInputElement> & { compact?: boolean }) {
  return <input type={type} {...rest} className={`${compact ? "ctl" : "input"} ${className}`} />;
}

/** A day (or a day and time, a month) typed or picked in a form. A filter's day or period is DateSlicer. */
export function DateInput({ kind = "date", compact = false, className = "", ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { kind?: "date" | "datetime-local" | "month"; compact?: boolean }) {
  return <Input {...rest} type={kind} compact={compact} className={className} />;
}

/** A native list, sized like Input. Filters use FilterSelect instead. */
export function Select({ compact = false, className = "", ...rest }: SelectHTMLAttributes<HTMLSelectElement> & { compact?: boolean }) {
  return <select {...rest} className={`${compact ? "ctl" : "input"} ${className}`} />;
}

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "danger-solid";
/** Each variant in the library's words (hadi-ui, ADR 0131). */
const BUTTON_CLASS: Record<ButtonVariant, string> = { primary: "hd-btn-main", secondary: "hd-btn-plain", ghost: "hd-btn-quiet", danger: "hd-btn-quiet btn-red", "danger-solid": "hd-btn-danger" };
export const buttonClass = (variant: ButtonVariant, size: "sm" | "md" = "md") => `hd-btn ${BUTTON_CLASS[variant]} ${size === "md" ? "btn-lg" : ""}`;

/** The app's one button. `danger` is the quiet red of a row's Delete;
 *  `danger-solid` the filled red that commits it (a confirm dialog). `busy`
 *  disables it, spins its icon and, with `busyLabel`, says what it is doing. */
export function Button({ variant = "secondary", size = "md", icon, busy = false, busyLabel, type = "button", className = "", disabled, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: "sm" | "md";
  icon?: IconProp;
  busy?: boolean;
  busyLabel?: ReactNode;
}) {
  return (
    <button type={type} {...rest} disabled={disabled || busy} aria-busy={busy || undefined} className={`${buttonClass(variant, size)} ${className}`}>
      {busy ? <Loader2 size={size === "sm" ? 13 : 15} className="animate-spin" aria-hidden /> : icon ? drawIcon(icon, size === "sm" ? 13 : 15) : null}
      {busy && busyLabel ? busyLabel : children}
    </button>
  );
}

/** An icon-only button in a row (edit, delete, more): `label` is its name to
 *  a screen reader and its tooltip; a shorter `title` may stand as the tooltip. */
export function IconButton({ icon, label, title, danger = false, size = "sm", busy = false, className = "", disabled, ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "type"> & {
  icon: IconProp;
  label: string;
  danger?: boolean;
  size?: "sm" | "md";
  busy?: boolean;
}) {
  return (
    <button type="button" {...rest} disabled={disabled || busy} aria-busy={busy || undefined} aria-label={label} title={title ?? label} className={`icon-btn ${size === "md" ? "icon-btn-md" : ""} ${danger ? "icon-btn-danger" : ""} ${className}`}>
      {busy ? <Loader2 size={size === "md" ? 16 : 14} className="animate-spin" aria-hidden /> : drawIcon(icon, size === "md" ? 16 : 14)}
    </button>
  );
}

/** What an action answered, under its control. */
export function Note({ msg, className = "" }: { msg: { ok: boolean; text: string } | null; className?: string }) {
  if (!msg) return null;
  return <p className={`text-xs font-semibold ${msg.ok ? "text-ok-fg" : "text-bad-fg"} ${className}`} role="status">{msg.text}</p>;
}

/** A server action's refusal (docs/errors.md, ADR 0035): its one sentence in the bad tone, read out as it appears. Takes
 *  the action's answer (shown only when it failed) or the text itself; nothing to show draws nothing. A field the
 *  refusal names carries `aria-invalid` beside it (`fieldError`, lib/domain/result.ts). */
export function FormError({ error, className = "" }: { error: string | Failed | { ok: true } | null | undefined; className?: string }) {
  const text = typeof error === "string" ? error : error && !error.ok ? error.error : "";
  if (!text) return null;
  return (
    <p className={`alert alert-bad ${className}`} role="alert" dir="auto">
      <AlertCircle size={16} className="shrink-0 mt-px" aria-hidden />
      <span>{text}</span>
    </p>
  );
}

/** A card in the bottom-left corner that offers one thing — desktop alerts, a
 *  new version — with an icon, a line, what it means and its buttons. The
 *  caller picks the layer (`z-*`) and says what the card is to a screen reader:
 *  a dialog that asks, or a status (read out as it appears). */
export function CornerCard({ title, children, actions, className = "", role, label }: {
  title: ReactNode;
  children: ReactNode;
  actions: ReactNode;
  className?: string;
  role: "dialog" | "status";
  label?: string;
}) {
  return (
    <div
      role={role}
      aria-label={label}
      className={`fixed bottom-[calc(1rem+max(var(--bottom-h,0px),env(safe-area-inset-bottom,0px)))] left-4 flex w-[min(360px,calc(100vw-2rem))] gap-3 menu-panel bg-surface p-3 text-foreground animate-[navdrop_0.2s_ease-out] motion-reduce:animate-none no-print ${className}`}
    >
      <div className="min-w-0 flex-1">
        <b className="modal-title block">{title}</b>
        <p className="mt-0.5 text-sm text-muted">{children}</p>
        <div className="mt-2 flex items-center gap-2">{actions}</div>
      </div>
    </div>
  );
}

// ---- figures: one card look for every page ----

/** A row of figures in one frame (.kpi-strip): the cards share their borders
 *  and spread over the width, as many to a line as fit. `tight` packs short
 *  figures closer; `label` names the group for a screen reader. */
export function KpiStrip({ children, label, tight = false, className = "" }: { children: ReactNode; label?: string; tight?: boolean; className?: string }) {
  return (
    <div className={`kpi-strip ${tight ? "kpi-strip-tight" : ""} ${className}`} role={label ? "group" : undefined} aria-label={label}>
      {children}
    </div>
  );
}

/** One figure of a KpiStrip: its name, the figure, and the line under it
 *  (kept off the screen like every card's; a hover reads it, or `hint` when
 *  the hover should say more). `tone` colours the figure (text-bad-fg,
 *  text-warn-fg, text-ok-fg). `children` sit under the
 *  figure (a meter). */
export function Kpi({ label, value, sub, hint, tone = "", children, onPress, pressed }: { label: ReactNode; value: ReactNode; sub?: string; hint?: string; tone?: string; children?: ReactNode;
  /** A figure that narrows the list under it (#931): a button, lit (`pressed`) while its filter is on. */
  onPress?: () => void; pressed?: boolean }) {
  const body = (
    <>
      <div className="kpi-label">{label}</div>
      <div className={`kpi-value ${tone}`}>{typeof value === "number" ? formatFigure(value) : value}</div>
      {children}
      {sub && <div className="kpi-sub">{sub}</div>}
    </>
  );
  return onPress
    ? <button type="button" className="kpi kpi-press" title={hint ?? sub} aria-pressed={pressed} onClick={onPress}>{body}</button>
    : <div className="kpi" title={hint ?? sub}>{body}</div>;
}
