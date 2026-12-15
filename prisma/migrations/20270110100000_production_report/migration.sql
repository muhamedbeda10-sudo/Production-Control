-- The Production report (#802 part 2, ADR 0107, Beda 15-12): the sheet's production report rebuilt as a report on Reports,
-- its second tab: Summary (with the day's checks), Daily Report (the departments and their attendance), Machine Logs,
-- Delayed MOs, MTR (the week's plan against the supply), Extra work and Sources (the paper rows behind each figure, which
-- every department figure and machine row opens, on screen and inside the Excel file). Changed through the API's cards.
INSERT INTO "ReportDef" ("slug", "title", "position", "spec", "updatedAt", "updatedBy") VALUES (
'production', 'Production report', 1, '{
 "v": 1,
 "title": "Production report",
 "about": "The day''s production report of the three lines (the sheet''s report rebuilt): the summary, the departments with their attendance, what each machine made, the delayed MOs, the MTR against the week''s plan and the extra work. Every figure opens the paper rows behind it (Sources), on screen and in the Excel file.",
 "filters": [
  {
   "kind": "day",
   "label": "Day"
  },
  {
   "kind": "shift",
   "label": "Shift",
   "default": "full"
  }
 ],
 "pages": [
  {
   "id": "summary",
   "title": "Summary",
   "sections": [
    {
     "blocks": [
      {
       "kind": "notes",
       "query": {
        "source": "checks"
       },
       "text": "{level} · {source}: {what}",
       "tone": "warn",
       "link": {
        "screen": "row",
        "field": "href"
       },
       "empty": "Ready: nothing to correct on this day"
      }
     ],
     "id": "checks",
     "title": "Checks of the day",
     "note": "what to know before the figures are sent: Blocked = do not send; the rest are warnings"
    },
    {
     "blocks": [
      {
       "kind": "tiles",
       "items": [
        {
         "label": "Transformers made",
         "query": {
          "source": "lines",
          "where": [
           {
            "field": "line",
            "op": "eq",
            "value": "TR"
           }
          ]
         },
         "value": "madeOnDay",
         "icon": "target",
         "sub": "Day {madeDay} · Night {madeNight}[[ · target {target}]]",
         "link": {
          "screen": "report",
          "page": "daily",
          "day": "{$day}",
          "shift": "{$shift}"
         }
        },
        {
         "label": "LV panels made",
         "query": {
          "source": "lines",
          "where": [
           {
            "field": "line",
            "op": "eq",
            "value": "LV"
           }
          ]
         },
         "value": "madeOnDay",
         "icon": "target",
         "sub": "Day {madeDay} · Night {madeNight}[[ · target {target}]]",
         "link": {
          "screen": "report",
          "page": "daily",
          "day": "{$day}",
          "shift": "{$shift}"
         }
        },
        {
         "label": "Meter boxes made",
         "query": {
          "source": "lines",
          "where": [
           {
            "field": "line",
            "op": "eq",
            "value": "MB"
           }
          ]
         },
         "value": "madeOnDay",
         "icon": "target",
         "sub": "Day {madeDay} · Night {madeNight}[[ · target {target}]]",
         "link": {
          "screen": "report",
          "page": "daily",
          "day": "{$day}",
          "shift": "{$shift}"
         }
        },
        {
         "label": "Pieces by machine",
         "query": {
          "source": "machineLog",
          "measures": [
           {
            "id": "pcs",
            "agg": "sum",
            "field": "total"
           },
           {
            "id": "machines",
            "agg": "distinct",
            "field": "machine"
           }
          ]
         },
         "value": "pcs",
         "icon": "machines",
         "sub": "{machines} machines / stations",
         "link": {
          "screen": "report",
          "page": "machines",
          "day": "{$day}",
          "shift": "{$shift}"
         }
        },
        {
         "label": "Workers present",
         "query": {
          "source": "shiftRun"
         },
         "value": "present",
         "icon": "people",
         "sub": "{absent} absent[[ · {noAttendance} shifts without attendance]]",
         "link": {
          "screen": "report",
          "page": "daily",
          "day": "{$day}",
          "shift": "{$shift}",
          "hash": "att-tr"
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
          "screen": "report",
          "page": "mtr",
          "day": "{$day}",
          "shift": "{$shift}"
         }
        },
        {
         "label": "Delayed MOs",
         "query": {
          "source": "orders",
          "where": [
           {
            "field": "status",
            "op": "eq",
            "value": "Delayed"
           }
          ],
          "measures": [
           {
            "id": "mos",
            "agg": "count"
           }
          ]
         },
         "value": "mos",
         "icon": "alert",
         "tone": "bad",
         "link": {
          "screen": "report",
          "page": "delayed",
          "day": "{$day}",
          "shift": "{$shift}"
         }
        }
       ]
      }
     ],
     "title": "The day"
    },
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
        "status": "all",
        "stage": "",
        "closed": "1"
       },
       "badge": {
        "text": "{delayed} delayed MOs",
        "when": "{delayed}",
        "link": {
         "screen": "report",
         "page": "delayed",
         "day": "{$day}",
         "shift": "{$shift}"
        }
       },
       "stats": [
        {
         "label": "Planned",
         "value": "planned"
        },
        {
         "label": "Done",
         "value": "done"
        },
        {
         "label": "Remaining",
         "value": "remaining"
        },
        {
         "label": "Made on the day",
         "value": "madeOnDay"
        },
        {
         "label": "Vs target",
         "value": "diff",
         "format": "sign",
         "tone": "sign"
        }
       ],
       "meters": [
        {
         "label": "Units complete",
         "value": "complete"
        },
        {
         "label": "Components",
         "value": "achievement"
        }
       ],
       "notes": [],
       "links": []
      }
     ],
     "title": "Lines"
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
       "height": 240
      }
     ],
     "title": "Units made · last 7 days",
     "span": 3,
     "cols": 3
    },
    {
     "blocks": [
      {
       "kind": "chart",
       "form": "bar",
       "query": {
        "source": "shiftStages"
       },
       "x": "stage",
       "y": [
        "day",
        "night"
       ],
       "id": "stage-pieces",
       "stacked": true,
       "labels": true,
       "unit": "pieces",
       "height": 240,
       "link": {
        "screen": "report",
        "page": "machines",
        "day": "{$day}",
        "shift": "{$shift}"
       }
      }
     ],
     "title": "Pieces by stage",
     "span": 2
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
          "by": "remaining",
          "desc": true
         }
        ],
        "limit": 10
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
         "sub": "{soi}",
         "empty": "No MO"
        },
        {
         "field": "lineName",
         "label": "Line"
        },
        {
         "field": "product",
         "sub": "{fg}"
        },
        {
         "field": "planned"
        },
        {
         "field": "done"
        },
        {
         "field": "remaining",
         "label": "Left"
        },
        {
         "field": "due",
         "sub": "[[{daysLate} d late]]"
        },
        {
         "field": "cause",
         "label": "Why late"
        },
        {
         "field": "action",
         "label": "Recovery plan"
        }
       ],
       "id": "top-delayed",
       "empty": "No delayed MO on this day"
      }
     ],
     "title": "Most delayed MOs",
     "note": "the ten latest; all of them on Delayed MOs"
    }
   ]
  },
  {
   "id": "daily",
   "title": "Daily Report",
   "sections": [
    {
     "blocks": [
      {
       "kind": "table",
       "query": {
        "source": "lines"
       },
       "columns": [
        {
         "field": "lineName",
         "label": "Line",
         "link": {
          "screen": "tracker",
          "line": "{line}",
          "status": "all",
          "stage": "",
          "closed": "1"
         }
        },
        {
         "field": "open",
         "label": "Open MOs"
        },
        {
         "field": "finished",
         "label": "Finished"
        },
        {
         "field": "inProgress",
         "label": "In progress"
        },
        {
         "field": "delayed",
         "label": "Delayed",
         "tone": "bad",
         "link": {
          "screen": "report",
          "page": "delayed",
          "day": "{$day}",
          "shift": "{$shift}"
         }
        },
        {
         "field": "planned"
        },
        {
         "field": "done"
        },
        {
         "field": "remaining"
        },
        {
         "field": "achievement",
         "label": "Achievement",
         "meter": true
        },
        {
         "field": "madeOnDay",
         "label": "Made on the day"
        },
        {
         "field": "target",
         "label": "Target / day"
        },
        {
         "field": "outputVsTarget",
         "label": "Output vs target",
         "tone": "pct"
        }
       ],
       "id": "lines",
       "total": [
        "open",
        "finished",
        "inProgress",
        "delayed",
        "planned",
        "done",
        "remaining",
        "madeOnDay"
       ]
      }
     ],
     "title": "Lines",
     "note": "the plan as it stands on the day (every plan month)"
    },
    {
     "blocks": [
      {
       "kind": "table",
       "query": {
        "source": "departments",
        "where": [
         {
          "field": "line",
          "op": "eq",
          "value": "TR"
         }
        ]
       },
       "columns": [
        {
         "field": "dept",
         "label": "Department"
        },
        {
         "field": "target",
         "label": "Target / day"
        },
        {
         "field": "achieved",
         "label": "Achieved",
         "tone": "pct"
        }
       ],
       "id": "dept-tr",
       "pivot": {
        "rows": [
         "dept"
        ],
        "cols": "label",
        "value": "shown",
        "after": [
         "target",
         "achieved"
        ],
        "formatField": "shownFormat",
        "link": {
         "screen": "report",
         "page": "{behind}",
         "day": "{$day}",
         "shift": "{$shift}",
         "fig": "{figTitle}"
        }
       },
       "empty": "No department of this line worked on the day"
      }
     ],
     "id": "departments-tr",
     "title": "Transformers · departments",
     "note": "whole components the department finished · + pcs = pieces that made no whole unit yet · open a figure for its paper rows",
     "span": 3
    },
    {
     "blocks": [
      {
       "kind": "table",
       "query": {
        "source": "deptAttendance",
        "where": [
         {
          "field": "area",
          "op": "eq",
          "value": "TR"
         }
        ]
       },
       "columns": [
        {
         "field": "dept",
         "label": "Department",
         "link": {
          "screen": "shifts",
          "day": "{$day}",
          "view": ""
         }
        },
        {
         "field": "total"
        },
        {
         "field": "present"
        },
        {
         "field": "absent",
         "tone": "bad"
        },
        {
         "field": "vacation"
        },
        {
         "field": "rental"
        },
        {
         "field": "overtime"
        },
        {
         "field": "leadman"
        }
       ],
       "id": "att-tr",
       "total": true,
       "empty": "No attendance recorded"
      }
     ],
     "id": "attendance-tr",
     "title": "Attendance · Transformers",
     "span": 2
    },
    {
     "blocks": [
      {
       "kind": "table",
       "query": {
        "source": "departments",
        "where": [
         {
          "field": "line",
          "op": "eq",
          "value": "LV"
         }
        ]
       },
       "columns": [
        {
         "field": "dept",
         "label": "Department"
        },
        {
         "field": "target",
         "label": "Target / day"
        },
        {
         "field": "achieved",
         "label": "Achieved",
         "tone": "pct"
        }
       ],
       "id": "dept-lv",
       "pivot": {
        "rows": [
         "dept"
        ],
        "cols": "label",
        "value": "shown",
        "after": [
         "target",
         "achieved"
        ],
        "formatField": "shownFormat",
        "link": {
         "screen": "report",
         "page": "{behind}",
         "day": "{$day}",
         "shift": "{$shift}",
         "fig": "{figTitle}"
        }
       },
       "empty": "No department of this line worked on the day"
      }
     ],
     "id": "departments-lv",
     "title": "LV panels · departments",
     "note": "USS + PSS · USS Bending = its Cutting in this report",
     "span": 3
    },
    {
     "blocks": [
      {
       "kind": "table",
       "query": {
        "source": "deptAttendance",
        "where": [
         {
          "field": "area",
          "op": "eq",
          "value": "LV"
         }
        ]
       },
       "columns": [
        {
         "field": "dept",
         "label": "Department",
         "link": {
          "screen": "shifts",
          "day": "{$day}",
          "view": ""
         }
        },
        {
         "field": "total"
        },
        {
         "field": "present"
        },
        {
         "field": "absent",
         "tone": "bad"
        },
        {
         "field": "vacation"
        },
        {
         "field": "rental"
        },
        {
         "field": "overtime"
        },
        {
         "field": "leadman"
        }
       ],
       "id": "att-lv",
       "total": true,
       "empty": "No attendance recorded"
      }
     ],
     "id": "attendance-lv",
     "title": "Attendance · LV panels & meter boxes",
     "span": 2
    },
    {
     "blocks": [
      {
       "kind": "table",
       "query": {
        "source": "departments",
        "where": [
         {
          "field": "line",
          "op": "eq",
          "value": "MB"
         }
        ]
       },
       "columns": [
        {
         "field": "dept",
         "label": "Department"
        },
        {
         "field": "target",
         "label": "Target / day"
        },
        {
         "field": "achieved",
         "label": "Achieved",
         "tone": "pct"
        }
       ],
       "id": "dept-mb",
       "pivot": {
        "rows": [
         "dept"
        ],
        "cols": "label",
        "value": "shown",
        "after": [
         "target",
         "achieved"
        ],
        "formatField": "shownFormat",
        "link": {
         "screen": "report",
         "page": "{behind}",
         "day": "{$day}",
         "shift": "{$shift}",
         "fig": "{figTitle}"
        }
       },
       "empty": "No department of this line worked on the day"
      }
     ],
     "id": "departments-mb",
     "title": "Meter boxes · departments",
     "note": "hinge covers and glass holders in pieces as on the papers"
    }
   ]
  },
  {
   "id": "machines",
   "title": "Machine Logs",
   "sections": [
    {
     "blocks": [
      {
       "kind": "tiles",
       "items": [
        {
         "label": "Machines / stations",
         "query": {
          "source": "machineLog",
          "measures": [
           {
            "id": "machines",
            "agg": "distinct",
            "field": "machine"
           }
          ]
         },
         "value": "machines",
         "icon": "machines"
        },
        {
         "label": "Day shift",
         "query": {
          "source": "machineLog",
          "measures": [
           {
            "id": "day",
            "agg": "sum",
            "field": "day"
           }
          ]
         },
         "value": "day",
         "icon": "clock",
         "sub": "pieces"
        },
        {
         "label": "Night shift",
         "query": {
          "source": "machineLog",
          "measures": [
           {
            "id": "night",
            "agg": "sum",
            "field": "night"
           }
          ]
         },
         "value": "night",
         "icon": "clock",
         "sub": "pieces"
        },
        {
         "label": "Total",
         "query": {
          "source": "machineLog",
          "measures": [
           {
            "id": "total",
            "agg": "sum",
            "field": "total"
           }
          ]
         },
         "value": "total",
         "icon": "Cutting",
         "sub": "pieces"
        }
       ]
      },
      {
       "kind": "chart",
       "form": "bar",
       "query": {
        "source": "machineLog",
        "groupBy": [
         "machine"
        ],
        "measures": [
         {
          "id": "day",
          "agg": "sum",
          "field": "day",
          "label": "Day"
         },
         {
          "id": "night",
          "agg": "sum",
          "field": "night",
          "label": "Night"
         },
         {
          "id": "total",
          "agg": "sum",
          "field": "total"
         }
        ],
        "sort": [
         {
          "by": "total",
          "desc": true
         }
        ],
        "limit": 20
       },
       "x": "machine",
       "y": [
        "day",
        "night"
       ],
       "id": "machine-pieces",
       "title": "Pieces per machine",
       "stacked": true,
       "horizontal": true,
       "labels": false,
       "unit": "pieces",
       "height": 360
      }
     ],
     "title": "What each machine made"
    },
    {
     "blocks": [
      {
       "kind": "table",
       "query": {
        "source": "machineLog"
       },
       "columns": [
        {
         "field": "machine"
        },
        {
         "field": "lineName",
         "label": "Line",
         "sub": "{sub}"
        },
        {
         "field": "fgBom"
        },
        {
         "field": "mo",
         "label": "MO",
         "link": {
          "screen": "order",
          "mo": "{mo}",
          "line": "{line}"
         }
        },
        {
         "field": "component"
        },
        {
         "field": "parts"
        },
        {
         "field": "day"
        },
        {
         "field": "night"
        },
        {
         "field": "total",
         "link": {
          "screen": "report",
          "page": "records",
          "day": "{$day}",
          "shift": "{$shift}",
          "mc": "{figTitle}"
         }
        }
       ],
       "id": "machine-log",
       "total": [
        "day",
        "night",
        "total"
       ],
       "search": [
        "machine",
        "mo",
        "fgBom",
        "component"
       ],
       "filters": [
        {
         "field": "machine",
         "label": "Machine",
         "param": "machine"
        },
        {
         "field": "lineName",
         "label": "Line",
         "param": "ln"
        }
       ],
       "pageSize": 300,
       "splitBy": "stage",
       "empty": "No machine output recorded on this day"
      }
     ],
     "title": "Machine logs by stage",
     "note": "pieces = paper qty x the Parts # given · open a total for its paper rows"
    }
   ]
  },
  {
   "id": "delayed",
   "title": "Delayed MOs",
   "sections": [
    {
     "blocks": [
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
       "horizontal": true,
       "labels": true,
       "height": 260,
       "empty": "No delayed MO on this day"
      }
     ],
     "title": "Why orders are late",
     "span": 2
    },
    {
     "blocks": [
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
         "lineName"
        ],
        "measures": [
         {
          "id": "mos",
          "agg": "count",
          "label": "Delayed MOs"
         },
         {
          "id": "left",
          "agg": "sum",
          "field": "remaining",
          "label": "Units left"
         }
        ]
       },
       "x": "lineName",
       "y": [
        "mos",
        "left"
       ],
       "id": "late-by-line",
       "labels": true,
       "height": 260,
       "empty": "No delayed MO on this day"
      }
     ],
     "title": "Delayed MOs by line",
     "span": 3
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
          "by": "remaining",
          "desc": true
         }
        ]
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
         "sub": "{soi}",
         "empty": "No MO"
        },
        {
         "field": "lineName",
         "label": "Line"
        },
        {
         "field": "product",
         "sub": "{fg}"
        },
        {
         "field": "planned"
        },
        {
         "field": "done"
        },
        {
         "field": "remaining",
         "label": "Left"
        },
        {
         "field": "due"
        },
        {
         "field": "daysLate",
         "tone": "bad"
        },
        {
         "field": "achievement",
         "meter": true
        },
        {
         "field": "cause",
         "label": "Why late"
        },
        {
         "field": "expected",
         "sub": "[[{expectedHow}]]"
        },
        {
         "field": "action",
         "label": "Action to recover"
        }
       ],
       "id": "delayed",
       "total": [
        "planned",
        "done",
        "remaining"
       ],
       "search": [
        "mo",
        "soi",
        "product",
        "fg"
       ],
       "filters": [
        {
         "field": "lineName",
         "label": "Line",
         "param": "ln"
        },
        {
         "field": "cause",
         "label": "Why late",
         "param": "reason"
        }
       ],
       "rowAction": "delayNote",
       "pageSize": 200,
       "empty": "No delayed MO on this day"
      }
     ],
     "id": "delayed-mos",
     "title": "Delayed MOs",
     "note": "every MO past its due day, the latest first · type the delay reason and the recovery plan here"
    }
   ]
  },
  {
   "id": "mtr",
   "title": "MTR",
   "sections": [
    {
     "blocks": [
      {
       "kind": "tiles",
       "items": [
        {
         "label": "Pieces supplied",
         "query": {
          "source": "mtr",
          "measures": [
           {
            "id": "qty",
            "agg": "sum",
            "field": "qty"
           }
          ]
         },
         "value": "qty",
         "icon": "truck"
        },
        {
         "label": "MTRs",
         "query": {
          "source": "mtr",
          "measures": [
           {
            "id": "mtrs",
            "agg": "distinct",
            "field": "mtrNo"
           },
           {
            "id": "rows",
            "agg": "count"
           }
          ]
         },
         "value": "mtrs",
         "icon": "orders",
         "sub": "{rows} rows"
        },
        {
         "label": "Week gap",
         "query": {
          "source": "mtrWeek",
          "measures": [
           {
            "id": "gap",
            "agg": "sum",
            "field": "gap"
           },
           {
            "id": "week",
            "agg": "first",
            "field": "week"
           }
          ]
         },
         "value": "gap",
         "icon": "alert",
         "format": "sign",
         "tone": "sign",
         "sub": "[[W{week} plan vs supplied]]",
         "link": {
          "screen": "report",
          "page": "mtr",
          "day": "{$day}",
          "shift": "{$shift}",
          "hash": "mtr-week"
         }
        },
        {
         "label": "MOs behind",
         "query": {
          "source": "mtrWeek",
          "where": [
           {
            "field": "status",
            "op": "in",
            "value": [
             "Not supplied",
             "Short"
            ]
           }
          ],
          "measures": [
           {
            "id": "behind",
            "agg": "count"
           }
          ]
         },
         "value": "behind",
         "icon": "alert",
         "tone": "bad"
        }
       ]
      },
      {
       "kind": "chart",
       "form": "bar",
       "query": {
        "source": "mtr",
        "groupBy": [
         "product"
        ],
        "measures": [
         {
          "id": "qty",
          "agg": "sum",
          "field": "qty",
          "label": "Pieces"
         }
        ],
        "sort": [
         {
          "by": "qty",
          "desc": true
         }
        ]
       },
       "x": "product",
       "y": [
        "qty"
       ],
       "id": "supplied-by-product",
       "title": "Supplied by product",
       "horizontal": true,
       "labels": true,
       "height": 260,
       "empty": "Nothing supplied on this day"
      }
     ],
     "title": "Supplied to Industrial Area 2",
     "note": "the MTR of the day (whole day: the MTR has no shift) · Ready = left our area, Done = received"
    },
    {
     "blocks": [
      {
       "kind": "notes",
       "query": {
        "source": "mtrWeek",
        "groupBy": [
         "weekLabel"
        ],
        "measures": [
         {
          "id": "n",
          "agg": "count"
         }
        ]
       },
       "text": "{weekLabel}",
       "empty": "No weekly sheet for this day"
      },
      {
       "kind": "table",
       "query": {
        "source": "mtrWeek"
       },
       "columns": [
        {
         "field": "soi"
        },
        {
         "field": "mo",
         "label": "MO",
         "link": {
          "screen": "order",
          "mo": "{mo}",
          "line": "TR"
         }
        },
        {
         "field": "bom"
        },
        {
         "field": "core"
        },
        {
         "field": "topCover"
        },
        {
         "field": "tank"
        },
        {
         "field": "cableBox"
        },
        {
         "field": "due"
        },
        {
         "field": "supplied"
        },
        {
         "field": "gap",
         "tone": "sign"
        },
        {
         "field": "status",
         "badge": {
          "Not supplied": "danger",
          "Short": "danger",
          "On plan": "success",
          "More than planned": "info",
          "Early": "neutral"
         }
        },
        {
         "field": "dueIn"
        }
       ],
       "id": "mtr-week",
       "total": [
        "due",
        "supplied",
        "gap"
       ],
       "filters": [
        {
         "field": "status",
         "label": "Status",
         "param": "status"
        }
       ],
       "pageSize": 200,
       "empty": "No weekly sheet for this day"
      }
     ],
     "id": "week-plan",
     "title": "Week plan vs supplied",
     "note": "the TR weekly sheet in force from its first day to this day against the MTR, per MO: supplied / due per component · the MOs behind first"
    },
    {
     "blocks": [
      {
       "kind": "table",
       "query": {
        "source": "mtr",
        "sort": [
         {
          "by": "soi"
         },
         {
          "by": "mtrNo"
         }
        ]
       },
       "columns": [
        {
         "field": "soi"
        },
        {
         "field": "mtrNo"
        },
        {
         "field": "product"
        },
        {
         "field": "qty"
        },
        {
         "field": "status",
         "badge": {
          "Ready": "info",
          "Done": "success"
         }
        },
        {
         "field": "msn"
        },
        {
         "field": "mo",
         "label": "MO"
        },
        {
         "field": "code"
        }
       ],
       "id": "mtr-rows",
       "total": [
        "qty"
       ],
       "search": [
        "soi",
        "mtrNo",
        "product",
        "mo"
       ],
       "filters": [
        {
         "field": "product",
         "label": "Product",
         "param": "product"
        }
       ],
       "pageSize": 300,
       "empty": "Nothing supplied on this day"
      }
     ],
     "id": "mtr-day",
     "title": "MTR rows of the day"
    }
   ]
  },
  {
   "id": "extra",
   "title": "Extra work",
   "sections": [
    {
     "blocks": [
      {
       "kind": "tiles",
       "items": [
        {
         "label": "Rows",
         "query": {
          "source": "extraWork",
          "measures": [
           {
            "id": "rows",
            "agg": "count"
           }
          ]
         },
         "value": "rows",
         "icon": "orders"
        },
        {
         "label": "Pieces",
         "query": {
          "source": "extraWork",
          "measures": [
           {
            "id": "qty",
            "agg": "sum",
            "field": "qty"
           }
          ]
         },
         "value": "qty",
         "icon": "Cutting"
        }
       ]
      },
      {
       "kind": "table",
       "query": {
        "source": "extraWork",
        "sort": [
         {
          "by": "shift"
         },
         {
          "by": "lineName"
         },
         {
          "by": "stage"
         }
        ]
       },
       "columns": [
        {
         "field": "shift"
        },
        {
         "field": "lineName",
         "label": "Line"
        },
        {
         "field": "kind"
        },
        {
         "field": "stage"
        },
        {
         "field": "machine"
        },
        {
         "field": "fg"
        },
        {
         "field": "part"
        },
        {
         "field": "partsNo"
        },
        {
         "field": "qty"
        },
        {
         "field": "mo",
         "label": "For MO"
        },
        {
         "field": "note"
        }
       ],
       "id": "extra",
       "total": [
        "qty"
       ],
       "filters": [
        {
         "field": "kind",
         "label": "Kind",
         "param": "kind"
        }
       ],
       "pageSize": 300,
       "empty": "No extra work recorded on this day"
      }
     ],
     "title": "Extra work",
     "note": "work on no plan (Recut, Repair …): kept with its paper, never counted in production"
    }
   ]
  },
  {
   "id": "records",
   "title": "Sources",
   "sections": [
    {
     "blocks": [
      {
       "kind": "table",
       "query": {
        "source": "records",
        "where": [
         {
          "field": "kind",
          "op": "eq",
          "value": "dept"
         }
        ]
       },
       "columns": [
        {
         "field": "title",
         "label": "Figure"
        },
        {
         "field": "shift"
        },
        {
         "field": "machine"
        },
        {
         "field": "mo",
         "label": "MO",
         "link": {
          "screen": "order",
          "mo": "{mo}"
         }
        },
        {
         "field": "kva"
        },
        {
         "field": "fgBom"
        },
        {
         "field": "partsNo"
        },
        {
         "field": "parts"
        },
        {
         "field": "qty",
         "label": "Qty (paper)"
        },
        {
         "field": "pieces"
        },
        {
         "field": "counted"
        },
        {
         "field": "logRow",
         "label": "Log",
         "link": {
          "screen": "log",
          "day": "{$day}",
          "q": "{machine}"
         },
         "screenOnly": true
        }
       ],
       "id": "dept-records",
       "total": [
        "qty",
        "pieces"
       ],
       "search": [
        "title",
        "machine",
        "mo",
        "fgBom"
       ],
       "searchParam": "q",
       "filters": [
        {
         "field": "title",
         "label": "Figure",
         "param": "fig"
        }
       ],
       "pageSize": 300,
       "empty": "No paper row behind the department figures on this day"
      }
     ],
     "title": "Behind the Daily Report",
     "note": "the paper rows behind each department figure, figure by figure · pieces = qty x the Parts # given · Counted no = the engine could not place it"
    },
    {
     "blocks": [
      {
       "kind": "table",
       "query": {
        "source": "records",
        "where": [
         {
          "field": "kind",
          "op": "eq",
          "value": "machine"
         }
        ]
       },
       "columns": [
        {
         "field": "title",
         "label": "Figure"
        },
        {
         "field": "shift"
        },
        {
         "field": "machine"
        },
        {
         "field": "mo",
         "label": "MO",
         "link": {
          "screen": "order",
          "mo": "{mo}"
         }
        },
        {
         "field": "kva"
        },
        {
         "field": "fgBom"
        },
        {
         "field": "partsNo"
        },
        {
         "field": "parts"
        },
        {
         "field": "qty",
         "label": "Qty (paper)"
        },
        {
         "field": "pieces"
        },
        {
         "field": "counted"
        },
        {
         "field": "logRow",
         "label": "Log",
         "link": {
          "screen": "log",
          "day": "{$day}",
          "q": "{machine}"
         },
         "screenOnly": true
        }
       ],
       "id": "machine-records",
       "total": [
        "qty",
        "pieces"
       ],
       "search": [
        "title",
        "machine",
        "mo",
        "fgBom"
       ],
       "searchParam": "mq",
       "filters": [
        {
         "field": "title",
         "label": "Machine row",
         "param": "mc"
        }
       ],
       "pageSize": 300,
       "empty": "No machine output recorded on this day"
      }
     ],
     "title": "Behind the Machine Logs",
     "note": "the paper rows behind each machine''s row"
    }
   ]
  }
 ]
}'::jsonb, CURRENT_TIMESTAMP, 'migration')
ON CONFLICT ("slug") DO NOTHING;
