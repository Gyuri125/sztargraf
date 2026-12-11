import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ForceGraph2D from "react-force-graph-2d";
import { EDGE_STYLE, type GraphEdge, type GraphNode } from "../types";

interface Props {
  nodes: GraphNode[];
  links: GraphEdge[];
  focusId: string | null;
  highlightPath?: string[] | null;
  onNodeClick: (id: string) => void;
}

const NODE_R = 13;
const radiusOf = (n: GraphNode) => NODE_R + Math.min(n.sitelinks / 45, 5);
const endpointId = (x: string | GraphNode) => (typeof x === "string" ? x : x.id);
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

export default function GraphCanvas({ nodes, links, focusId, highlightPath, onNodeClick }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fgRef = useRef<any>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [, setTick] = useState(0);
  const [hover, setHover] = useState<string | null>(null);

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
    for (let i = 0; i < highlightPath.length - 1; i++) {
      s.add([highlightPath[i], highlightPath[i + 1]].sort().join("|"));
    }
    return s;
  }, [highlightPath]);

  // Parallel edges between the same pair (e.g. ex_partner then ex_spouse) get a gentle curve;
  // single edges stay straight (0). Uses endpointId() because ForceGraph2D mutates source/target into objects.
  const curvature = useMemo(() => {
    const groups = new Map<string, GraphEdge[]>();
    for (const l of links) {
      const k = [endpointId(l.source), endpointId(l.target)].sort().join("|");
      const arr = groups.get(k);
      if (arr) arr.push(l);
      else groups.set(k, [l]);
    }
    const map = new Map<GraphEdge, number>();
    for (const arr of groups.values()) {
      arr.forEach((l, i) => map.set(l, arr.length === 1 ? 0 : (i - (arr.length - 1) / 2) * 0.24));
    }
    return map;
  }, [links]);

  // Spread nodes cleanly so avatars and labels don't overlap.
  useEffect(() => {
    const fg = fgRef.current;
    if (!fg) return;
    fg.d3Force("charge")?.strength(-420).distanceMax(550);
    fg.d3Force("link")?.distance((l: GraphEdge) => (l.type === "parent_child" ? 75 : 115));
    fg.d3ReheatSimulation();
  }, [graphData]);

  useEffect(() => {
    const t = setTimeout(() => {
      const fg = fgRef.current;
      if (!fg) return;
      fg.zoomToFit(450, 70);
      setTimeout(() => {
        if (fg.zoom() > 2.2) fg.zoom(2.2, 250);
      }, 500);
    }, 900);
    return () => clearTimeout(t);
  }, [graphData]);

  const repaint = useCallback(() => setTick((t) => t + 1), []);

  const drawNode = useCallback(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (node: any, ctx: CanvasRenderingContext2D, scale: number) => {
      const n = node as GraphNode & { x: number; y: number };
      const isFocus = n.id === focusId;
      const isHovered = hover === n.id;
      const onPath = pathNodes ? pathNodes.has(n.id) : false;
      const dimmed = pathNodes !== null && !onPath;
      const r = isFocus || onPath ? radiusOf(n) * 1.25 : radiusOf(n);

      ctx.save();
      if (dimmed) ctx.globalAlpha = 0.25;

      ctx.save();
      ctx.beginPath();
      ctx.arc(n.x, n.y, r, 0, 2 * Math.PI);
      ctx.fillStyle = "#1e293b";
      ctx.fill();
      ctx.clip();
      const img = getImage(n.imageUrl, repaint);
      if (img) {
        const s = Math.min(img.width, img.height);
        ctx.drawImage(img, (img.width - s) / 2, 0, s, s, n.x - r, n.y - r, r * 2, r * 2);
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
      ctx.strokeStyle = onPath ? "#facc15" : isFocus ? "#38bdf8" : isHovered ? "#94a3b8" : "#475569";
      ctx.stroke();

      // Label: readable world-space size, only slightly scaled so it never explodes when zoomed out.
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

      ctx.restore();
    },
    [focusId, hover, pathNodes, repaint],
  );

  const isPathLink = useCallback(
    (l: GraphEdge) => {
      if (!pathPairs) return false;
      const k = [endpointId(l.source), endpointId(l.target)].sort().join("|");
      return pathPairs.has(k);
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
        backgroundColor="#0b0f17"
        nodeRelSize={NODE_R}
        d3VelocityDecay={0.35}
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
        onNodeHover={(n) => setHover(n ? (n as GraphNode).id : null)}
        onNodeClick={(n) => onNodeClick((n as GraphNode).id)}
        linkColor={(l) => {
          const e = l as GraphEdge;
          if (pathPairs) return isPathLink(e) ? "#facc15" : "rgba(100,116,139,0.18)";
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
        cooldownTicks={120}
      />
    </div>
  );
}
