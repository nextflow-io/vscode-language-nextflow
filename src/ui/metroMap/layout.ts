import { Graphviz } from "@hpcc-js/wasm-graphviz";

export interface LayoutNode {
  id: string;
  label: string;
  /** The paths of the subworkflows that contain it, outermost first. */
  groups: string[];
}

export interface LayoutEdge {
  A: string;
  B: string;
}

export interface Layout {
  /** The centre of each station, in pixels. */
  positions: Map<string, { x: number; y: number }>;
  /**
   * The edges that only bypass a longer route, e.g. A -> C when there is also
   * A -> B -> C.
   */
  shortcuts: Set<LayoutEdge>;
}

/**
 * How MetroFlow draws a station, in pixels: a circle with its name centered
 * below it, at its default text size.
 */
const STATION = {
  /** Above the centre of the station: its radius and stroke. */
  top: 17,
  /** Below the centre of the station: down to the bottom of its name. */
  bottom: 36,
  /** The width of a station without its name. */
  width: 64,
  /** The average width of a character of a name (names are mostly capitals). */
  charWidth: 8
};

/** Space between two stations of the same column, and between columns. */
const NODE_SEP = 24;
const RANK_SEP = 56;

/** Space around the stations of a subworkflow, and the size of its title. */
export const GROUP_MARGIN = 24;
const GROUP_TITLE_SIZE = 16;

/**
 * Stations are put on a grid, so that the lines between stations that are
 * nearly aligned are straight.
 */
const GRID = 25;

/** How much dot favours straight lines between stations on a single line. */
const STRAIGHT_WEIGHT = 8;

/** Graphviz takes the sizes of nodes in inches. */
const inches = (pixels: number) => (pixels / 72).toFixed(3);

/**
 * Create a function that lays out a map from left to right with the dot engine
 * of Graphviz, compiled to WebAssembly.
 */
export async function createLayout() {
  const graphviz = await Graphviz.load();
  return (nodes: LayoutNode[], edges: LayoutEdge[]): Layout => {
    // A shortcut takes room in every column that it crosses, but doesn't
    // change the order of the stations. Large pipelines consist mostly of
    // shortcuts, and take minutes to lay out with them.
    const shortcuts = findShortcuts(edges);
    const dot = toDot(
      nodes,
      edges.filter((e) => !shortcuts.has(e))
    );
    const output = JSON.parse(graphviz.layout(dot, "json", "dot"));

    // The station is at the top of its node, its name below it
    const shift = (STATION.top + STATION.bottom) / 2 - STATION.top;
    const positions: Layout["positions"] = new Map();
    for (const object of output.objects ?? []) {
      const index = /^n(\d+)$/.exec(object.name)?.[1];
      if (index === undefined || typeof object.pos !== "string") {
        continue;
      }
      const [x, y] = object.pos.split(",").map(Number);
      const snap = (value: number) => Math.round(value / GRID) * GRID;
      // dot's y axis goes up
      positions.set(nodes[Number(index)].id, {
        x: snap(x),
        y: snap(-y - shift)
      });
    }
    return { positions, shortcuts };
  };
}

/** Find the edges that are not in the transitive reduction of the graph. */
export function findShortcuts<E extends LayoutEdge>(edges: E[]): Set<E> {
  const outgoing = new Map<string, E[]>();
  for (const edge of edges) {
    outgoing.set(edge.A, [...(outgoing.get(edge.A) ?? []), edge]);
  }

  // Order the nodes so that each one comes after those that it reaches.
  // Collapsed subworkflows can make cycles, and the edges that close them
  // are never shortcuts.
  const order = new Map<string, number>();
  const visiting = new Set<string>();
  const closing = new Set<E>();
  const visit = (id: string) => {
    visiting.add(id);
    for (const edge of outgoing.get(id) ?? []) {
      if (visiting.has(edge.B)) {
        closing.add(edge);
      } else if (!order.has(edge.B)) {
        visit(edge.B);
      }
    }
    visiting.delete(id);
    order.set(id, order.size);
  };
  for (const id of outgoing.keys()) {
    if (!order.has(id)) {
      visit(id);
    }
  }

  const shortcuts = new Set<E>();
  const reachable = new Map<string, Set<string>>();
  for (const id of order.keys()) {
    const result = new Set<string>();
    // closest nodes first, since a route to a node goes through closer ones
    const candidates = (outgoing.get(id) ?? [])
      .filter((edge) => !closing.has(edge))
      .sort((a, b) => order.get(b.B)! - order.get(a.B)!);
    for (const edge of candidates) {
      if (result.has(edge.B)) {
        shortcuts.add(edge);
      }
      result.add(edge.B);
      reachable.get(edge.B)!.forEach((other) => result.add(other));
    }
    reachable.set(id, result);
  }
  return shortcuts;
}

/** Nodes are named by their index, which avoids quoting. */
function toDot(nodes: LayoutNode[], edges: LayoutEdge[]): string {
  interface Group {
    lines: string[];
    children: Map<string, Group>;
  }
  const createGroup = (): Group => ({ lines: [], children: new Map() });
  const root = createGroup();
  const names = new Map<string, string>();
  nodes.forEach((node, i) => {
    names.set(node.id, `n${i}`);
    let group = root;
    for (const path of node.groups) {
      if (!group.children.has(path)) {
        group.children.set(path, createGroup());
      }
      group = group.children.get(path)!;
    }
    const width = Math.max(
      STATION.width,
      node.label.length * STATION.charWidth + 8
    );
    const height = STATION.top + STATION.bottom;
    group.lines.push(
      `n${i} [width=${inches(width)}, height=${inches(height)}];`
    );
  });

  let clusters = 0;
  const render = (group: Group): string[] => [
    ...group.lines,
    ...[...group.children].flatMap(([path, child]) => [
      `subgraph cluster_${clusters++} {`,
      `label=${JSON.stringify(path.slice(path.lastIndexOf(".") + 1))};`,
      ...render(child),
      "}"
    ])
  ];

  // a line that is the only one out of a station or into one is kept straight,
  // as the lines of a metro map
  const outs = new Map<string, number>();
  const ins = new Map<string, number>();
  for (const { A, B } of edges) {
    outs.set(A, (outs.get(A) ?? 0) + 1);
    ins.set(B, (ins.get(B) ?? 0) + 1);
  }
  return [
    "digraph {",
    // only the positions of the stations are used
    "splines=false;",
    "rankdir=LR;",
    "newrank=true;",
    `nodesep=${inches(NODE_SEP)};`,
    `ranksep=${inches(RANK_SEP)};`,
    'node [shape=box, fixedsize=true, label=""];',
    `graph [margin=${GROUP_MARGIN}, labeljust=l, fontsize=${GROUP_TITLE_SIZE}];`,
    ...render(root),
    ...edges.map(({ A, B }) => {
      const weight =
        outs.get(A) === 1 || ins.get(B) === 1 ? STRAIGHT_WEIGHT : 1;
      return `${names.get(A)} -> ${names.get(B)} [weight=${weight}];`;
    }),
    "}"
  ].join("\n");
}
