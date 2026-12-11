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
