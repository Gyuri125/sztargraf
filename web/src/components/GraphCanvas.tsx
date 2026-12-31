import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ForceGraph2D from "react-force-graph-2d";
import { DEFAULT_FOCUS, EDGE_STYLE, type GraphEdge, type GraphNode } from "../types";
import { clearPendingQueue, requestImage, subscribeImageLoads } from "../utils/imageLoader";

interface Props {
  nodes: GraphNode[];
  links: GraphEdge[];
  focusId: string | null;
  locateTarget?: { id: string; seq: number } | null;
  highlightPath?: string[] | null;
  onNodeClick: (id: string) => void;
  onNodeDoubleClick?: (id: string) => void;
}

const NODE_R = 22;
const radiusOf = (n: GraphNode) => NODE_R + Math.min(n.sitelinks / 45, 6);
const endpointId = (x: string | GraphNode) => (typeof x === "string" ? x : x.id);
const easeOutBack = (t: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();
}

function edgeTag(e: GraphEdge): string {
  const kids = e.sharedChildren?.length ? ` · ${e.sharedChildren.length} kid${e.sharedChildren.length > 1 ? "s" : ""}` : "";
  if (e.type === "parent_child") return "Child";
  if (e.type === "spouse") return `● ${e.startYear ? `${e.startYear}–now` : "Married"}${kids}`;
  if (e.type === "partner") return `● ${e.startYear ? `${e.startYear}–now` : "Together"}${kids}`;
  const range =
    e.startYear && e.endYear
      ? e.startYear === e.endYear
        ? `${e.startYear}`
        : `${e.startYear}–${e.endYear}`
      : e.endYear
        ? `–${e.endYear}`
        : e.startYear
          ? `${e.startYear}–?`
          : e.type === "ex_spouse"
            ? "Ex-spouse"
            : "Ex";
  return `${range}${kids}`;
}

/** O(N) spatial-grid anti-overlap force so avatars stay cleanly spaced apart without slowing down 1000-node graphs. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeCollideForce(nodes: any[], padding: number) {
  const cell = 100;
  return (alpha: number) => {
    const grid = new Map<string, number[]>();
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.x === undefined || n.y === undefined) continue;
      const cx = Math.floor(n.x / cell);
      const cy = Math.floor(n.y / cell);
      const key = `${cx},${cy}`;
      const arr = grid.get(key);
      if (arr) arr.push(i);
      else grid.set(key, [i]);
    }
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      if (a.x === undefined || a.y === undefined) continue;
      const cx = Math.floor(a.x / cell);
      const cy = Math.floor(a.y / cell);
      const ra = radiusOf(a);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const bucket = grid.get(`${cx + ox},${cy + oy}`);
          if (!bucket) continue;
          for (const j of bucket) {
            if (j <= i) continue;
            const b = nodes[j];
            const dx = (b.x ?? 0) - a.x;
            const dy = (b.y ?? 0) - a.y;
            const minD = ra + radiusOf(b) + padding;
            const distSq = dx * dx + dy * dy;
            if (distSq < minD * minD) {
              const dist = Math.sqrt(distSq) || 0.1;
              const push = ((minD - dist) / dist) * 0.45 * alpha;
              const ux = dx === 0 && dy === 0 ? (i % 2 ? 1 : -1) : dx;
              const uy = dx === 0 && dy === 0 ? (j % 2 ? 1 : -1) : dy;
              a.vx = (a.vx ?? 0) - ux * push;
              a.vy = (a.vy ?? 0) - uy * push;
              b.vx = (b.vx ?? 0) + ux * push;
              b.vy = (b.vy ?? 0) + uy * push;
            }
          }
        }
      }
    }
  };
}

export default function GraphCanvas({ nodes, links, focusId, locateTarget, highlightPath, onNodeClick, onNodeDoubleClick }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fgRef = useRef<any>(null);
  const lastClickRef = useRef<{ id: string; time: number } | null>(null);
  const bornRef = useRef<Map<string, number>>(new Map());
  const skipFitSeqRef = useRef<number>(0);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [imgTick, setImgTick] = useState(0);
  const [hover, setHover] = useState<string | null>(null);
  const [locatedId, setLocatedId] = useState<string | null>(null);

  const big = nodes.length > 250;
  const focusedTree = nodes.length <= 45;
  const animate = nodes.length < 300;

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // Redraw canvas whenever a batch of images finishes loading (works even with autoPauseRedraw=true)
  useEffect(() => subscribeImageLoads(() => setImgTick((t) => t + 1)), []);

  const graphData = useMemo(() => {
    clearPendingQueue();
    return { nodes, links };
  }, [nodes, links]);

  const pathNodes = useMemo(() => (highlightPath ? new Set(highlightPath) : null), [highlightPath]);
  const pathPairs = useMemo(() => {
    if (!highlightPath || highlightPath.length < 2) return null;
    const s = new Set<string>();
    for (let i = 0; i < highlightPath.length - 1; i++) s.add([highlightPath[i], highlightPath[i + 1]].sort().join("|"));
    return s;
  }, [highlightPath]);

  // Active spotlight: either hovered node OR a celebrity located via the search bar dwell.
  const spotlight = hover ?? locatedId;
  const spotlightSet = useMemo(() => {
    if (!spotlight) return null;
    const s = new Set([spotlight]);
    for (const l of links) {
      const a = endpointId(l.source);
      const b = endpointId(l.target);
      if (a === spotlight) s.add(b);
      if (b === spotlight) s.add(a);
    }
    return s;
  }, [spotlight, links]);

  // Parallel edges between the same pair get a gentle curve; single edges stay straight.
  const curvature = useMemo(() => {
    const groups = new Map<string, GraphEdge[]>();
    for (const l of links) {
      const k = [endpointId(l.source), endpointId(l.target)].sort().join("|");
      const arr = groups.get(k);
      if (arr) arr.push(l);
      else groups.set(k, [l]);
    }
    const map = new Map<GraphEdge, number>();
    for (const arr of groups.values()) arr.forEach((l, i) => map.set(l, arr.length === 1 ? 0 : (i - (arr.length - 1) / 2) * 0.28));
    return map;
  }, [links]);

  // Spacious, balanced physics: large readable avatars, zero overlap, and ultra-gentle centering so islands stay in view.
  useEffect(() => {
    const fg = fgRef.current;
    if (!fg) return;
    fg.d3Force("charge")?.strength(big ? -320 : focusedTree ? -650 : -480).distanceMax(big ? 620 : 680);
    fg.d3Force("link")?.distance((l: GraphEdge) => (l.type === "parent_child" ? 95 : big ? 115 : focusedTree ? 155 : 125));

    const pull = big ? 0.018 : 0.01;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const gravity = (alpha: number) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const n of graphData.nodes as any[]) {
        if (n.x !== undefined && n.y !== undefined) {
          n.vx = (n.vx ?? 0) - n.x * pull * alpha;
          n.vy = (n.vy ?? 0) - n.y * pull * alpha;
        }
      }
    };
    fg.d3Force("gravity", gravity);
    fg.d3Force("collide", makeCollideForce(graphData.nodes, big ? 10 : 16));
    fg.d3ReheatSimulation();
  }, [graphData, big, focusedTree]);

  // Fit graph when view changes (unless we're flying straight to a locateTarget).
  useEffect(() => {
    if (locateTarget && locateTarget.seq === skipFitSeqRef.current) return;
    const t = setTimeout(() => {
      const fg = fgRef.current;
      if (!fg) return;
      fg.zoomToFit(650, focusedTree ? 80 : 55);
      setTimeout(() => {
        if (fg.zoom() > 2.2) fg.zoom(2.2, 250);
      }, 700);
    }, big ? 1100 : 800);
    return () => clearTimeout(t);
  }, [graphData, big, focusedTree]); // eslint-disable-line react-hooks/exhaustive-deps

  // Smooth fly-and-zoom straight onto a celebrity on the big map (triggered by hovering a search result).
  useEffect(() => {
    if (!locateTarget) {
      setLocatedId(null);
      return;
    }
    skipFitSeqRef.current = locateTarget.seq;
    setLocatedId(locateTarget.id);

    let attempts = 0;
    const tryFly = () => {
      const fg = fgRef.current;
      const n = graphData.nodes.find((x) => x.id === locateTarget.id) as (GraphNode & { x?: number; y?: number }) | undefined;
      if (fg && n?.x !== undefined && n?.y !== undefined && (Math.abs(n.x) > 0.01 || Math.abs(n.y) > 0.01 || attempts > 8)) {
        fg.centerAt(n.x, n.y, 900);
        fg.zoom(2.4, 900);
        return;
      }
      if (attempts++ < 20) timer = setTimeout(tryFly, 120);
    };
    let timer: ReturnType<typeof setTimeout> = setTimeout(tryFly, 100);
    return () => clearTimeout(timer);
  }, [locateTarget, graphData]);

  // Glide gently to a selected node when clicked.
  useEffect(() => {
    if (!focusId) return;
    setLocatedId(null);
    const n = nodes.find((x) => x.id === focusId) as (GraphNode & { x?: number; y?: number }) | undefined;
    if (n?.x !== undefined && n?.y !== undefined) {
      fgRef.current?.centerAt(n.x, n.y, 550);
    }
  }, [focusId]); // eslint-disable-line react-hooks/exhaustive-deps

  const drawNode = useCallback(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (node: any, ctx: CanvasRenderingContext2D, scale: number) => {
      void imgTick;
      const n = node as GraphNode & { x: number; y: number };
      const now = performance.now();
      if (!bornRef.current.has(n.id)) bornRef.current.set(n.id, now);
      const age = animate ? Math.min(1, (now - bornRef.current.get(n.id)!) / 550) : 1;
      const pop = age >= 1 ? 1 : Math.max(0.01, easeOutBack(age));

      const isFocus = n.id === focusId;
      const isLocated = n.id === locatedId;
      const isHovered = hover === n.id;
      const onPath = pathNodes ? pathNodes.has(n.id) : false;
      const highlighted = isFocus || isLocated || isHovered || onPath || (spotlightSet?.has(n.id) ?? false);
      const dimmed = (pathNodes !== null && !onPath) || (spotlightSet !== null && !spotlightSet.has(n.id));
      const baseR = radiusOf(n);
      const r = (isFocus || isLocated || onPath ? baseR * 1.25 : isHovered ? baseR * 1.12 : baseR) * pop;

      // Fast-path only when zoomed extremely far out; otherwise render crisp circular avatars.
      if (big && scale < 0.16 && !highlighted) {
        ctx.beginPath();
        ctx.arc(n.x, n.y, r, 0, 2 * Math.PI);
        ctx.fillStyle = dimmed ? "rgba(51,65,85,0.22)" : "#334155";
        ctx.fill();
        ctx.strokeStyle = dimmed ? "rgba(71,85,105,0.18)" : "#64748b";
        ctx.lineWidth = 1 / Math.max(scale, 0.2);
        ctx.stroke();
        return;
      }

      // Only request thumbnails for nodes actually visible on screen (or highlighted) so zoomed areas load immediately.
      const m = ctx.getTransform();
      const sx = m.a * n.x + m.e;
      const sy = m.d * n.y + m.f;
      const inView =
        highlighted ||
        (sx >= -120 && sx <= ctx.canvas.width + 120 && sy >= -120 && sy <= ctx.canvas.height + 120);

      ctx.save();
      ctx.globalAlpha = (dimmed ? 0.16 : 1) * Math.min(1, age * 2);

      // Soft pulsing halo behind selected / located / path nodes
      if (isFocus || isLocated || onPath) {
        const pulse = animate ? (Math.sin(now / 260) + 1) / 2 : 0.6;
        ctx.beginPath();
        ctx.arc(n.x, n.y, r + 4 + pulse * 6, 0, 2 * Math.PI);
        ctx.fillStyle = onPath
          ? `rgba(250,204,21,${0.14 + pulse * 0.14})`
          : isLocated
            ? `rgba(56,189,248,${0.18 + pulse * 0.18})`
            : `rgba(56,189,248,${0.12 + pulse * 0.14})`;
        ctx.fill();
      }

      ctx.save();
      ctx.beginPath();
      ctx.arc(n.x, n.y, r, 0, 2 * Math.PI);
      ctx.fillStyle = "#1e293b";
      ctx.fill();
      ctx.clip();
      const img = inView
        ? requestImage(n.imageUrl, isFocus || isLocated || isHovered || focusedTree || (spotlightSet?.has(n.id) ?? false))
        : null;
      if (img) {
        const s = Math.min(img.width, img.height);
        const f = n.imageFocus ?? DEFAULT_FOCUS;
        ctx.drawImage(img, (img.width - s) * f.x, (img.height - s) * f.y, s, s, n.x - r, n.y - r, r * 2, r * 2);
      } else {
        ctx.fillStyle = "#94a3b8";
        ctx.font = `600 ${r * 0.72}px sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(initials(n.name), n.x, n.y);
      }
      ctx.restore();

      ctx.beginPath();
      ctx.arc(n.x, n.y, r, 0, 2 * Math.PI);
      ctx.lineWidth = (isFocus || isLocated || onPath || isHovered ? 2.5 : 1.2) / Math.max(scale, 0.7);
      ctx.strokeStyle = onPath ? "#facc15" : isFocus || isLocated ? "#38bdf8" : isHovered ? "#e2e8f0" : "#475569";
      ctx.stroke();

      // Name label: constant ~11.5px on screen regardless of zoom (never explodes into giant letters!),
      // and NEVER rendered on dimmed background nodes so hovering/locating stays 100% clutter-free.
      const showLabel = !dimmed && (focusedTree || highlighted || scale > (big ? 1.35 : 0.75));
      if (showLabel && age > 0.4) {
        const fontPx = Math.min(Math.max(3.2, 11.5 / scale), 12);
        const padX = 4 / Math.max(scale, 0.85);
        const padY = 2 / Math.max(scale, 0.85);
        const gap = 3 / Math.max(scale, 0.85);

        ctx.font = `${isFocus || isLocated || onPath ? "600 " : ""}${fontPx}px sans-serif`;
        const w = ctx.measureText(n.name).width;
        const ly = n.y + r + gap;
        ctx.fillStyle = "rgba(11, 15, 23, 0.86)";
        ctx.fillRect(n.x - w / 2 - padX, ly, w + padX * 2, fontPx + padY * 2);
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillStyle = onPath ? "#fde047" : isFocus || isLocated ? "#7dd3fc" : "#e2e8f0";
        ctx.fillText(n.name, n.x, ly + padY);
      }

      ctx.restore();
    },
    [focusId, locatedId, hover, spotlightSet, pathNodes, animate, big, focusedTree, imgTick],
  );

  const isPathLink = useCallback(
    (l: GraphEdge) => {
      if (!pathPairs) return false;
      return pathPairs.has([endpointId(l.source), endpointId(l.target)].sort().join("|"));
    },
    [pathPairs],
  );

  // Draw sleek date/status pills on edges when in focus tree, hovering/locating, or zoomed into a node.
  const drawEdgeLabel = useCallback(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (link: any, ctx: CanvasRenderingContext2D, scale: number) => {
      const e = link as GraphEdge & {
        source: GraphNode & { x: number; y: number };
        target: GraphNode & { x: number; y: number };
      };
      if (!e.source?.x || !e.target?.x) return;

      const a = e.source.id;
      const b = e.target.id;
      const touchesSpot = spotlight !== null && (a === spotlight || b === spotlight);
      const touchesFocus = focusId !== null && (a === focusId || b === focusId);
      const onPath = isPathLink(e);

      const shouldShow =
        onPath ||
        touchesSpot ||
        (focusedTree && (scale > 0.7 || touchesFocus)) ||
        (!spotlight && scale > 1.8 && (EDGE_STYLE[e.type].current || touchesFocus));

      if (!shouldShow) return;

      const dx = e.target.x - e.source.x;
      const dy = e.target.y - e.source.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 28) return;

      const c = curvature.get(link as GraphEdge) ?? 0;
      const mx = (e.source.x + e.target.x) / 2 - dy * c * 0.5;
      const my = (e.source.y + e.target.y) / 2 + dx * c * 0.5;

      const text = edgeTag(e);
      const isCurrent = Boolean(EDGE_STYLE[e.type].current);
      const fontPx = Math.min(Math.max(2.8, 9.5 / scale), 10);
      const px = 4 / Math.max(scale, 0.85);
      const py = 1.8 / Math.max(scale, 0.85);

      ctx.save();
      ctx.font = `${isCurrent || onPath ? "600 " : ""}${fontPx}px sans-serif`;
      const tw = ctx.measureText(text).width;
      const bw = tw + px * 2;
      const bh = fontPx + py * 2;

      ctx.fillStyle = isCurrent ? "rgba(15, 23, 42, 0.94)" : "rgba(11, 15, 23, 0.88)";
      ctx.strokeStyle = onPath ? "#facc15" : EDGE_STYLE[e.type].color;
      ctx.lineWidth = (isCurrent || onPath ? 1.3 : 0.8) / Math.max(scale, 0.85);

      ctx.beginPath();
      ctx.roundRect(mx - bw / 2, my - bh / 2, bw, bh, bh / 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = onPath ? "#fde047" : isCurrent ? "#f8fafc" : "#cbd5e1";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, mx, my);
      ctx.restore();
    },
    [spotlight, focusId, focusedTree, curvature, isPathLink],
  );

  return (
    <div ref={wrapRef} className="h-full w-full">
      <ForceGraph2D
        ref={fgRef}
        width={size.w}
        height={size.h}
        graphData={graphData}
        backgroundColor="rgba(0,0,0,0)"
        nodeRelSize={NODE_R}
        d3VelocityDecay={0.35}
        autoPauseRedraw={!animate}
        warmupTicks={big ? 35 : 0}
        cooldownTicks={big ? 100 : 130}
        nodeCanvasObject={drawNode}
        nodePointerAreaPaint={(node, color, ctx) => {
          const n = node as GraphNode & { x: number; y: number };
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(n.x, n.y, radiusOf(n) * 1.15, 0, 2 * Math.PI);
          ctx.fill();
        }}
        nodeLabel={(n) => {
          const p = n as GraphNode;
          const life = p.birthYear ? (p.deathYear ? ` (${p.birthYear}–${p.deathYear})` : ` (${p.birthYear})`) : "";
          return `${p.name}${life}${p.roles[0] ? ` · ${p.roles[0]}` : ""}`;
        }}
        onNodeHover={(n) => {
          setHover(n ? (n as GraphNode).id : null);
          document.body.style.cursor = n ? "pointer" : "default";
        }}
        onNodeClick={(n) => {
          setLocatedId(null);
          const id = (n as GraphNode).id;
          const now = Date.now();
          const prev = lastClickRef.current;
          if (prev && prev.id === id && now - prev.time < 380) {
            lastClickRef.current = null;
            onNodeDoubleClick?.(id);
          } else {
            lastClickRef.current = { id, time: now };
            onNodeClick(id);
          }
        }}
        onBackgroundClick={() => setLocatedId(null)}
        linkColor={(l) => {
          const e = l as GraphEdge;
          if (pathPairs) return isPathLink(e) ? "#facc15" : "rgba(100,116,139,0.12)";
          if (spotlight) {
            const touches = endpointId(e.source) === spotlight || endpointId(e.target) === spotlight;
            return touches ? EDGE_STYLE[e.type].color : "rgba(100,116,139,0.08)";
          }
          return EDGE_STYLE[e.type].color;
        }}
        linkWidth={(l) => {
          const e = l as GraphEdge;
          if (pathPairs) return isPathLink(e) ? 4 : 1;
          if (EDGE_STYLE[e.type].current) return 3;
          return e.type === "parent_child" ? 1.5 : 2;
        }}
        linkLabel={(l) => {
          const e = l as unknown as { source: GraphNode; target: GraphNode } & GraphEdge;
          const years = e.startYear ? ` (${e.startYear}${e.endYear ? "–" + e.endYear : "–present"})` : "";
          const kids = e.sharedChildren?.length ? ` · kids: ${e.sharedChildren.map((c) => c.name).join(", ")}` : "";
          return `${e.source.name} – ${e.target.name}: ${EDGE_STYLE[e.type].label}${years}${kids}`;
        }}
        linkLineDash={(l) => (big ? null : EDGE_STYLE[(l as GraphEdge).type].dash ?? null)}
        linkCurvature={(l) => curvature.get(l as GraphEdge) ?? 0}
        linkCanvasObjectMode={() => "after"}
        linkCanvasObject={drawEdgeLabel}
        linkDirectionalArrowLength={(l) => ((l as GraphEdge).type === "parent_child" ? 5 : 0)}
        linkDirectionalArrowRelPos={0.82}
        linkDirectionalParticles={(l) => {
          const e = l as GraphEdge;
          if (pathPairs) return isPathLink(e) ? 4 : 0;
          if (focusedTree && EDGE_STYLE[e.type].current) return 2;
          return 0;
        }}
        linkDirectionalParticleWidth={3.5}
        linkDirectionalParticleSpeed={0.008}
        linkDirectionalParticleColor={(l) => (pathPairs ? "#fde047" : EDGE_STYLE[(l as GraphEdge).type].color)}
      />
    </div>
  );
}
