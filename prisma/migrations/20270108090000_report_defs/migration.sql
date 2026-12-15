-- Reports (#802, ADR 0107, Beda 15-12): each report a definition stored as data, one tab each, made and changed through
-- the API's cards with no release (lib/domain/reports/spec.ts, checked by checkReportSpec on every write and read).

-- CreateTable
CREATE TABLE "ReportDef" (
    "id" SERIAL NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "spec" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT,

    CONSTRAINT "ReportDef_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReportDef_slug_key" ON "ReportDef"("slug");

-- What the API checks, kept by the database too.
ALTER TABLE "ReportDef" ADD CONSTRAINT "ReportDef_check" CHECK ("slug" ~ '^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$' AND btrim("title") <> '' AND jsonb_typeof("spec") = 'object');

-- Every change in Change history (who, when, old -> new); the actor is named by the app (lib/db.ts AUDITED).
SELECT audit_table('ReportDef', 'id');

-- The assistant may read the definitions (no person's data in them).
GRANT SELECT ON TABLE public."ReportDef" TO ai_reader;

-- The Dashboard, rebuilt as the first report (Beda 15-12: its content and look change through the API too): the
-- screen it was, block for block, every figure from the report sources (lib/server/reports/sources.ts).
INSERT INTO "ReportDef" ("slug", "title", "position", "spec", "updatedAt", "updatedBy") VALUES ('dashboard', 'Dashboard', 0, '{
 "v": 1,
 "title": "Dashboard",
 "about": "The lines, the shift''s production, the last 7 days and why orders are late, the readings as of now, the week''s and month''s KPIs, the stage details and every MO of the three lines with its delay note. Every figure is the engine''s and opens the rows behind it.",
 "filters": [
  {
   "kind": "day",
   "label": "Day"
  },
  {
   "kind": "shift",
   "label": "Shift",
   "default": "full"
  },
  {
   "kind": "planMonth",
   "label": "Plan month"
  }
 ],
 "pages": [
  {
   "id": "dashboard",
   "title": "Dashboard",
   "sections": [
    {
     "blocks": [
      {
       "kind": "cards",
       "query": {
        "source": "lines"
       },
       "title": "{lineName}",
       "sub": "{mos} MOs · {open} open",
       "icon": "line",
       "link": {
        "screen": "tracker",
        "line": "{line}",
        "month": "{$trackerMonth}",
        "status": "all",
        "stage": "",
        "closed": "1"
       },
       "badge": {
        "text": "{delayed} delayed MOs",
        "when": "{delayed}",
        "link": {
         "screen": "tracker",
         "line": "{line}",
         "month": "{$trackerMonth}",
         "status": "delayed",
         "stage": ""
        },
        "hint": "{inProgress} not late · {finished} finished"
       },
       "stats": [
        {
         "label": "Planned units",
         "value": "planned",
         "link": {
          "screen": "tracker",
          "line": "{line}",
          "month": "{$trackerMonth}",
          "status": "all",
          "stage": "",
          "closed": "1"
         },
         "hint": "Whole units the plan asks for"
        },
        {
         "label": "Done units",
         "value": "done",
         "tone": "ok",
         "link": {
          "screen": "tracker",
          "line": "{line}",
          "month": "{$trackerMonth}",
          "status": "all",
          "stage": "",
          "closed": "1"
         },
         "hint": "Whole units with every component at its finishing stage"
        },
        {
         "label": "Remaining",
         "value": "remaining",
         "link": {
          "screen": "tracker",
          "line": "{line}",
          "month": "{$trackerMonth}",
          "status": "",
          "stage": ""
         },
         "hint": "Planned minus done"
        }
       ],
       "meters": [
        {
         "label": "Units complete",
         "value": "complete",
         "link": {
          "screen": "tracker",
          "line": "{line}",
          "month": "{$trackerMonth}",
          "status": "all",
          "stage": "",
          "closed": "1"
         },
         "hint": "Whole units done ÷ planned"
        },
        {
         "label": "Components",
         "value": "achievement",
         "link": {
          "screen": "tracker",
          "line": "{line}",
          "month": "{$trackerMonth}",
          "status": "all",
          "stage": "",
          "closed": "1"
         },
         "hint": "Component achievement: the average progress of all components, every stage counted (half-made work counts here, not in units complete)"
        }
       ],
       "notes": [
        "[[Made on {$day|day}: {madeOnDay} units (day {madeDay} · night {madeNight})]][[ · supplied {suppliedOnDay} pcs (MTR)]]"
       ],
       "links": [
        {
         "text": "{waitingStage} · {waitingMos} MOs waiting",
         "link": {
          "screen": "tracker",
          "line": "{line}",
          "month": "{$trackerMonth}",
          "status": "",
          "stage": "{waitingPick}"
         },
         "when": "{waitingStage}"
        },
        {
         "text": "{missingMos} MOs missing parts",
         "link": {
          "screen": "tracker",
          "line": "{line}",
          "month": "{$trackerMonth}",
          "status": "missing",
          "stage": ""
         }
        }
       ]
      }
     ],
     "id": "lines",
     "title": "Lines",
     "note": "[[Plan month {$month} · ]]units of the plan MOs (every month when none is picked) · through {$day|day}"
    },
    {
     "blocks": [
      {
       "kind": "tiles",
       "items": [
        {
         "label": "Pieces {word}",
         "query": {
          "source": "shiftStages",
          "where": [
           {
            "field": "stage",
            "op": "eq",
            "value": "Cutting"
           }
          ]
         },
         "value": "pieces",
         "icon": "Cutting",
         "sub": "{split}",
         "link": {
          "screen": "log",
          "day": "{$day}",
          "output": "Cutting",
          "shift": "{$shiftLabel}"
         }
        },
        {
         "label": "Pieces {word}",
         "query": {
          "source": "shiftStages",
          "where": [
           {
            "field": "stage",
            "op": "eq",
            "value": "Bending"
           }
          ]
         },
         "value": "pieces",
         "icon": "Bending",
         "sub": "{split}",
         "link": {
          "screen": "log",
          "day": "{$day}",
          "output": "Bending",
          "shift": "{$shiftLabel}"
         }
        },
        {
         "label": "Pieces {word}",
         "query": {
          "source": "shiftStages",
          "where": [
           {
            "field": "stage",
            "op": "eq",
            "value": "Welding"
           }
          ]
         },
         "value": "pieces",
         "icon": "Welding",
         "sub": "{split}",
         "link": {
          "screen": "log",
          "day": "{$day}",
          "output": "Welding",
          "shift": "{$shiftLabel}"
         }
        },
        {
         "label": "Pieces {word}",
         "query": {
          "source": "shiftStages",
          "where": [
           {
            "field": "stage",
            "op": "eq",
            "value": "Painting"
           }
          ]
         },
         "value": "pieces",
         "icon": "Painting",
         "sub": "{split}",
         "link": {
          "screen": "log",
          "day": "{$day}",
          "output": "Painting",
          "shift": "{$shiftLabel}"
         }
        },
        {
         "label": "Machines / stations",
         "query": {
          "source": "shiftRun"
         },
         "value": "machines",
         "icon": "machines",
         "sub": "{entries} log entries[[ · {flagged} flagged]]",
         "link": {
          "screen": "shifts",
          "day": "{$day}",
          "view": "downtime"
         }
        },
        {
         "label": "Unplanned stops",
         "query": {
          "source": "shiftRun"
         },
         "value": "stopHours",
         "icon": "clock",
         "sub": "machine-hours · whole day",
         "link": {
          "screen": "shifts",
          "day": "{$day}",
          "view": "downtime"
         }
        },
        {
         "label": "Workers present",
         "query": {
          "source": "shiftRun"
         },
         "value": "present",
         "icon": "people",
         "sub": "TR {presentTR} · LV/MB {presentLV} · absent {absent}",
         "alert": {
          "when": "{noAttendance}",
          "text": "{noAttendance} shift(s) with production, no attendance paper"
         },
         "link": {
          "screen": "log",
          "day": "{$day}",
          "kind": "att",
          "shift": "{$shiftLabel}"
         }
        },
        {
         "label": "Supplied to Area 2",
         "query": {
          "source": "shiftRun"
         },
         "value": "supplied",
         "icon": "truck",
         "sub": "{mtrLines} MTR rows · whole day",
         "link": {
          "screen": "mtr",
          "from": "{$day}",
          "to": "{$day}"
         }
        }
       ]
      }
     ],
     "id": "shift",
     "title": "Shift production",
     "note": "{$day|day} · [[{$shiftLabel} shift · ]]pieces per stage, all plan months",
     "span": 3
    },
    {
     "blocks": [
      {
       "kind": "meters",
       "query": {
        "source": "lines"
       },
       "label": "{lineName}",
       "value": "outputVsTarget",
       "text": "{madeOnDay} [[of {target} a day]]",
       "sub": "Day {madeDay} · Night {madeNight}[[ · {diff|sign} vs target]]",
       "link": {
        "screen": "log",
        "day": "{$day}",
        "lineOf": "{line}"
       }
      }
     ],
     "id": "target",
     "title": "Output vs daily target",
     "note": "{$day|day} · whole day (day + night) · units · no shift target is set, so a shift is not judged",
     "span": 2
    },
    {
     "blocks": [
      {
       "kind": "chart",
       "form": "bar",
       "query": {
        "source": "unitsByDay",
        "window": 7
       },
       "x": "label",
       "y": [
        "made"
       ],
       "id": "made-7d",
       "each": "line",
       "targets": [
        {
         "field": "target",
         "label": "Daily target"
        }
       ],
       "labels": true,
       "unit": "units",
       "height": 260,
       "link": {
        "screen": "log",
        "day": "{day}",
        "lineOf": "{line}"
       }
      },
      {
       "kind": "chart",
       "form": "bar",
       "query": {
        "source": "orders",
        "where": [
         {
          "field": "status",
          "op": "eq",
          "value": "Delayed"
         }
        ],
        "groupBy": [
         "cause"
        ],
        "measures": [
         {
          "id": "mos",
          "agg": "count",
          "label": "Delayed MOs"
         }
        ],
        "sort": [
         {
          "by": "mos",
          "desc": true
         }
        ]
       },
       "x": "cause",
       "y": [
        "mos"
       ],
       "id": "why-late",
       "title": "Why orders are late",
       "horizontal": true,
       "labels": true,
       "link": {
        "screen": "report",
        "slug": "dashboard",
        "day": "{$day}",
        "shift": "{$shift}",
        "month": "{$month}",
        "status": "Delayed",
        "reason": "{cause}",
        "hash": "orders"
       },
       "empty": "No delayed MO on this day"
      }
     ],
     "id": "trend",
     "title": "Last 7 days",
     "note": "Units made a day to {$day|day} · whole days (the shift does not apply) · a day with no paper is left empty, never 0 · tap a day for its papers",
     "cols": 2
    },
    {
     "blocks": [
      {
       "kind": "table",
       "query": {
        "source": "delivery"
       },
       "columns": [
        {
         "field": "lineName",
         "label": "Line"
        },
        {
         "field": "onTime",
         "label": "On-time to plan · month to date",
         "sub": "[[{onTimeQty} of {qtyDue} · {covered} of {dueLines} oven-day lines in full]]",
         "empty": "{onTimeText}",
         "hint": "Σ min(quantity due, units painted or delivered (MTR) by its oven day) ÷ Σ quantity due, over the weekly sheets'' component oven days this month before today. LV / MB record no receipt: Not available."
        },
        {
         "field": "overdueQty",
         "label": "Overdue",
         "tone": "bad",
         "link": {
          "screen": "report",
          "slug": "dashboard",
          "lineOf": "{line}",
          "status": "Delayed",
          "hash": "orders"
         },
         "sub": "[[{overdueMos} MOs · oldest {oldestDue|day}]]",
         "hint": "Open units of the Delayed orders (past their due day), with the oldest due day."
        },
        {
         "field": "atRiskQty",
         "label": "At risk · next 3 working days",
         "sub": "{atRiskMos} MOs[[ · {unassessed} unassessed]]",
         "hint": "Open units of the orders due in the next 3 working days that the line''s pace finishes after it; beside it the open units no due day or target lets the app judge."
        },
        {
         "field": "kits",
         "label": "Kits ready · due in 3 working days",
         "sub": "[[{kitsReady} of {kitsNeed}]]",
         "empty": "{kitsText}",
         "hint": "Σ min(balance due, kits made and not yet transferred) ÷ Σ balance due, orders due today to the end of the 3 working days."
        },
        {
         "field": "blocker",
         "label": "Top blocker",
         "link": {
          "screen": "row",
          "field": "blockerHref"
         }
        }
       ],
       "id": "now-table",
       "pageSize": 10
      }
     ],
     "id": "now",
     "title": "Now",
     "note": "Units · as of today ({$today|day}), whatever day is picked · hover a heading for how it is counted"
    },
    {
     "blocks": [
      {
       "kind": "table",
       "query": {
        "source": "kpis"
       },
       "columns": [
        {
         "field": "kpi",
         "label": "KPI"
        }
       ],
       "id": "kpi",
       "pivot": {
        "rows": [
         "kpi"
        ],
        "cols": "lineName",
        "value": "value",
        "formatField": "format"
       },
       "pageSize": 30,
       "splitBy": "periodLabel"
      }
     ],
     "id": "kpis",
     "title": "Production KPIs",
     "note": "The week and the month to {$day|day}, per line · line targets are set on Planning library › Factory settings",
     "cols": 2
    },
    {
     "blocks": [
      {
       "kind": "notes",
       "query": {
        "source": "kpis",
        "groupBy": [
         "periodLabel"
        ],
        "measures": [
         {
          "id": "stops",
          "agg": "first",
          "field": "stops"
         }
        ]
       },
       "text": "{periodLabel}: {stops}"
      }
     ]
    },
    {
     "blocks": [
      {
       "kind": "table",
       "query": {
        "source": "stageDone"
       },
       "columns": [
        {
         "field": "lineName",
         "label": "Line"
        }
       ],
       "id": "stage-done",
       "pivot": {
        "rows": [
         "lineName"
        ],
        "cols": "stage",
        "value": "share",
        "format": "pct",
        "sub": "{text}",
        "meter": true,
        "link": {
         "screen": "tracker",
         "line": "{line}",
         "month": "{$trackerMonth}",
         "status": "all",
         "stage": "{pick}",
         "closed": "1"
        }
       }
      }
     ],
     "id": "stages",
     "title": "Done per stage",
     "note": "[[Plan month {$month} · ]]complete units ÷ planned"
    },
    {
     "blocks": [
      {
       "kind": "table",
       "query": {
        "source": "componentProgress"
       },
       "columns": [
        {
         "field": "component",
         "label": "Component"
        }
       ],
       "id": "component-progress",
       "pivot": {
        "rows": [
         "component"
        ],
        "cols": "stage",
        "value": "share",
        "format": "pct",
        "tone": "pct",
        "link": {
         "screen": "tracker",
         "line": "{line}",
         "month": "{$trackerMonth}",
         "status": "all",
         "stage": "{pick}",
         "closed": "1"
        }
       },
       "splitBy": "lineName"
      }
     ],
     "id": "components",
     "title": "Component progress",
     "note": "[[Plan month {$month} · ]]units done ÷ units required",
     "cols": 3
    },
    {
     "blocks": [
      {
       "kind": "table",
       "query": {
        "source": "orders",
        "where": [
         {
          "field": "status",
          "op": "eq",
          "value": "Delayed"
         }
        ],
        "sort": [
         {
          "by": "daysLate",
          "desc": true
         },
         {
          "by": "shortage",
          "desc": true
         }
        ],
        "limit": 5
       },
       "columns": [
        {
         "field": "mo",
         "label": "MO",
         "link": {
          "screen": "order",
          "mo": "{mo}",
          "line": "{line}"
         },
         "empty": "No MO"
        },
        {
         "field": "fg",
         "label": "Model"
        },
        {
         "field": "due",
         "label": "Due",
         "sub": "[[{daysLate} d late]]"
        },
        {
         "field": "remaining",
         "label": "Shortage",
         "sub": "of {planned}"
        },
        {
         "field": "cause",
         "label": "Cause"
        },
        {
         "field": "action",
         "label": "Corrective action"
        },
        {
         "field": "expected",
         "label": "Deadline"
        }
       ],
       "id": "top-exceptions",
       "title": "Top 5 exceptions",
       "pageSize": 5
      },
      {
       "kind": "table",
       "query": {
        "source": "orders"
       },
       "columns": [
        {
         "field": "status",
         "label": "Status",
         "badge": {
          "Delayed": "danger",
          "In Progress": "info",
          "Completed": "success"
         }
        },
        {
         "field": "line",
         "label": "Line",
         "format": "text"
        },
        {
         "field": "mo",
         "label": "MO · SOI",
         "link": {
          "screen": "order",
          "mo": "{mo}",
          "line": "{line}"
         },
         "sub": "{soi}",
         "empty": "No MO"
        },
        {
         "field": "product",
         "label": "Product · FG",
         "sub": "{fg}"
        },
        {
         "field": "planned",
         "label": "Planned"
        },
        {
         "field": "dayShift",
         "label": "Day",
         "hint": "Whole units finished on the day shift"
        },
        {
         "field": "nightShift",
         "label": "Night",
         "hint": "Whole units finished on the night shift"
        },
        {
         "field": "done",
         "label": "Done",
         "link": {
          "screen": "trace",
          "mo": "{mo}",
          "line": "{line}"
         },
         "hint": "Whole units done to date"
        },
        {
         "field": "suppliedOnDay",
         "label": "Supplied",
         "sub": "[[of {suppliedToDate} to date]]",
         "hint": "TR units supplied to Area 2 (the MTR): on the day / to date; LV and MB have no supply stage"
        },
        {
         "field": "remaining",
         "label": "Left"
        },
        {
         "field": "achievement",
         "label": "Achieved",
         "tone": "pct",
         "hint": "Achievement: the average progress of all components, every stage counted"
        },
        {
         "field": "shortage",
         "label": "Short",
         "hint": "Shortage = 100% − achievement"
        },
        {
         "field": "due",
         "label": "Due"
        },
        {
         "field": "daysLate",
         "label": "Days late",
         "tone": "bad",
         "hint": "Calendar days past the due day on the report day"
        },
        {
         "field": "expected",
         "label": "Expected",
         "sub": "[[{expectedHow}]]",
         "hint": "Expected completion of a delayed MO: typed on its note, else computed"
        },
        {
         "field": "cause",
         "label": "Delay reason · recovery",
         "sub": "[[{action}]]"
        }
       ],
       "id": "mos",
       "search": [
        "mo",
        "soi",
        "so",
        "product",
        "fg"
       ],
       "searchParam": "q",
       "filters": [
        {
         "field": "line",
         "label": "Line",
         "param": "lineOf"
        },
        {
         "field": "status",
         "label": "Status",
         "param": "status"
        },
        {
         "field": "cause",
         "label": "Delay reason",
         "param": "reason"
        }
       ],
       "rowAction": "delayNote",
       "pageSize": 100,
       "empty": "No MO under these filters"
      }
     ],
     "id": "orders",
     "title": "Orders",
     "note": "{$day|day} · whole day · every MO of the three lines open or worked on the day · the filters below narrow this table only"
    }
   ]
  }
 ]
}'::jsonb, CURRENT_TIMESTAMP, 'migration');
