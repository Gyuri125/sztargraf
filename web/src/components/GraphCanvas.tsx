import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ForceGraph2D from "react-force-graph-2d";
import { EDGE_STYLE, type GraphEdge, type GraphNode } from "../types";

interface Props {
  nodes: GraphNode[];
  links: GraphEdge[];
  focusId: string | null;
  onNodeClick: (id: string) => void;
}

const NODE_R = 14;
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

export default function GraphCanvas({ nodes, links, focusId, onNodeClick }: Props) {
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

  // Parallel edges between the same pair (e.g. ex_partner then ex_spouse) get different curvature.
  const curvature = useMemo(() => {
    const groups = new Map<string, GraphEdge[]>();
    for (const l of links) {
      const k = [l.source, l.target].sort().join("|");
      groups.set(k, [...(groups.get(k) ?? []), l]);
    }
    const map = new Map<GraphEdge, number>();
    for (const arr of groups.values()) arr.forEach((l, i) => map.set(l, arr.length === 1 ? 0 : (i - (arr.length - 1) / 2) * 0.35));
    return map;
  }, [links]);

  useEffect(() => {
    const t = setTimeout(() => fgRef.current?.zoomToFit(500, 60), 600);
    return () => clearTimeout(t);
  }, [graphData]);

  const repaint = useCallback(() => setTick((t) => t + 1), []);

  const drawNode = useCallback(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (node: any, ctx: CanvasRenderingContext2D, scale: number) => {
      const n = node as GraphNode & { x: number; y: number };
      const isFocus = n.id === focusId;
      const r = isFocus ? NODE_R * 1.5 : NODE_R;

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
        ctx.font = `${r * 0.8}px sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(initials(n.name), n.x, n.y);
      }
      ctx.restore();

      ctx.beginPath();
      ctx.arc(n.x, n.y, r, 0, 2 * Math.PI);
      ctx.lineWidth = isFocus || hover === n.id ? 2.5 : 1;
      ctx.strokeStyle = isFocus ? "#38bdf8" : "#475569";
      ctx.stroke();

      if (scale > 1.2 || isFocus || hover === n.id) {
        ctx.font = `${11 / Math.max(scale, 1) + 2}px sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillStyle = "#e2e8f0";
        ctx.fillText(n.name, n.x, n.y + r + 2);
      }
    },
    [focusId, hover, repaint],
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
        nodeCanvasObject={drawNode}
        nodePointerAreaPaint={(node, color, ctx) => {
          const n = node as GraphNode & { x: number; y: number };
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(n.x, n.y, NODE_R * 1.2, 0, 2 * Math.PI);
          ctx.fill();
        }}
        nodeLabel={(n) => (n as GraphNode).name}
        onNodeHover={(n) => setHover(n ? (n as GraphNode).id : null)}
        onNodeClick={(n) => onNodeClick((n as GraphNode).id)}
        linkColor={(l) => EDGE_STYLE[(l as GraphEdge).type].color}
        linkWidth={(l) => ((l as GraphEdge).type === "parent_child" ? 1 : 2)}
        linkLineDash={(l) => EDGE_STYLE[(l as GraphEdge).type].dash ?? null}
        linkCurvature={(l) => curvature.get(l as GraphEdge) ?? 0}
        linkDirectionalArrowLength={(l) => ((l as GraphEdge).type === "parent_child" ? 6 : 0)}
        linkDirectionalArrowRelPos={0.85}
        cooldownTicks={120}
      />
    </div>
  );
}
