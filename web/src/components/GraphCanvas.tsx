import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ForceGraph2D from "react-force-graph-2d";
import { DEFAULT_FOCUS, EDGE_STYLE, type GraphEdge, type GraphNode } from "../types";

interface Props {
  nodes: GraphNode[];
  links: GraphEdge[];
  focusId: string | null;
  highlightPath?: string[] | null;
  onNodeClick: (id: string) => void;
  onNodeDoubleClick?: (id: string) => void;
}

const NODE_R = 13;
const radiusOf = (n: GraphNode) => NODE_R + Math.min(n.sitelinks / 45, 5);
const endpointId = (x: string | GraphNode) => (typeof x === "string" ? x : x.id);
const easeOutBack = (t: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};
const imageCache = new Map<string, HTMLImageElement | "loading" | "failed">();

/** Lazy-load an avatar once; returns the image when ready. */
function getImage(url: string | undefined, onLoad: () => void): HTMLImageElement | null {
  if (!url) return null;
  const hit = imageCache.get(url);
  if (hit instanceof HTMLImageElement) return hit;
  if (hit) return null;
  imageCache.set(url, "loading");
  const img = new Image();
  img.onload = () => {
    imageCache.set(url, img);
    onLoad();
  };
  img.onerror = () => imageCache.set(url, "failed");
  img.src = url;
  return null;
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();
}

export default function GraphCanvas({ nodes, links, focusId, highlightPath, onNodeClick, onNodeDoubleClick }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fgRef = useRef<any>(null);
  const lastClickRef = useRef<{ id: string; time: number } | null>(null);
  const bornRef = useRef<Map<string, number>>(new Map());
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [, setTick] = useState(0);
  const [hover, setHover] = useState<string | null>(null);

  const animate = nodes.length < 600; // keep redrawing every frame (pulse, entrance) only on small graphs
  const big = nodes.length > 250;

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const graphData = useMemo(() => ({ nodes, links }), [nodes, links]);

  const pathNodes = useMemo(() => (highlightPath ? new Set(highlightPath) : null), [highlightPath]);
  const pathPairs = useMemo(() => {
    if (!highlightPath || highlightPath.length < 2) return null;
    const s = new Set<string>();
    for (let i = 0; i < highlightPath.length - 1; i++) s.add([highlightPath[i], highlightPath[i + 1]].sort().join("|"));
    return s;
  }, [highlightPath]);

  // Neighbours of the hovered node, so everything else can fade back.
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
    for (const arr of groups.values()) arr.forEach((l, i) => map.set(l, arr.length === 1 ? 0 : (i - (arr.length - 1) / 2) * 0.24));
    return map;
  }, [links]);

  // Force layout: more breathing room for larger graphs.
  useEffect(() => {
    const fg = fgRef.current;
    if (!fg) return;
    fg.d3Force("charge")?.strength(big ? -260 : -420).distanceMax(big ? 420 : 550);
    fg.d3Force("link")?.distance((l: GraphEdge) => (l.type === "parent_child" ? 70 : big ? 95 : 115));
    fg.d3ReheatSimulation();
  }, [graphData, big]);

  // Animated camera: fit the whole view when the graph changes…
  useEffect(() => {
    const t = setTimeout(() => {
      const fg = fgRef.current;
      if (!fg) return;
      fg.zoomToFit(700, 70);
      setTimeout(() => {
        if (fg.zoom() > 2.2) fg.zoom(2.2, 300);
      }, 750);
    }, big ? 1800 : 900);
    return () => clearTimeout(t);
  }, [graphData, big]);

  // …and glide to a person when they are selected.
  useEffect(() => {
    if (!focusId) return;
    const n = nodes.find((x) => x.id === focusId) as (GraphNode & { x?: number; y?: number }) | undefined;
    if (n?.x !== undefined && n?.y !== undefined) fgRef.current?.centerAt(n.x, n.y, 650);
  }, [focusId]); // eslint-disable-line react-hooks/exhaustive-deps

  const repaint = useCallback(() => setTick((t) => t + 1), []);

  const drawNode = useCallback(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (node: any, ctx: CanvasRenderingContext2D, scale: number) => {
      const n = node as GraphNode & { x: number; y: number };
      const now = performance.now();
      if (!bornRef.current.has(n.id)) bornRef.current.set(n.id, now);
      const age = Math.min(1, (now - bornRef.current.get(n.id)!) / 650);
      const pop = age >= 1 ? 1 : Math.max(0.01, easeOutBack(age));

      const isFocus = n.id === focusId;
      const isHovered = hover === n.id;
      const onPath = pathNodes ? pathNodes.has(n.id) : false;
      const dimmed = (pathNodes !== null && !onPath) || (hoverSet !== null && !hoverSet.has(n.id));
      const baseR = radiusOf(n);
      const r = (isFocus || onPath ? baseR * 1.25 : isHovered ? baseR * 1.12 : baseR) * pop;

      ctx.save();
      ctx.globalAlpha = (dimmed ? 0.22 : 1) * Math.min(1, age * 2);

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
      const img = getImage(n.imageUrl, repaint);
      if (img) {
        const s = Math.min(img.width, img.height);
        const f = n.imageFocus ?? DEFAULT_FOCUS;
        ctx.drawImage(img, (img.width - s) * f.x, (img.height - s) * f.y, s, s, n.x - r, n.y - r, r * 2, r * 2);
      } else {
        ctx.fillStyle = "#94a3b8";
        ctx.font = `${r * 0.75}px sans-serif`;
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

      // Labels: always for focus/hover/neighbours; for other nodes only once zoomed in enough on big graphs.
      const showLabel = !big || scale > 0.9 || isFocus || isHovered || onPath || (hoverSet?.has(n.id) ?? false);
      if (showLabel && age > 0.4) {
        const fontPx = Math.min(Math.max(10, 11 / scale), 15);
        ctx.font = `${isFocus || onPath ? "600 " : ""}${fontPx}px sans-serif`;
        const w = ctx.measureText(n.name).width;
        const pad = 3;
        const ly = n.y + r + 3;
        ctx.fillStyle = "rgba(11, 15, 23, 0.82)";
        ctx.fillRect(n.x - w / 2 - pad, ly, w + pad * 2, fontPx + 3);
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillStyle = onPath ? "#fde047" : isFocus ? "#7dd3fc" : "#e2e8f0";
        ctx.fillText(n.name, n.x, ly + 1.5);
      }

      ctx.restore();
    },
    [focusId, hover, hoverSet, pathNodes, repaint, animate, big],
  );

  const isPathLink = useCallback(
    (l: GraphEdge) => {
      if (!pathPairs) return false;
      return pathPairs.has([endpointId(l.source), endpointId(l.target)].sort().join("|"));
    },
    [pathPairs],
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
        warmupTicks={big ? 80 : 0}
        cooldownTicks={big ? 220 : 130}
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
          return `${p.name}${p.birthYear ? ` (${p.birthYear})` : ""}${p.roles[0] ? ` · ${p.roles[0]}` : ""}`;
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
          if (pathPairs) return isPathLink(e) ? "#facc15" : "rgba(100,116,139,0.15)";
          if (hover) {
            const touches = endpointId(e.source) === hover || endpointId(e.target) === hover;
            return touches ? EDGE_STYLE[e.type].color : "rgba(100,116,139,0.12)";
          }
          return EDGE_STYLE[e.type].color;
        }}
        linkWidth={(l) => {
          const e = l as GraphEdge;
          if (pathPairs) return isPathLink(e) ? 4 : 1;
          return e.type === "parent_child" ? 1.5 : 2.5;
        }}
        linkLabel={(l) => {
          const e = l as unknown as { source: GraphNode; target: GraphNode } & GraphEdge;
          const years = e.startYear ? ` (${e.startYear}${e.endYear ? "–" + e.endYear : "–"})` : "";
          const kids = e.sharedChildren?.length ? ` · kids: ${e.sharedChildren.map((c) => c.name).join(", ")}` : "";
          return `${e.source.name} – ${e.target.name}: ${EDGE_STYLE[e.type].label}${years}${kids}`;
        }}
        linkLineDash={(l) => EDGE_STYLE[(l as GraphEdge).type].dash ?? null}
        linkCurvature={(l) => curvature.get(l as GraphEdge) ?? 0}
        linkDirectionalArrowLength={(l) => ((l as GraphEdge).type === "parent_child" ? 5 : 0)}
        linkDirectionalArrowRelPos={0.82}
        linkDirectionalParticles={(l) => (isPathLink(l as GraphEdge) ? 4 : 0)}
        linkDirectionalParticleWidth={4}
        linkDirectionalParticleSpeed={0.012}
        linkDirectionalParticleColor={() => "#fde047"}
      />
    </div>
  );
}
