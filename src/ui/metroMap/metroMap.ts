import type {
  Condition,
  Location,
  PipelineGraph,
  PipelineNode,
  PipelineSubworkflow
} from "@shared/pipelineGraph";

/** A station of the metro map. */
export interface Station {
  id: string;
  name: string;
  /** Its name with those of the workflows that contain it. */
  qualifiedName: string;
  kind: PipelineNode["kind"];
  /** Including the conditions of the subworkflows that contain it. */
  conditions: Condition[];
}

/** A subworkflow of the metro map, by the path of the calls that contain it. */
export interface MapSubworkflow {
  /** The ids of the stations that it contains, including nested ones. */
  nodes: string[];
  label: string;
  qualifiedName: string;
  conditions: Condition[];
}

/** The input of MetroFlow. */
export interface MetroMap {
  nodes: Station[];
  edges: { A: string; B: string }[];
  subworkflows: Record<string, MapSubworkflow>;
}

/** Where a station or subworkflow is in the code. */
export interface Source {
  definition?: Location;
  call?: Location;
  /** Including the conditions of the subworkflows that contain it. */
  conditions: Condition[];
}

export interface MetroMapModel {
  map: MetroMap;
  /** By station id or subworkflow path. */
  sources: Map<string, Source>;
}

/**
 * Convert a pipeline graph into the input of MetroFlow, which identifies a
 * subworkflow by the path of the calls that contain it, e.g. `RNASEQ.ALIGN`.
 */
export function buildMetroMap(graph: PipelineGraph): MetroMapModel {
  const byId = new Map(graph.subworkflows.map((s) => [s.id, s]));

  /** The subworkflows that contain a call, outermost first. */
  const ancestors = (parent?: string): PipelineSubworkflow[] => {
    const subworkflow = parent !== undefined ? byId.get(parent) : undefined;
    return subworkflow ? [...ancestors(subworkflow.parent), subworkflow] : [];
  };
  const pathOf = (chain: PipelineSubworkflow[]) =>
    chain.map((s) => lastSegment(s.id)).join(".");

  const sources = new Map<string, Source>();
  const describe = (
    key: string,
    item: PipelineNode | PipelineSubworkflow,
    chain: PipelineSubworkflow[]
  ) => {
    const conditions = [...chain, item].flatMap((s) => s.conditions ?? []);
    sources.set(key, {
      definition: item.definition,
      call: item.call,
      conditions
    });
    return { conditions };
  };

  const subworkflows: Record<string, MapSubworkflow> = {};
  for (const s of graph.subworkflows) {
    const chain = ancestors(s.parent);
    const path = pathOf([...chain, s]);
    subworkflows[path] = {
      nodes: [],
      label: lastSegment(s.name),
      qualifiedName: s.name,
      ...describe(path, s, chain)
    };
  }

  const nodes = graph.nodes.map((node): Station => {
    const chain = ancestors(node.parent);
    chain.forEach((_, i) =>
      subworkflows[pathOf(chain.slice(0, i + 1))].nodes.push(node.id)
    );
    return {
      id: node.id,
      name: lastSegment(node.name),
      qualifiedName: node.name,
      kind: node.kind,
      ...describe(node.id, node, chain)
    };
  });

  // a subworkflow without processes has nothing to show
  for (const [path, subworkflow] of Object.entries(subworkflows)) {
    if (subworkflow.nodes.length === 0) {
      delete subworkflows[path];
    }
  }

  const edges = graph.edges.map(({ source, target }) => ({
    A: source,
    B: target
  }));
  return { map: { nodes, edges, subworkflows }, sources };
}

/** The id of a connection between two stations. */
export const connectionId = ({ A, B }: { A: string; B: string }) =>
  `${A}__${B}`;

export function conditionText(condition: Condition): string {
  return condition.negated ? `!(${condition.text})` : condition.text;
}

const lastSegment = (name: string) => name.slice(name.lastIndexOf(":") + 1);
