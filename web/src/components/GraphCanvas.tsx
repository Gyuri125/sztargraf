import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ForceGraph2D from "react-force-graph-2d";
import { DEFAULT_FOCUS, EDGE_STYLE, type GraphEdge, type GraphNode } from "../types";
import { clearPendingQueue, requestImage, subscribeImageLoads } from "../utils/imageLoader";

interface Props {
  nodes: GraphNode[];
  links: GraphEdge[];
  focusId: string | null;
  highlightPath?: string[] | null;
  onNodeClick: (id: string) => void;
  onNodeDoubleClick?: (id: string) => void;
}

const NODE_R = 14;
const radiusOf = (n: GraphNode) => NODE_R + Math.min(n.sitelinks / 45, 5);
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

export default function GraphCanvas({ nodes, links, focusId, highlightPath, onNodeClick, onNodeDoubleClick }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fgRef = useRef<any>(null);
  const lastClickRef = useRef<{ id: string; time: number } | null>(null);
  const bornRef = useRef<Map<string, number>>(new Map());
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [imgTick, setImgTick] = useState(0);
  const [hover, setHover] = useState<string | null>(null);

  const big = nodes.length > 250;
  const focusedTree = nodes.length <= 45;
  const animate = nodes.length < 300; // smooth 60fps pulse/entrance on compact views; auto-pause on huge views

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // Redraw canvas whenever a batch of images finishes loading (works even with autoPauseRedraw=true!)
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

  // Neighbours of the hovered node so everything else fades back cleanly.
  const hoverSet = useMemo(() => {
    if (!hover) return null;
    const s = new Set([hover]);
    for (const l of links) {
      const a = endpointId(l.source);
      const b = endpointId(l.target);
      if (a === hover) s.add(b);
      if (b === hover) s.add(a);
    }
    return s;
  }, [hover, links]);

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

  // Physics: spacing + gentle radial gravity so disconnected clusters stay compact instead of flying off-screen.
  useEffect(() => {
    const fg = fgRef.current;
    if (!fg) return;
    fg.d3Force("charge")?.strength(big ? -180 : focusedTree ? -480 : -340).distanceMax(big ? 320 : 520);
    fg.d3Force("link")?.distance((l: GraphEdge) => (l.type === "parent_child" ? 75 : focusedTree ? 130 : big ? 75 : 105));

    const pull = big ? 0.09 : 0.05;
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
    fg.d3ReheatSimulation();
  }, [graphData, big, focusedTree]);

  // Animated camera fit when graph changes; avoids zooming out into tiny unreadable dots.
  useEffect(() => {
    const t = setTimeout(() => {
      const fg = fgRef.current;
      if (!fg) return;
      fg.zoomToFit(600, focusedTree ? 80 : 50);
      setTimeout(() => {
        const z = fg.zoom();
        if (z > 2.2) fg.zoom(2.2, 250);
        else if (!big && z < 0.72) fg.zoom(0.75, 300);
      }, 650);
    }, big ? 1000 : 750);
    return () => clearTimeout(t);
  }, [graphData, big, focusedTree]);

  // Glide to a person when selected.
  useEffect(() => {
    if (!focusId) return;
    const n = nodes.find((x) => x.id === focusId) as (GraphNode & { x?: number; y?: number }) | undefined;
    if (n?.x !== undefined && n?.y !== undefined) {
      fgRef.current?.centerAt(n.x, n.y, 550);
      if (fgRef.current && fgRef.current.zoom() < 1.1) fgRef.current.zoom(1.35, 550);
    }
  }, [focusId]); // eslint-disable-line react-hooks/exhaustive-deps

  const drawNode = useCallback(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (node: any, ctx: CanvasRenderingContext2D, scale: number) => {
      void imgTick; // bind image-load batches so ForceGraph2D repaints when photos arrive
      const n = node as GraphNode & { x: number; y: number };
      const now = performance.now();
      if (!bornRef.current.has(n.id)) bornRef.current.set(n.id, now);
      const age = animate ? Math.min(1, (now - bornRef.current.get(n.id)!) / 550) : 1;
      const pop = age >= 1 ? 1 : Math.max(0.01, easeOutBack(age));

      const isFocus = n.id === focusId;
      const isHovered = hover === n.id;
      const onPath = pathNodes ? pathNodes.has(n.id) : false;
      const highlighted = isFocus || isHovered || onPath || (hoverSet?.has(n.id) ?? false);
      const dimmed = (pathNodes !== null && !onPath) || (hoverSet !== null && !hoverSet.has(n.id));
      const baseR = radiusOf(n);
      const r = (isFocus || onPath ? baseR * 1.25 : isHovered ? baseR * 1.12 : baseR) * pop;

      // Performance fast-path when zoomed far out on 400–1000 node graphs: draw crisp dots until zoomed in.
      if (big && scale < 0.42 && !highlighted) {
        ctx.beginPath();
        ctx.arc(n.x, n.y, r * 0.75, 0, 2 * Math.PI);
        ctx.fillStyle = dimmed ? "rgba(51,65,85,0.22)" : "#334155";
        ctx.fill();
        ctx.strokeStyle = dimmed ? "rgba(71,85,105,0.2)" : "#64748b";
        ctx.lineWidth = 1 / Math.max(scale, 0.25);
        ctx.stroke();
        return;
      }

      ctx.save();
      ctx.globalAlpha = (dimmed ? 0.2 : 1) * Math.min(1, age * 2);

      // Soft glow behind selected / path nodes
      if (isFocus || onPath) {
        const pulse = animate ? (Math.sin(now / 280) + 1) / 2 : 0.5;
        ctx.beginPath();
        ctx.arc(n.x, n.y, r + 4 + pulse * 5, 0, 2 * Math.PI);
        ctx.fillStyle = onPath ? `rgba(250,204,21,${0.12 + pulse * 0.12})` : `rgba(56,189,248,${0.12 + pulse * 0.14})`;
        ctx.fill();
      }

      ctx.save();
      ctx.beginPath();
      ctx.arc(n.x, n.y, r, 0, 2 * Math.PI);
      ctx.fillStyle = "#1e293b";
      ctx.fill();
      ctx.clip();
      const img = requestImage(n.imageUrl, isFocus || isHovered || focusedTree);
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
      ctx.lineWidth = (isFocus || onPath || isHovered ? 2.5 : 1.2) / Math.max(scale, 0.7);
      ctx.strokeStyle = onPath ? "#facc15" : isFocus ? "#38bdf8" : isHovered ? "#e2e8f0" : "#475569";
      ctx.stroke();

      // Name label: always on focused views & hovered/selected; on dense views once zoomed in.
      const showLabel = focusedTree || scale > (big ? 0.85 : 0.6) || highlighted;
      if (showLabel && age > 0.4) {
        const fontPx = Math.min(Math.max(10, 11.5 / scale), 15);
        ctx.font = `${isFocus || onPath ? "600 " : ""}${fontPx}px sans-serif`;
        const w = ctx.measureText(n.name).width;
        const pad = 3.5;
        const ly = n.y + r + 3;
        ctx.fillStyle = "rgba(11, 15, 23, 0.85)";
        ctx.fillRect(n.x - w / 2 - pad, ly, w + pad * 2, fontPx + 3.5);
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillStyle = onPath ? "#fde047" : isFocus ? "#7dd3fc" : "#e2e8f0";
        ctx.fillText(n.name, n.x, ly + 1.5);
      }

      ctx.restore();
    },
    [focusId, hover, hoverSet, pathNodes, animate, big, focusedTree, imgTick],
  );

  const isPathLink = useCallback(
    (l: GraphEdge) => {
      if (!pathPairs) return false;
      return pathPairs.has([endpointId(l.source), endpointId(l.target)].sort().join("|"));
    },
    [pathPairs],
  );

  // Draw inline date/status pills on edges when in focus tree, zoomed in, or hovering a celebrity.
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
      const touchesHover = hover !== null && (a === hover || b === hover);
      const touchesFocus = focusId !== null && (a === focusId || b === focusId);
      const onPath = isPathLink(e);

      // Show pills for hovered/selected/path edges, all edges in compact focus trees, or zoomed-in current edges.
      const shouldShow =
        onPath ||
        touchesHover ||
        (focusedTree && (scale > 0.7 || touchesFocus)) ||
        (scale > 1.35 && !hover && (EDGE_STYLE[e.type].current || touchesFocus));

      if (!shouldShow) return;

      const dx = e.target.x - e.source.x;
      const dy = e.target.y - e.source.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 28) return;

      const c = curvature.get(link as GraphEdge) ?? 0;
      // Midpoint of quadratic Bezier curve used by force-graph: control point is perpendicular by c * dist / 2
      const mx = (e.source.x + e.target.x) / 2 - dy * c * 0.5;
      const my = (e.source.y + e.target.y) / 2 + dx * c * 0.5;

      const text = edgeTag(e);
      const isCurrent = Boolean(EDGE_STYLE[e.type].current);
      const fontPx = Math.min(Math.max(8.5, 10 / scale), 12);

      ctx.save();
      ctx.font = `${isCurrent || onPath ? "600 " : ""}${fontPx}px sans-serif`;
      const tw = ctx.measureText(text).width;
      const px = 4.5;
      const py = 2;
      const bw = tw + px * 2;
      const bh = fontPx + py * 2;

      ctx.fillStyle = isCurrent ? "rgba(15, 23, 42, 0.94)" : "rgba(11, 15, 23, 0.86)";
      ctx.strokeStyle = onPath ? "#facc15" : EDGE_STYLE[e.type].color;
      ctx.lineWidth = (isCurrent || onPath ? 1.4 : 0.8) / Math.max(scale, 0.8);

      ctx.beginPath();
      ctx.roundRect(mx - bw / 2, my - bh / 2, bw, bh, bh / 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = onPath ? "#fde047" : isCurrent ? "#f8fafc" : "#cbd5e1";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, mx, my + 0.5);
      ctx.restore();
    },
    [hover, focusId, focusedTree, curvature, isPathLink],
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
        d3VelocityDecay={0.38}
        autoPauseRedraw={!animate}
        warmupTicks={big ? 110 : 25}
        cooldownTicks={big ? 70 : 120}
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
        linkColor={(l) => {
          const e = l as GraphEdge;
          if (pathPairs) return isPathLink(e) ? "#facc15" : "rgba(100,116,139,0.14)";
          if (hover) {
            const touches = endpointId(e.source) === hover || endpointId(e.target) === hover;
            return touches ? EDGE_STYLE[e.type].color : "rgba(100,116,139,0.1)";
          }
          return EDGE_STYLE[e.type].color;
        }}
        linkWidth={(l) => {
          const e = l as GraphEdge;
          if (pathPairs) return isPathLink(e) ? 4 : 1;
          if (EDGE_STYLE[e.type].current) return 3.2;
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
