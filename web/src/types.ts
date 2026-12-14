export type EdgeType = "spouse" | "ex_spouse" | "partner" | "ex_partner" | "parent_child";

export interface Child {
  id?: string;
  name: string;
  birthYear?: number;
}

export interface GraphNode {
  id: string;
  name: string;
  roles: string[];
  birthYear?: number;
  imageUrl?: string;
  /** Where the square avatar crop sits inside the photo, 0..1 on each axis (set from image reviews). */
  imageFocus?: { x: number; y: number };
  wikiUrl?: string;
  sitelinks: number;
}

export interface GraphEdge {
  source: string;
  target: string;
  type: EdgeType;
  startYear?: number;
  endYear?: number;
  sharedChildren?: Child[];
  note?: string;
}

export interface ImageReview {
  status: "approved" | "rejected";
  /** Crop focus, 0..1 (0 = left/top, 1 = right/bottom). */
  x?: number;
  y?: number;
}
export type ImageReviews = Record<string, ImageReview>;

export const DEFAULT_FOCUS = { x: 0.5, y: 0.12 };

export interface GraphFile {
  meta: { generatedAt: string; nodeCount: number; edgeCount: number; mock?: boolean };
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export const EDGE_STYLE: Record<EdgeType, { color: string; label: string; dash?: number[] }> = {
  spouse: { color: "#22c55e", label: "Married" },
  ex_spouse: { color: "#ef4444", label: "Ex-spouse", dash: [6, 4] },
  partner: { color: "#fb923c", label: "Partner" },
  ex_partner: { color: "#fdba74", label: "Ex-partner", dash: [2, 3] },
  parent_child: { color: "#60a5fa", label: "Parent → child" },
};
