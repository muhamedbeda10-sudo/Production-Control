"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type RefObject } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Box, Expand, ListChecks, Maximize, Minimize, RotateCcw, Shrink } from "lucide-react";
import { Badge } from "@/components/Badge";
import { PARTS_STATE_LOOK } from "@/components/PartsStateBadge";
import { Button, Switch } from "@/components/primitives";
import { TableFrame } from "@/components/DataTable";
import { FilterSelect } from "@/components/FilterControls";
import { formatQty } from "@/lib/domain/format";
import { PLATE_AXES, type BoxModel, type BoxShape } from "@/lib/domain/boxModel";
import { box3dCounts, box3dOf, partKey, stagesOf, trModelOfMap, type Part3d, type Part3dState } from "@/lib/tracking/box3d";
import type { BomMap } from "@/lib/tracking/bomMap";

// The BoM map's 3D view (#734): the meter box drawn from its design drawings (lib/domain/boxModel.ts) or a transformer
// drawn from its BoM's cut parts (lib/domain/trModel.ts, #742), each part coloured by the map's state of the line that
// counts it (lib/tracking/box3d.ts), its part list beside it. An exploded
// slider pulls the parts apart; a part picked in the list or the box lights up in both and opens its details (the map's
// own drawer). Every state is the map's; this only draws it.

type Show = "all" | "left" | "missing";
/** What the screen calls each look, and its badge tone (the map's four states, then the box's own three). */
const LOOK: Record<Part3dState, { word: string; tone: "success" | "danger" | "warning" | "neutral" | "info" }> = {
  ...PARTS_STATE_LOOK,
  unmapped: { word: "Not on the map", tone: "info" },
  bought: { word: "Bought", tone: "neutral" },
  none: { word: "No such stage", tone: "neutral" },
};
const ORDER: readonly Part3dState[] = ["missing", "started", "idle", "done", "unmapped", "none", "bought"];
/** The colour token of each look (app/globals.css `--part-*`). */
const TOKEN: Record<Part3dState, string> = {
  done: "--part-done", started: "--part-started", missing: "--part-missing", idle: "--part-idle", unmapped: "--part-unmapped", none: "--part-metal", bought: "--part-metal",
};
const SCALE = 0.01; // mm -> scene units

const kept = (p: Part3d, show: Show) => show === "all" || (show === "missing" ? p.state === "missing" : p.state === "missing" || p.state === "started" || p.state === "idle");

/** The list's and the box's key of a part. */
const keyOf = (p: Part3d) => partKey(p.part);

/** The 3D view of a BoM map: the meter box's model given, else the transformer built from the map (#742). */
export function Box3dPanel({ map, model: given, onOpen }: { map: BomMap; model: BoxModel | null; onOpen: (p: Part3d) => void }) {
  const model = useMemo(() => given ?? trModelOfMap(map), [given, map]);
  if (!model) return null;
  return <ModelPanel map={map} model={model} onOpen={onOpen} />;
}

function ModelPanel({ map, model, onOpen }: { map: BomMap; model: BoxModel; onOpen: (p: Part3d) => void }) {
  const stages = useMemo(() => stagesOf(map), [map]);
  const [stage, setStage] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [bought, setBought] = useState(true);
  const [explode, setExplode] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  // one assembly (a group of the model) shown alone (#748): "" = all of them
  const [only, setOnly] = useState("");
  const all = useMemo(() => box3dOf(model, map, stage || null), [model, map, stage]);
  const parts = useMemo(() => (only ? all.filter((p) => p.part.group === only) : all), [all, only]);
  const assemblies = useMemo(() => model.groups.filter((g) => all.some((p) => p.part.group === g.key)), [model, all]);
  const counts = useMemo(() => box3dCounts(parts, bought), [parts, bought]);
  const sel = parts.find((p) => keyOf(p) === picked) ?? null;
  const resetRef = useRef<(() => void) | null>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const full = useSyncExternalStore(onFullscreen, () => !!sectionRef.current && document.fullscreenElement === sectionRef.current, () => false);
  const canFull = useSyncExternalStore(onFullscreen, () => document.fullscreenEnabled, () => false);
  const toggleFull = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void sectionRef.current?.requestFullscreen(); };

  const groups = useMemo(() => model.groups.map((g) => ({ g, rows: parts.filter((p) => p.part.group === g.key && (bought || p.state !== "bought")) })).filter((x) => x.rows.length), [model, parts, bought]);
  const word = (s: Part3dState) => (s === "bought" ? model.boughtWord : LOOK[s].word);

  return (
    <section ref={sectionRef} className={`flex flex-col gap-3 ${full ? "overflow-auto bg-background p-3" : ""}`} aria-label={`${model.title} in 3D`}>
      <div className="flex flex-wrap items-center gap-2">
        <FilterSelect label="Stage" value={stage} onChange={setStage} options={[{ value: "", label: "All stages" }, ...stages.map((s) => ({ value: s, label: s }))]} />
        <FilterSelect label="Assembly" value={only} onChange={(v) => { setOnly(v); setPicked((k) => (k && v && !all.some((p) => keyOf(p) === k && p.part.group === v) ? null : k)); }} allLabel="All assemblies" options={assemblies.map((g) => ({ value: g.key, label: g.label }))} />
        <FilterSelect label="Show" value={show} onChange={(v) => setShow(v as Show)} required options={[{ value: "all", label: "Every part" }, { value: "left", label: "What is left" }, { value: "missing", label: "Missing" }]} />
        <label className="flex items-center gap-2 text-fine text-muted">
          <span className="font-semibold">Explode</span>
          <input type="range" min={0} max={100} value={Math.round(explode * 100)} onChange={(e) => setExplode(Number(e.target.value) / 100)} aria-label="Explode the box" aria-valuetext={`${Math.round(explode * 100)} %`} className="w-32 accent-[var(--brand)]" />
        </label>
        <Button size="sm" variant="ghost" icon={explode > 0.5 ? Shrink : Expand} onClick={() => setExplode((e) => (e > 0.5 ? 0 : 1))}>{explode > 0.5 ? "Assemble" : "Explode"}</Button>
        <Button size="sm" variant="ghost" icon={RotateCcw} onClick={() => resetRef.current?.()}>Reset view</Button>
        {canFull && <Button size="sm" variant="ghost" icon={full ? Minimize : Maximize} onClick={toggleFull}>{full ? "Exit full screen" : "Full screen"}</Button>}
        <span className="flex items-center gap-2 text-fine text-muted"><Switch size="sm" on={bought} onChange={setBought} label={`Show ${model.boughtWord.toLowerCase()}`} />{model.boughtWord}</span>
      </div>
      <div className="flex flex-wrap items-center gap-1 text-fine" aria-label="Colours">
        {ORDER.filter((s) => counts[s] > 0).map((s) => (
          <span key={s} className="inline-flex items-center gap-1 rounded-ctl border border-border/60 px-1.5 py-0.5">
            <span className="inline-block h-3 w-3 rounded-sm border border-border" style={{ background: `var(${TOKEN[s]})`, opacity: s === "bought" || s === "none" ? 0.45 : 1 }} aria-hidden />
            {word(s)} <b className="tabnum">{counts[s]}</b>
          </span>
        ))}
        <span className="ms-auto min-w-0 break-words text-muted">{model.code} · {model.title}{only ? ` · ${assemblies.find((g) => g.key === only)?.label ?? ""} alone` : ""}{stage ? ` · at ${stage}` : ""}</span>
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_30rem]">
        <div className="flex flex-col gap-2">
          <BoxScene full={full} model={model} parts={parts} only={only || null} show={show} bought={bought} explode={explode} picked={picked} onPick={setPicked} resetRef={resetRef} />
          {sel ? (
            <div className="flex flex-wrap items-center gap-2 rounded-card border border-border/60 bg-surface-2 px-3 py-2 text-sm" role="status">
              <Badge tone={LOOK[sel.state].tone}>{word(sel.state)}</Badge>
              <b className="ltr">{sel.part.code}</b><span>{sel.part.name}{sel.part.approx ? " ≈" : ""}</span>
              <span className="text-muted">×{formatQty(sel.part.perBox)} a {model.unit} · {sel.via}</span>
              {sel.figure && <span className="tabnum">{sel.figure.stage} <b>{formatQty(sel.figure.done)}</b>/{formatQty(sel.figure.of)}</span>}
              <span className="ms-auto flex gap-1">
                {sel.component && <Button size="sm" icon={ListChecks} onClick={() => onOpen(sel)}>Details</Button>}
                <Button size="sm" variant="ghost" onClick={() => setPicked(null)}>Clear</Button>
              </span>
            </div>
          ) : <p className="text-fine text-muted">Drag to turn, scroll or pinch to zoom, right-drag to move. Pick a part in the {model.kind === "TR" ? "transformer" : "box"} or the list.</p>}
          {model.note && <p className="text-fine text-muted">{model.note}</p>}
        </div>

        <TableFrame density="own" enlarge={false} className="overflow-auto" style={{ "--fill-h": full ? "calc(100dvh - 8rem)" : "calc(100dvh - 6rem)" } as CSSProperties}>
          <table className="erp-table grid-lines log-table w-full border-collapse" aria-label={`${model.title}: its parts`}>
            <thead><tr><th>State</th><th>Part</th><th>{stage || "Now at"}</th></tr></thead>
            <tbody>
              {groups.map(({ g, rows }) => [
                <tr key={`g|${g.key}`} className="bg-surface-3"><td colSpan={3} className="text-fine font-semibold">{g.label} <span className="text-muted font-normal">· {rows.length}</span></td></tr>,
                ...rows.map((p) => (
                  <tr key={keyOf(p)} aria-selected={picked === keyOf(p)} className={`cursor-pointer ${picked === keyOf(p) ? "bg-info-bg" : ""} ${kept(p, show) ? "" : "opacity-50"}`} onClick={() => setPicked(picked === keyOf(p) ? null : keyOf(p))}>
                    <td><Badge tone={LOOK[p.state].tone} title={p.via}>{word(p.state)}</Badge></td>
                    <td className="log-wrap" title={p.via}>
                      <span className="block">{p.part.name}{p.part.approx ? <span className="text-muted" title="Drawn where it sits roughly"> ≈</span> : null}</span>
                      <span className="block text-fine text-muted"><span className="ltr">{p.part.code}</span> · ×{formatQty(p.part.perBox)}</span>
                    </td>
                    <td className="tabnum whitespace-nowrap text-fine">{p.figure ? <>{stage ? "" : <span className="block text-muted">{p.figure.stage}</span>}<b>{formatQty(p.figure.done)}</b>/{formatQty(p.figure.of)}</> : "—"}</td>
                  </tr>
                )),
              ])}
            </tbody>
          </table>
        </TableFrame>
      </div>
    </section>
  );
}

/** A shape as a geometry in scene units (a cylinder turned onto its axis, a plate pushed out on its plane), without an
 *  index so that every kind merges with the others. */
function geometryOf(s: BoxShape): THREE.BufferGeometry {
  const g = shapeGeometry(s);
  return g.index ? g.toNonIndexed() : g;
}

/** A drawn plate (#758): its outline and holes pushed out by its thickness, turned onto its plane. A plane that mirrors
 *  the outline (xz) turns each triangle back so its faces still look out. */
function plateGeometry(s: Extract<BoxShape, { kind: "plate" }>): THREE.BufferGeometry {
  const shape = new THREE.Shape(s.outline.map(([a, b]) => new THREE.Vector2(a, b)));
  for (const h of s.holes) shape.holes.push(new THREE.Path().absarc(h.at[0], h.at[1], h.r, 0, 2 * Math.PI, true));
  const g = new THREE.ExtrudeGeometry(shape, { depth: s.thk, bevelEnabled: false, curveSegments: 16 });
  const [a, b, t] = PLATE_AXES[s.plane], axis = (i: number) => new THREE.Vector3(i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0);
  const m = new THREE.Matrix4().makeBasis(axis(a), axis(b), axis(t));
  g.applyMatrix4(m.setPosition(s.at[0], s.at[1], s.at[2]).premultiply(new THREE.Matrix4().makeScale(SCALE, SCALE, SCALE)));
  if (m.determinant() < 0) for (const name of ["position", "normal", "uv"]) {
    const at = g.getAttribute(name) as THREE.BufferAttribute, n = at.itemSize, v = at.array;
    for (let i = 0; i < at.count; i += 3) for (let k = 0; k < n; k++) { const j = (i + 1) * n + k, l = (i + 2) * n + k, x = v[j]; v[j] = v[l]; v[l] = x; }
  }
  return g;
}

function shapeGeometry(s: BoxShape): THREE.BufferGeometry {
  if (s.kind === "plate") return plateGeometry(s);
  if (s.kind === "block") {
    const [w, h, d] = s.size;
    return new THREE.BoxGeometry(w * SCALE, h * SCALE, d * SCALE).translate((s.at[0] + w / 2) * SCALE, (s.at[1] + h / 2) * SCALE, (s.at[2] + d / 2) * SCALE);
  }
  const g = new THREE.CylinderGeometry(s.r * SCALE, s.r * SCALE, s.h * SCALE, 28);
  if (s.axis === "x") g.rotateZ(-Math.PI / 2);
  if (s.axis === "z") g.rotateX(Math.PI / 2);
  const [x, y, z] = s.at, half = s.h / 2;
  return g.translate((x + (s.axis === "x" ? half : 0)) * SCALE, (y + (s.axis === "y" ? half : 0)) * SCALE, (z + (s.axis === "z" ? half : 0)) * SCALE);
}

/** Whether the browser draws WebGL (a locked-down one may not). */
function webglWorks(): boolean {
  try {
    const gl = document.createElement("canvas").getContext("webgl2") ?? document.createElement("canvas").getContext("webgl");
    gl?.getExtension("WEBGL_lose_context")?.loseContext(); // the test's context is let go at once (browsers keep ~16)
    return !!gl;
  } catch { return false; }
}

/** Calls back when the page goes in or out of full screen. */
function onFullscreen(cb: () => void) {
  document.addEventListener("fullscreenchange", cb);
  return () => document.removeEventListener("fullscreenchange", cb);
}

/** A colour token's value now (it follows the light / dark theme). */
const tokenColour = (name: string) => new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "gray");

interface Node { key: string; of: string; group: THREE.Group; mat: THREE.MeshStandardMaterial; edges: THREE.LineBasicMaterial; explode: THREE.Vector3 }

/** The box itself: one mesh per part (its shapes merged) with crisp edges, lit, turned with the mouse or a finger. */
function BoxScene({ full, model, parts, only, show, bought, explode, picked, onPick, resetRef }: {
  full: boolean;
  model: BoxModel; parts: readonly Part3d[]; only: string | null; show: Show; bought: boolean; explode: number; picked: string | null;
  onPick: (key: string | null) => void; resetRef: RefObject<(() => void) | null>;
}) {
  const host = useRef<HTMLDivElement>(null);
  // what the drawing loop reads each frame: the props as they are now
  const look = useRef({ parts, only, show, bought, explode, picked, onPick });
  useEffect(() => { look.current = { parts, only, show, bought, explode, picked, onPick }; });
  const [hover, setHover] = useState<{ x: number; y: number; p: Part3d } | null>(null);
  const [failed, setFailed] = useState(() => !webglWorks());

  // the scene: built once per model
  useEffect(() => {
    const el = host.current;
    if (!el || failed) return;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { queueMicrotask(() => setFailed(true)); return; }
    const nodes = new Map<string, Node>();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    el.appendChild(renderer.domElement);
    renderer.domElement.style.touchAction = "none";
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 200);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    const [W, H, D] = model.size.map((v) => v * SCALE);
    const centre = new THREE.Vector3(W / 2, H / 2, D / 2);
    /** The camera from the front-right, framing a box of the scene (the whole model, or the assembly shown alone). */
    const look3 = (at: THREE.Vector3, w: number, h: number, d: number, far = 1.8) => {
      const r = Math.max(w, h, d) * far;
      camera.position.set(at.x + r * 0.62, at.y + r * 0.28, at.z + r * 0.95);
      controls.target.copy(at);
      controls.update();
    };
    const home = () => {
      const only = look.current.only;
      if (only) {
        // the parts of the assembly shown, where they are now (exploded or not)
        const box = new THREE.Box3();
        for (const n of nodes.values()) if (n.of === only && n.group.visible) box.expandByObject(n.group);
        if (!box.isEmpty()) {
          const size = box.getSize(new THREE.Vector3());
          look3(box.getCenter(new THREE.Vector3()), size.x, size.y, size.z, 2.2);
          return;
        }
      }
      look3(centre, W, H, D);
    };
    look3(centre, W, H, D);
    resetRef.current = home;

    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f98, 1.25));
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(W * 2, H * 2.2, D * 6);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xffffff, 0.55);
    fill.position.set(-W * 3, H, -D * 2);
    scene.add(fill);
    const floor = new THREE.GridHelper(Math.max(W, H) * 3, 24);
    (floor.material as THREE.Material).transparent = true;
    (floor.material as THREE.Material).opacity = 0.25;
    floor.position.set(centre.x, -0.4, centre.z + 1);
    scene.add(floor);

    for (const p of model.parts) {
      const geo = mergeGeometries(p.shapes.map(geometryOf), false);
      if (!geo) continue;
      const mat = new THREE.MeshStandardMaterial({ metalness: 0.25, roughness: 0.55, transparent: true });
      const mesh = new THREE.Mesh(geo, mat);
      const k = partKey(p);
      mesh.userData.key = k;
      const edges = new THREE.LineBasicMaterial({ transparent: true });
      const lines = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), edges);
      const group = new THREE.Group();
      group.add(mesh, lines);
      scene.add(group);
      nodes.set(k, { key: k, of: p.group, group, mat, edges, explode: new THREE.Vector3(...p.explode.map((v) => v * SCALE)) });
    }

    const size = () => {
      const w = el.clientWidth, h = el.clientHeight;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";
      camera.aspect = w / Math.max(h, 1);
      camera.updateProjectionMatrix();
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(el);

    // the theme's colours, read again when it changes
    const colours = { edge: new THREE.Color(), pick: new THREE.Color(), by: {} as Record<string, THREE.Color> };
    const readColours = () => {
      for (const t of new Set(Object.values(TOKEN))) colours.by[t] = tokenColour(t);
      colours.edge = tokenColour("--foreground");
      colours.pick = tokenColour("--brand");
    };
    readColours();
    const mo = new MutationObserver(readColours);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });

    // picking: a click that did not turn the box
    const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
    let down: { x: number; y: number } | null = null;
    const hit = (e: PointerEvent): Part3d | null => {
      const r = renderer.domElement.getBoundingClientRect();
      ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ptr, camera);
      // a part the Show filter fades out lets the click through to the ones it brings forward
      const keep = new Set(look.current.parts.filter((p) => kept(p, look.current.show)).map(keyOf));
      const meshes = [...nodes.values()].filter((n) => n.group.visible && keep.has(n.key)).map((n) => n.group.children[0]);
      const k = ray.intersectObjects(meshes, false)[0]?.object.userData.key as string | undefined;
      return k ? look.current.parts.find((p) => keyOf(p) === k) ?? null : null;
    };
    const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; };
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) { down = null; return; }
      down = null;
      const p = hit(e);
      look.current.onPick(p && keyOf(p) !== look.current.picked ? keyOf(p) : null);
    };
    const onMove = (e: PointerEvent) => {
      if (e.buttons) { setHover(null); return; }
      const p = hit(e);
      const r = el.getBoundingClientRect();
      setHover(p ? { x: Math.max(Math.min(e.clientX - r.left + 14, r.width - 290), 4), y: e.clientY - r.top + 14, p } : null);
    };
    const onLeave = () => setHover(null);
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);
    renderer.domElement.addEventListener("pointermove", onMove);
    renderer.domElement.addEventListener("pointerleave", onLeave);

    // a new assembly picked: frame it once its parts are shown (the next frame sets who is visible)
    let framed: string | null | undefined = undefined;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const shown = new THREE.Vector3();
    let frame = 0, t = 0, eased = look.current.explode;
    // the camera backs off as the box opens (and comes back as it closes), keeping the person's own zoom and angle
    const reach = (e: number) => 1 + 0.75 * e;
    const away = new THREE.Vector3();
    const tick = () => {
      frame = requestAnimationFrame(tick);
      t += 1 / 60;
      const L = look.current;
      const was = eased;
      eased = reduce ? L.explode : eased + (L.explode - eased) * 0.14;
      if (eased !== was) {
        away.copy(camera.position).sub(controls.target).multiplyScalar(reach(eased) / reach(was));
        camera.position.copy(controls.target).add(away);
      }
      const byKey = new Map(L.parts.map((p) => [keyOf(p), p]));
      for (const n of nodes.values()) {
        const p = byKey.get(n.key);
        // a part of another assembly, while one is shown alone, is not drawn at all
        if (!p) { n.group.visible = false; continue; }
        const isBought = p.state === "bought";
        n.group.visible = L.bought || !isBought;
        n.group.position.copy(shown.copy(n.explode).multiplyScalar(eased));
        const on = kept(p, L.show), sel = L.picked === n.key, other = L.picked !== null && !sel;
        n.mat.color.copy(colours.by[TOKEN[p.state]]);
        // the missing parts beat softly so the eye finds them; a picked part glows; the rest steps back
        const beat = p.state === "missing" && !reduce ? 0.18 + 0.18 * Math.sin(t * 4) : 0;
        n.mat.emissive.copy(sel ? colours.pick : colours.by[TOKEN[p.state]]);
        n.mat.emissiveIntensity = sel ? 0.45 : beat;
        n.mat.opacity = other ? 0.12 : !on ? 0.1 : isBought ? 0.35 : p.state === "none" ? 0.25 : 1;
        n.mat.depthWrite = n.mat.opacity > 0.5;
        n.edges.color.copy(sel ? colours.pick : colours.edge);
        n.edges.opacity = other || !on ? 0.08 : isBought ? 0.25 : 0.55;
      }
      if (framed !== L.only) {
        if (framed !== undefined) { scene.updateMatrixWorld(); home(); }
        framed = L.only;
      }
      controls.update();
      renderer.render(scene, camera);
    };
    tick();

    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      mo.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      renderer.domElement.removeEventListener("pointermove", onMove);
      renderer.domElement.removeEventListener("pointerleave", onLeave);
      controls.dispose();
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
      nodes.clear();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
      resetRef.current = null;
    };
  }, [model, resetRef, failed]);

  if (failed) return <p className="rounded-ctl bg-warn-bg px-3 py-2 text-sm text-warn-fg" role="alert">This browser cannot draw 3D (WebGL is off): the part list beside it has every part and its state.</p>;
  return (
    <div ref={host} className={`relative ${full ? "h-[calc(100dvh-8rem)]" : "h-[75dvh] lg:h-[calc(100dvh-6rem)]"} min-h-[24rem] overflow-hidden rounded-card border border-border/60 bg-surface-2`} role="img" aria-label={`${model.title}: ${parts.filter((p) => p.state === "missing").length} parts missing`}>
      {hover && (
        <div className="pointer-events-none absolute z-10 max-w-[18rem] rounded-ctl border border-border bg-surface px-2 py-1 text-fine shadow-md" style={{ left: hover.x, top: hover.y }}>
          <span className="flex items-center gap-1"><Box size={12} aria-hidden /><b className="ltr">{hover.p.part.code}</b></span>
          <span className="block">{hover.p.part.name} ×{formatQty(hover.p.part.perBox)}</span>
          <span className="block"><b>{hover.p.state === "bought" ? model.boughtWord : LOOK[hover.p.state].word}</b>{hover.p.figure ? ` · ${hover.p.figure.stage} ${formatQty(hover.p.figure.done)}/${formatQty(hover.p.figure.of)}` : ""}</span>
        </div>
      )}
    </div>
  );
}
