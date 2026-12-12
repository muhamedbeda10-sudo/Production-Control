"use client";

import { useMemo, useState, useTransition } from "react";
import { Cog, Factory, MapPin, Pencil, Plus, Users, X } from "lucide-react";
import { Modal, ModalSection } from "@/components/Modal";
import { useConfirm } from "@/components/dialogs";
import { PageHead } from "@/components/ui";
import { Button, EmptyState, Field, Input, Kpi, KpiStrip, Note, Select, Checkbox } from "@/components/primitives";
import { Badge, IconTag } from "@/components/Badge";
import { SHOP_LABEL, SHOP_LINES } from "@/lib/domain/lines";
import { formatFigure } from "@/lib/domain/format";
import {
  PLANT_CENTERS, PLANT_CENTER_LABEL, PLANT_DEPTS, PLANT_DEPT_LABEL, isPlantDept, parsePlantLines, placeLabel, plantLinesLabel, type PlantDept,
} from "@/lib/domain/plant";
import type { CrewCandidate, MachineDTO, PlantData, SiteDTO, WorkCenterDTO } from "@/lib/server/plant";
import {
  deleteSite, deleteWorkCenter, saveMachine, saveMachineCrew, saveSite, saveWorkCenter, setMachineActive, setSiteActive, setWorkCenterActive,
} from "./actions";

// Plant setup: each place with its work centres as columns, each centre's
// machines in it. A place, a centre or a machine opens in a popup to be
// edited or deactivated; a machine's popup also keeps its standing crew.

type Result = { ok: boolean; error?: string };

function useAction() {
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  function run(fn: (fd: FormData) => Promise<Result>, fd: FormData, okText: string, after?: () => void) {
    startTransition(async () => {
      const res = await fn(fd);
      setMsg(res.ok ? { ok: true, text: okText } : { ok: false, text: res.error ?? "Failed." });
      if (res.ok) after?.();
    });
  }
  return { pending, msg, run };
}

function LineChecks({ value, disabled }: { value: string; disabled?: boolean }) {
  const on = new Set(parsePlantLines(value));
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1.5">
      {SHOP_LINES.map((l) => (
        <Checkbox key={l} label={<span className="font-semibold">{SHOP_LABEL[l]}</span>} name="lines" value={l} defaultChecked={on.has(l)} disabled={disabled} />
      ))}
    </div>
  );
}

/** Deactivate / activate, and delete where offered — the row of buttons over a form. */
function StateButtons({ active, onToggle, onDelete, deleteTitle, deleteBody, pending }: { active: boolean; onToggle: () => void; onDelete?: () => void; deleteTitle?: string; deleteBody?: string; pending: boolean }) {
  const [confirm, confirmDialog] = useConfirm();
  const remove = async () => { if (onDelete && (await confirm({ title: deleteTitle ?? "Delete it?", body: deleteBody, confirmLabel: "Delete", danger: true }))) onDelete(); };
  return (
    <span className="ms-auto inline-flex items-center gap-2">
      <Button size="sm" disabled={pending} onClick={onToggle}>{active ? "Deactivate" : "Activate"}</Button>
      {onDelete && <Button variant="danger" size="sm" disabled={pending} onClick={remove}>Delete</Button>}
      {confirmDialog}
    </span>
  );
}

// ---- a place ----

function SiteForm({ site, onClose }: { site: SiteDTO | null; onClose: () => void }) {
  const save = useAction();
  const state = useAction();
  return (
    <div className="space-y-3">
      {site && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="code-chip">{site.code}</span>
          {!site.active && <IconTag kind="inactive" label="Deactivated" />}
          <StateButtons
            active={site.active} pending={state.pending}
            onToggle={() => { const fd = new FormData(); fd.set("id", String(site.id)); fd.set("active", String(!site.active)); state.run(setSiteActive, fd, site.active ? "Deactivated." : "Active again."); }}
            deleteTitle={`Delete the place ${site.name}?`} deleteBody="A place that still holds work centres is refused: deactivate it instead."
            onDelete={() => { const fd = new FormData(); fd.set("id", String(site.id)); state.run(deleteSite, fd, "Deleted.", onClose); }}
          />
        </div>
      )}
      <Note msg={state.msg} />
      <form
        className="space-y-3"
        onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); if (site) fd.set("id", String(site.id)); save.run(saveSite, fd, "Saved.", onClose); }}
      >
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_2fr_6rem] gap-3">
          <Field layout="block" label="Code"><Input name="code" required defaultValue={site?.code ?? ""} placeholder="HALL-2" className="ltr" /></Field>
          <Field layout="block" label="Name"><Input name="name" required defaultValue={site?.name ?? ""} placeholder="Hall 2" /></Field>
          <Field layout="block" label="Order"><Input name="sortOrder" inputMode="numeric" defaultValue={site?.sortOrder ?? 0} className="ltr tabnum" /></Field>
        </div>
        <div className="modal-actions">
          <Note msg={save.msg} />
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} disabled={save.pending}>Close</button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={save.pending}>{save.pending ? "Saving…" : site ? "Save" : "Add"}</button>
        </div>
      </form>
    </div>
  );
}

// ---- a work centre ----

function CenterForm({ center, sites, defaultSiteId, onClose }: { center: WorkCenterDTO | null; sites: SiteDTO[]; defaultSiteId: number | null; onClose: () => void }) {
  const save = useAction();
  const state = useAction();
  const [dept, setDept] = useState<PlantDept>(center && isPlantDept(center.dept) ? center.dept : "Cut");
  const kinds = PLANT_CENTERS[dept];
  return (
    <div className="space-y-3">
      {center && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="code-chip">{center.code}</span>
          {!center.active && <IconTag kind="inactive" label="Deactivated" />}
          <StateButtons
            active={center.active} pending={state.pending}
            onToggle={() => { const fd = new FormData(); fd.set("id", String(center.id)); fd.set("active", String(!center.active)); state.run(setWorkCenterActive, fd, center.active ? "Deactivated." : "Active again."); }}
            deleteTitle={`Delete the work centre ${center.name}?`} deleteBody="A work centre that still holds machines is refused: deactivate it instead."
            onDelete={() => { const fd = new FormData(); fd.set("id", String(center.id)); state.run(deleteWorkCenter, fd, "Deleted.", onClose); }}
          />
        </div>
      )}
      <Note msg={state.msg} />
      <form
        className="space-y-3"
        onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); if (center) fd.set("id", String(center.id)); save.run(saveWorkCenter, fd, "Saved.", onClose); }}
      >
        <ModalSection title="The work centre">
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_2fr_6rem] gap-3">
            <Field layout="block" label="Code"><Input name="code" required defaultValue={center?.code ?? ""} placeholder="CUT-LASER" className="ltr" /></Field>
            <Field layout="block" label="Name"><Input name="name" required defaultValue={center?.name ?? ""} placeholder="Laser cutting" /></Field>
            <Field layout="block" label="Order"><Input name="sortOrder" inputMode="numeric" defaultValue={center?.sortOrder ?? 0} className="ltr tabnum" /></Field>
          </div>
        </ModalSection>
        <ModalSection title="Where and what" hint="Its machines take the department and the kind of work — the Shifts machine stops and Capacity count them by it.">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field layout="block" label="Place">
              <Select name="siteId" required defaultValue={center?.siteId ?? defaultSiteId ?? ""}>
                <option value="" disabled>Pick…</option>
                {sites.map((s) => <option key={s.id} value={s.id} disabled={!s.active && s.id !== center?.siteId}>{s.name} ({s.code})</option>)}
              </Select>
            </Field>
            <Field layout="block" label="Department">
              <Select name="dept" value={dept} onChange={(e) => setDept(e.target.value as PlantDept)}>
                {PLANT_DEPTS.map((d) => <option key={d} value={d}>{PLANT_DEPT_LABEL[d]}</option>)}
              </Select>
            </Field>
            <Field layout="block" label="Kind of work">
              <Select key={dept} name="center" defaultValue={center && center.dept === dept ? center.center : kinds[0]}>
                {kinds.map((k) => <option key={k} value={k}>{PLANT_CENTER_LABEL[k] ?? k}</option>)}
              </Select>
            </Field>
          </div>
        </ModalSection>
        <ModalSection title="Lines it works for">
          <LineChecks value={center?.productLines ?? "TR,LV"} disabled={save.pending} />
        </ModalSection>
        <div className="modal-actions">
          <Note msg={save.msg} />
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} disabled={save.pending}>Close</button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={save.pending}>{save.pending ? "Saving…" : center ? "Save" : "Add"}</button>
        </div>
      </form>
    </div>
  );
}

// ---- a machine ----

function CrewEditor({ machine, workers }: { machine: MachineDTO; workers: CrewCandidate[] }) {
  const save = useAction();
  const [crew, setCrew] = useState(() => machine.crew.map((c) => ({ workerId: c.workerId, empId: c.empId, name: c.name, main: c.main, active: c.active })));
  const [q, setQ] = useState("");
  const taken = new Set(crew.map((c) => c.workerId));
  const needle = q.trim().toLowerCase();
  const offer = workers.filter((w) => !taken.has(w.id) && (!needle || `${w.empId} ${w.name} ${w.sections}`.toLowerCase().includes(needle))).slice(0, 200);
  const changed = JSON.stringify(crew.map((c) => [c.workerId, c.main]).sort()) !== JSON.stringify(machine.crew.map((c) => [c.workerId, c.main]).sort());
  return (
    <ModalSection title="Who works it" hint="The machine's crew as a rule. Main = it is the worker's own machine (one each; set here, it moves off his other one).">
      {crew.length === 0 ? (
        <p className="text-xs text-muted">Nobody yet.</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {crew.map((c) => (
            <li key={c.workerId} className="flex items-center gap-2 px-3 py-1.5">
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{c.name} <span className="text-xs font-normal text-muted ltr tabnum">{c.empId}</span>{!c.active && <Badge className="ms-1" title="Deactivated on Production Workers — take them off the machine">deactivated</Badge>}</span>
              <label className="inline-flex items-center gap-1 text-xs font-semibold text-muted cursor-pointer">
                <input type="checkbox" checked={c.main} disabled={save.pending} onChange={(e) => setCrew((list) => list.map((x) => (x.workerId === c.workerId ? { ...x, main: e.target.checked } : x)))} />
                Main
              </label>
              <button type="button" className="icon-btn icon-btn-sm" aria-label={`Take ${c.name} off the machine`} title="Take off the machine" disabled={save.pending} onClick={() => setCrew((list) => list.filter((x) => x.workerId !== c.workerId))}>
                <X size={14} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 grid grid-cols-1 sm:grid-cols-[1fr_2fr] gap-2">
        <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a name, ID or section" aria-label="Search the workers" />
        <Select
          value="" aria-label="Add a worker" disabled={save.pending || offer.length === 0}
          onChange={(e) => { const w = workers.find((x) => x.id === Number(e.target.value)); if (w) setCrew((list) => [...list, { workerId: w.id, empId: w.empId, name: w.name, main: false, active: true }]); }}
        >
          <option value="">{offer.length === 0 ? "No worker matches" : `Add a worker… (${offer.length})`}</option>
          {offer.map((w) => <option key={w.id} value={w.id}>{w.name} · {w.empId}{w.sections ? ` · ${w.sections}` : ""}</option>)}
        </Select>
      </div>
      <div className="modal-actions mt-2">
        <Note msg={save.msg} />
        <button
          type="button" className="btn btn-primary btn-sm" disabled={save.pending || !changed}
          onClick={() => { const fd = new FormData(); fd.set("machineId", String(machine.id)); fd.set("crew", JSON.stringify(crew.map((c) => ({ workerId: c.workerId, main: c.main })))); save.run(saveMachineCrew, fd, "Crew saved."); }}
        >
          {save.pending ? "Saving…" : "Save the crew"}
        </button>
      </div>
    </ModalSection>
  );
}

function MachineForm({ machine, centers, sites, workers, defaultCenterId, onClose }: {
  machine: MachineDTO | null; centers: WorkCenterDTO[]; sites: SiteDTO[]; workers: CrewCandidate[]; defaultCenterId: number | null; onClose: () => void;
}) {
  const save = useAction();
  const state = useAction();
  const siteName = new Map(sites.map((s) => [s.id, s.name]));
  return (
    <div className="space-y-3">
      {machine && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="code-chip">{machine.code}</span>
          {machine.planCode && <Badge tone="info" className="ltr" title="The cutting-plan library's code for it">plan {machine.planCode}</Badge>}
          {!machine.active && <IconTag kind="inactive" label="Deactivated" />}
          <StateButtons
            active={machine.active} pending={state.pending}
            onToggle={() => { const fd = new FormData(); fd.set("id", String(machine.id)); fd.set("active", String(!machine.active)); state.run(setMachineActive, fd, machine.active ? "Deactivated — it leaves the shift log's lists." : "Active again."); }}
          />
        </div>
      )}
      <Note msg={state.msg} />
      <form
        className="space-y-3"
        onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); if (machine) fd.set("id", String(machine.id)); save.run(saveMachine, fd, "Saved.", machine ? undefined : onClose); }}
      >
        <ModalSection title="The machine">
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_2fr_6rem] gap-3">
            <Field layout="block" label="Code" hint="The plant's asset code"><Input name="code" required defaultValue={machine?.code ?? ""} placeholder="B4-10" className="ltr" /></Field>
            <Field layout="block" label="Name"><Input name="name" required defaultValue={machine?.name ?? ""} placeholder="Bodor 3K watt" /></Field>
            <Field layout="block" label="Order"><Input name="sortOrder" inputMode="numeric" defaultValue={machine?.sortOrder ?? 0} className="ltr tabnum" /></Field>
          </div>
          <div className="mt-3">
            <Field layout="block" label="Work centre">
              <Select name="workCenterId" required defaultValue={machine?.workCenterId ?? defaultCenterId ?? ""}>
                <option value="" disabled>Pick…</option>
                {centers.map((c) => (
                  <option key={c.id} value={c.id} disabled={!c.active && c.id !== machine?.workCenterId}>
                    {placeLabel(siteName.get(c.siteId), c.name)} — {PLANT_DEPT_LABEL[c.dept as PlantDept] ?? c.dept}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </ModalSection>
        <ModalSection title="What a plan puts on it" hint="The plan code is the cutting-plan library's id for the machine (BOD1, PUN4, HEG). Thickness blank = not limited. Cutting speed = the share of its parameter speed a laser really cuts at (35); blank = 100. Handling = a laser's minutes to load, unload and handle one 1220 × 2440 sheet; blank = none.">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field layout="block" label="Plan code"><Input name="planCode" defaultValue={machine?.planCode ?? ""} placeholder="BOD1" className="ltr" /></Field>
            <Field layout="block" label="Thinnest (mm)"><Input name="thkMinMm" inputMode="decimal" defaultValue={machine?.thkMinMm ?? ""} placeholder="1" className="ltr tabnum" /></Field>
            <Field layout="block" label="Thickest (mm)"><Input name="thkMaxMm" inputMode="decimal" defaultValue={machine?.thkMaxMm ?? ""} placeholder="16" className="ltr tabnum" /></Field>
            <Field layout="block" label="Cutting speed (%)"><Input name="cutSpeedPct" inputMode="decimal" defaultValue={machine?.cutSpeedPct ?? ""} placeholder="100" className="ltr tabnum" /></Field>
            <Field layout="block" label="Handling (min / sheet)"><Input name="handlingMinPerSheet" inputMode="decimal" defaultValue={machine?.handlingMinPerSheet ?? ""} placeholder="none" className="ltr tabnum" /></Field>
          </div>
          <div className="mt-3"><LineChecks value={machine?.productLines ?? "TR,LV"} disabled={save.pending} /></div>
          <div className="mt-3"><Field layout="block" label="Note (optional)"><Input name="note" defaultValue={machine?.note ?? ""} /></Field></div>
        </ModalSection>
        <ModalSection title="Its rate" hint="What it makes a day, as the plant states it (45-50). The planner reads it; its hours a day come from the shifts on Capacity.">
          <div className="grid grid-cols-1 sm:grid-cols-[6rem_1fr] gap-3">
            <Field layout="block" label="Rate"><Input name="rate" defaultValue={machine?.rate ?? ""} placeholder="45-50" className="ltr tabnum" /></Field>
            <Field layout="block" label="In"><Input name="rateUnit" defaultValue={machine?.rateUnit ?? ""} placeholder="frame sets/day" /></Field>
          </div>
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-[1fr_10rem] gap-3">
            <Field layout="block" label="Where it comes from"><Input name="rateSource" defaultValue={machine?.rateSource ?? ""} placeholder="Daily reports 23-29 Nov" /></Field>
            <Field layout="block" label="How sure"><Input name="rateConfidence" defaultValue={machine?.rateConfidence ?? ""} placeholder="Medium" /></Field>
          </div>
        </ModalSection>
        <div className="modal-actions">
          <Note msg={save.msg} />
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} disabled={save.pending}>Close</button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={save.pending}>{save.pending ? "Saving…" : machine ? "Save" : "Add"}</button>
        </div>
      </form>
      {machine && <CrewEditor key={machine.id} machine={machine} workers={workers} />}
    </div>
  );
}

// ---- the page ----

const thkText = (m: MachineDTO) => (m.thkMinMm === null && m.thkMaxMm === null ? "" : `${m.thkMinMm ?? "…"}–${m.thkMaxMm ?? "…"} mm`);
const planFiguresText = (m: MachineDTO) => [
  m.cutSpeedPct === null ? "" : `speed ${formatFigure(m.cutSpeedPct, 1)}%`,
  m.handlingMinPerSheet === null ? "" : `handling ${formatFigure(m.handlingMinPerSheet, 1)} min/sheet`,
].filter(Boolean).join(" · ");

function MachineRow({ m, onOpen }: { m: MachineDTO; onOpen: () => void }) {
  const main = m.crew.filter((c) => c.main).length;
  return (
    <li>
      <button type="button" onClick={onOpen} className={`col-row ${m.active ? "" : "opacity-50"}`} title={m.active ? "Open" : "Deactivated — open to edit or reactivate"}>
        <span className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate font-semibold text-sm leading-tight">{m.name}</span>
          {m.planCode && <Badge tone="info" className="ltr">{m.planCode}</Badge>}
        </span>
        <span className="block text-xs text-muted ltr tabnum">
          {[m.code, thkText(m), planFiguresText(m), parsePlantLines(m.productLines).length === 1 ? SHOP_LABEL[parsePlantLines(m.productLines)[0]] : ""].filter(Boolean).join(" · ")}
        </span>
        <span className="mt-0.5 inline-flex items-center gap-1 text-xs text-muted">
          <Users size={12} aria-hidden /> {m.crew.length === 0 ? "No crew" : `${m.crew.length} worker${m.crew.length === 1 ? "" : "s"}${main ? ` · ${main} main` : ""}`}
        </span>
      </button>
    </li>
  );
}

type Open =
  | { kind: "site"; site: SiteDTO | null }
  | { kind: "center"; center: WorkCenterDTO | null; siteId: number | null }
  | { kind: "machine"; machineId: number | null; centerId: number | null };

export function PlantManager({ data }: { data: PlantData }) {
  const { sites, centers, machines, workers } = data;
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);

  const byCenter = useMemo(() => {
    const map = new Map<number | null, MachineDTO[]>();
    for (const m of machines) map.set(m.workCenterId, [...(map.get(m.workCenterId) ?? []), m]);
    // the active first, then the screen's order
    for (const list of map.values()) list.sort((a, b) => Number(b.active) - Number(a.active) || a.sortOrder - b.sortOrder || a.code.localeCompare(b.code));
    return map;
  }, [machines]);
  const unplaced = byCenter.get(null) ?? [];
  const activeMachines = machines.filter((m) => m.active);
  const onMachines = new Set(activeMachines.flatMap((m) => m.crew.filter((c) => c.active).map((c) => c.workerId)));
  const noPlanCode = activeMachines.filter((m) => m.dept === "Cut" && !m.planCode).length;
  const machine = open?.kind === "machine" && open.machineId !== null ? machines.find((m) => m.id === open.machineId) ?? null : null;
  const siteOrder = [...sites].sort((a, b) => Number(b.active) - Number(a.active) || a.sortOrder - b.sortOrder);

  return (
    <div className="space-y-4">
      <PageHead
        title="Plant Setup"
        sub="Places, work centres and machines — and who works each machine"
        actions={
          <>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen({ kind: "site", site: null })}><MapPin size={14} aria-hidden /> Add a place</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen({ kind: "center", center: null, siteId: sites.find((s) => s.active)?.id ?? null })} disabled={sites.length === 0}>
              <Factory size={14} aria-hidden /> Add a work centre
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setOpen({ kind: "machine", machineId: null, centerId: null })} disabled={centers.length === 0}>
              <Plus size={14} aria-hidden /> Add a machine
            </button>
          </>
        }
      />

      <KpiStrip>
        <Kpi label="Places" value={sites.filter((s) => s.active).length} sub={`${sites.length - sites.filter((s) => s.active).length} deactivated`} />
        <Kpi label="Work centres" value={centers.filter((c) => c.active).length} sub={`${PLANT_DEPTS.filter((d) => centers.some((c) => c.active && c.dept === d)).length} departments`} />
        <Kpi label="Machines" value={activeMachines.length} sub={`${machines.length - activeMachines.length} deactivated`} />
        <Kpi label="No plan code" value={noPlanCode} tone={noPlanCode ? "text-warn-fg" : ""} sub="fabrication machines a plan cannot reach by code yet" />
        <Kpi label="Workers on machines" value={onMachines.size} sub={`of ${workers.length} active workers`} />
      </KpiStrip>

      {open?.kind === "site" && (
        <Modal icon={MapPin} tone="settings" title={open.site ? open.site.name : "Add a place"} sub="A place of the plant — the factory, a hall" onClose={close}>
          <SiteForm key={open.site?.id ?? "new"} site={open.site} onClose={close} />
        </Modal>
      )}
      {open?.kind === "center" && (
        <Modal icon={Factory} tone="settings" title={open.center ? open.center.name : "Add a work centre"} sub="Machines of one department that do the same work, in one place" onClose={close} width="max-w-3xl">
          <CenterForm key={open.center?.id ?? "new"} center={open.center} sites={sites} defaultSiteId={open.siteId} onClose={close} />
        </Modal>
      )}
      {open?.kind === "machine" && (
        <Modal icon={Cog} tone="settings" title={machine ? machine.name : "Add a machine"} sub={machine ? `${machine.code}` : "A machine or line, in its work centre"} onClose={close} width="max-w-3xl">
          <MachineForm key={machine?.id ?? "new"} machine={machine} centers={centers} sites={sites} workers={workers} defaultCenterId={open.centerId} onClose={close} />
        </Modal>
      )}

      {sites.length === 0 ? (
        <div className="rounded-xl border border-dashed">
          <EmptyState icon={MapPin} title="No place yet" hint="Add the plant first, then its work centres and their machines." action={<button type="button" className="btn btn-primary btn-sm" onClick={() => setOpen({ kind: "site", site: null })}>Add the first place</button>} />
        </div>
      ) : (
        siteOrder.map((s) => {
          const own = centers.filter((c) => c.siteId === s.id).sort((a, b) => Number(b.active) - Number(a.active) || a.sortOrder - b.sortOrder);
          return (
            <section key={s.id} className={s.active ? "" : "opacity-60"}>
              <h2 className="flex items-center gap-2">
                <MapPin size={14} aria-hidden /> {s.name}
                <span className="code-chip">{s.code}</span>
                {!s.active && <IconTag kind="inactive" label="Deactivated" />}
                <button type="button" className="icon-btn icon-btn-sm" aria-label={`Edit the place ${s.name}`} title="Edit the place" onClick={() => setOpen({ kind: "site", site: s })}><Pencil size={13} aria-hidden /></button>
                <span className="ms-auto text-xs font-normal normal-case tracking-normal text-muted tabnum">{own.length} work centre{own.length === 1 ? "" : "s"}</span>
              </h2>
              {own.length === 0 ? (
                <p className="text-sm text-muted">No work centre here yet.</p>
              ) : (
                <div className="grid gap-3 items-start grid-cols-[repeat(auto-fill,minmax(min(17rem,100%),1fr))]">
                  {own.map((c) => {
                    const list = byCenter.get(c.id) ?? [];
                    return (
                      <div key={c.id} className={`col-card min-w-0 ${c.active ? "" : "opacity-60"}`}>
                        <div className="col-head">
                          <span className="min-w-0 flex-1">
                            <span className="block truncate">{c.name}</span>
                            <span className="block text-xs font-normal text-muted truncate">
                              {PLANT_DEPT_LABEL[c.dept as PlantDept] ?? c.dept} · {PLANT_CENTER_LABEL[c.center] ?? c.center} · {plantLinesLabel(c.productLines)}
                            </span>
                          </span>
                          <Badge className="tabnum" title="Active machines">{list.filter((m) => m.active).length}</Badge>
                          <button type="button" className="icon-btn icon-btn-sm" aria-label={`Edit the work centre ${c.name}`} title="Edit the work centre" onClick={() => setOpen({ kind: "center", center: c, siteId: c.siteId })}><Pencil size={13} aria-hidden /></button>
                        </div>
                        {list.length === 0 ? <p className="text-xs text-muted p-3">No machine yet</p> : (
                          <ul className="divide-y">{list.map((m) => <MachineRow key={m.id} m={m} onOpen={() => setOpen({ kind: "machine", machineId: m.id, centerId: m.workCenterId })} />)}</ul>
                        )}
                        {c.active && (
                          <button type="button" className="col-row text-xs font-semibold text-muted border-t" onClick={() => setOpen({ kind: "machine", machineId: null, centerId: c.id })}>
                            <Plus size={12} aria-hidden className="inline me-1" />Add a machine here
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })
      )}

      {unplaced.length > 0 && (
        <section>
          <h2 className="flex items-center gap-2"><Cog size={14} aria-hidden /> Not placed <span className="text-xs font-normal normal-case tracking-normal text-muted">open one to put it in a work centre</span></h2>
          <div className="grid gap-3 items-start grid-cols-[repeat(auto-fill,minmax(min(17rem,100%),1fr))]">
            <div className="col-card min-w-0">
              <div className="col-head col-head-warn"><span className="truncate">No work centre</span><Badge className="ms-auto tabnum">{unplaced.length}</Badge></div>
              <ul className="divide-y">{unplaced.map((m) => <MachineRow key={m.id} m={m} onOpen={() => setOpen({ kind: "machine", machineId: m.id, centerId: null })} />)}</ul>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
