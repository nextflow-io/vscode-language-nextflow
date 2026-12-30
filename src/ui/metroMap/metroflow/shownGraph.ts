import type { Condition } from "@shared/pipelineGraph";
import { NO_OFFSETS, type Offsets } from "../lanes";
import type { LayoutEdge, LayoutNode } from "../layout";
import {
  connectionId,
  type MapSubworkflow,
  type MetroMap,
  type Station
} from "../metroMap";

export interface Point {
  x: number;
  y: number;
}

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** What is drawn as a station: a node of the workflow, or a collapsed subworkflow. */
export interface MapNode extends Point, LayoutNode {
  kind?: Station["kind"];
  conditions: Condition[];
  /** Set for a collapsed subworkflow. */
  collapsed?: { path: string; color: string };
}

export interface MapEdge extends LayoutEdge {
  /** The connections between nodes of the workflow that it stands for. */
  connections: string[];
  /** The index of its route, or none. For a main one, also that of its color. */
  route?: number;
  /** Whether it only bypasses a longer route, which makes it thin. */
  shortcut: boolean;
  /** Where the line turns, null if it has no room to turn before its end. */
  elbow: number | null;
  /** Puts it next to the lines of other routes. */
  offsets: Offsets;
}

/** An expanded subworkflow, drawn as a box around its stations. */
export interface Subworkflow extends MapSubworkflow {
  /** Its path. */
  id: string;
  color: string;
}

/** The part of a map that is shown, given which subworkflows are collapsed. */
export interface ShownGraph {
  nodes: MapNode[];
  nodesById: Map<string, MapNode>;
  edges: MapEdge[];
  /** Outermost first. */
  subworkflows: Subworkflow[];
}

export function getDepth(path: string): number {
  return path.split(".").length;
}

export function hasCollapsedAncestor(
  path: string,
  collapsed: Set<string>
): boolean {
  const parts = path.split(".");
  return parts.some(
    (_, i) => i > 0 && collapsed.has(parts.slice(0, i).join("."))
  );
}

/** Find what is shown of a map. The nodes are not placed yet. */
export function getShownGraph(
  map: MetroMap,
  colors: Map<string, string>,
  collapsed: Set<string>
): ShownGraph {
  const subworkflows = Object.entries(map.subworkflows)
    .map(
      ([id, subworkflow]): Subworkflow => ({
        ...subworkflow,
        id,
        color: colors.get(id)!
      })
    )
    .sort((a, b) => getDepth(a.id) - getDepth(b.id));
  // the subworkflows that contain each node, outermost first
  const groupsOf = new Map<string, Subworkflow[]>(
    map.nodes.map((n) => [n.id, []])
  );
  subworkflows.forEach((sw) =>
    sw.nodes.forEach((id) => groupsOf.get(id)!.push(sw))
  );

  // each node, or the outermost collapsed subworkflow that contains it
  const nodesById = new Map<string, MapNode>();
  const shownAs = new Map<string, string>();
  for (const node of map.nodes) {
    const groups = groupsOf.get(node.id)!;
    const index = groups.findIndex((sw) => collapsed.has(sw.id));
    const sw = index >= 0 ? groups[index] : undefined;
    const id = sw ? `collapsed-${sw.id}` : node.id;
    shownAs.set(node.id, id);
    if (nodesById.has(id)) continue;
    nodesById.set(
      id,
      sw
        ? {
            id,
            label: sw.label,
            conditions: sw.conditions,
            collapsed: { path: sw.id, color: sw.color },
            groups: groups.slice(0, index).map((g) => g.id),
            x: 0,
            y: 0
          }
        : {
            id,
            label: node.name,
            kind: node.kind,
            conditions: node.conditions,
            groups: groups.map((g) => g.id),
            x: 0,
            y: 0
          }
    );
  }

  const edges = new Map<string, MapEdge>();
  for (const edge of map.edges) {
    const A = shownAs.get(edge.A)!;
    const B = shownAs.get(edge.B)!;
    const uid = `${A}__${B}`;
    if (A === B) continue;
    const connection = connectionId(edge);
    const line = edges.get(uid);
    if (line) {
      line.connections.push(connection);
      continue;
    }
    edges.set(uid, {
      A,
      B,
      connections: [connection],
      shortcut: false,
      elbow: null,
      offsets: NO_OFFSETS
    });
  }

  const nodes = [...nodesById.values()];
  return {
    nodes,
    nodesById,
    edges: [...edges.values()],
    subworkflows: subworkflows.filter((sw) =>
      nodes.some((n) => n.groups.includes(sw.id))
    )
  };
}
