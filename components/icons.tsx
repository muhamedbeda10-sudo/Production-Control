import type { ComponentType, SVGProps } from "react";
import { Boxes, CalendarDays, FoldVertical, Moon, Sparkles, Sun, Truck, UserX, type LucideIcon } from "lucide-react";
import type { ProductLine } from "@/lib/domain/lines";

/** Custom process icons in the lucide stroke style (24×24, stroke 2,
 *  currentColor) so they drop in anywhere a lucide icon fits. */

type IconProps = { size?: number; className?: string } & SVGProps<SVGSVGElement>;

function base(size?: number, className?: string) {
  return {
    width: size ?? 24,
    height: size ?? 24,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    className,
  };
}

/** Fabrication — a laser cutting machine: gantry rail, cutting head, dashed
 *  beam hitting the bed with sparks. */
export function LaserCutterIcon({ size, className, ...rest }: IconProps) {
  return (
    <svg {...base(size, className)} {...rest} aria-hidden>
      {/* nozzle cone, dashed beam, and the workpiece SPLIT where the beam cuts */}
      <path d="M9 2h6v3.5L13 9h-2L9 5.5z" />
      <path d="M12 10.5v4" strokeDasharray="0.5 3" />
      <path d="M4 19h5.5" />
      <path d="M14.5 19h5.5" />
      <path d="M8.5 15.5 7 17" />
      <path d="m15.5 15.5 1.5 1.5" />
    </svg>
  );
}

/** Welding — the welder's mask with the visor slit. */
export function WeldingIcon({ size, className, ...rest }: IconProps) {
  return (
    <svg {...base(size, className)} {...rest} aria-hidden>
      <path d="M6 3h12v9a6 6 0 0 1-12 0z" />
      <path d="M9 9.5h6" />
      <path d="M12 2v1" />
      <path d="M4 21c2.5-2.2 13.5-2.2 16 0" />
    </svg>
  );
}

/** Painting — powder-coating spray gun: body, nozzle and the powder cloud. */
export function PowderCoatIcon({ size, className, ...rest }: IconProps) {
  return (
    <svg {...base(size, className)} {...rest} aria-hidden>
      <path d="M3 5h7l2 3-2 3H3z" />
      <path d="M5 11v6a2 2 0 0 0 2 2h1" />
      <path d="M12 8h2" />
      <path d="M17.5 5.5v.01" />
      <path d="M20 8v.01" />
      <path d="M17.5 10.5v.01" />
      <path d="M20.5 12.5v.01" />
      <path d="M18 13.5v.01" />
    </svg>
  );
}

/** Transformers — the tank seen from the front: three bushings on its lid
 *  and a cooling fin on each side. Its outline is nothing like the LV
 *  cabinet's, so the two read apart at a glance in the line switch. */
export function TransformerIcon({ size, className, ...rest }: IconProps) {
  return (
    <svg {...base(size, className)} {...rest} aria-hidden>
      <rect x="5" y="10" width="14" height="10" rx="1.5" />
      <path d="M8 10V4.5M12 10V4.5M16 10V4.5" />
      <path d="M2 13v4M22 13v4" />
    </svg>
  );
}

/** LV panels — a tall switchboard cabinet with the live-parts bolt on its door. */
export function LvPanelIcon({ size, className, ...rest }: IconProps) {
  return (
    <svg {...base(size, className)} {...rest} aria-hidden>
      <rect x="5" y="2.5" width="14" height="19" rx="1.5" />
      <path d="M13 6.5 9.5 12.5h5L11 17.5" />
    </svg>
  );
}

/** A meter box: the box with its meter's round dial behind the window and the
 *  reading slot under it. */
export function MeterBoxIcon({ size, className, ...rest }: IconProps) {
  return (
    <svg {...base(size, className)} {...rest} aria-hidden>
      <rect x="4.5" y="3" width="15" height="18" rx="1.5" />
      <circle cx="12" cy="10" r="3.5" />
      <path d="M12 10l1.8-1.8M9 16.5h6" />
    </svg>
  );
}

/** The weekly plan — one week torn off the calendar: a single row of days
 *  under the rings. Short and wide where the month's calendar is a full page. */
export function WeekPlanIcon({ size, className, ...rest }: IconProps) {
  return (
    <svg {...base(size, className)} {...rest} aria-hidden>
      <rect x="2" y="7" width="20" height="11" rx="2" />
      <path d="M7 4.5v4M17 4.5v4" />
      <path d="M7 13h.01M12 13h.01M17 13h.01" />
    </svg>
  );
}

/** The shift log's three choices — the day shift, the night shift, absent —
 *  wherever one is picked or shown (the roster, the usual shifts). */
export const ATTENDANCE_ICON = { day: Sun, night: Moon, absent: UserX } as const satisfies Record<string, LucideIcon>;

/** Each product line's icon — the line switch shows these, not the names. */
export const LINE_ICON: Record<ProductLine, ComponentType<{ size?: number; className?: string }>> = {
  TR: TransformerIcon,
  LV: LvPanelIcon,
  MB: MeterBoxIcon,
};

/** The Plan Tracker's two plans — the Monthly | Weekly switch shows these. */
export const PLAN_VIEW_ICON: Record<"monthly" | "weekly", ComponentType<{ size?: number; className?: string }>> = {
  monthly: CalendarDays,
  weekly: WeekPlanIcon,
};

/** A tracker stage's icon — the Floor menu's for the four departments, a
 *  truck for Delivered, the Close-out log's boxes for the ERP — so the Dept filter
 *  shows icons, not words. */
export const STAGE_ICON: Record<string, ComponentType<{ size?: number; className?: string }>> = {
  Cut: LaserCutterIcon,
  Welding: WeldingIcon,
  ShotBlast: Sparkles,
  Painting: PowderCoatIcon,
  Delivered: Truck,
  // the Close-out columns' pick in the Plan Tracker's Dept filter — the Close-out log's icon
  Closeout: Boxes,
  // the LV panels' stages: punching and bending are its sheet work, like the transformers' fabrication
  Punching: LaserCutterIcon,
  // bending folds the punched sheet: its own icon, so the LV Dept filter tells it from punching
  Bending: FoldVertical,
};


