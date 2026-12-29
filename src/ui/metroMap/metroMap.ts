import type {
  Condition,
  Location,
  PipelineGraph,
  PipelineNode,
  PipelineSubworkflow
} from "@shared/pipelineGraph";
import { rankConditions } from "./conditions";

/** A station of the metro map. */
export interface Station {
  id: string;
  name: string;
  kind: PipelineNode["kind"];
  condition?: string;
  /** Whether it has source code that can be shown. */
  hasCode: boolean;
  file_ref: string;
}

/** A subworkflow of the metro map, by the path of the calls that contain it. */
export interface MapSubworkflow {
  /** The ids of the stations that it contains, including nested ones. */
  nodes: string[];
  label: string;
  condition?: string;
  hasCode: boolean;
  file_ref: string;
}

/** The input of MetroFlow. */
export interface MetroMap {
  nodes: Station[];
  edges: { A: string; B: string; condition?: string }[];
  subworkflows: Record<string, MapSubworkflow>;
  /** Every condition, the ones that get the main colors first. */
  conditions: string[];
}

/** Where the code and the conditions of a station or subworkflow are. */
export interface Source {
  definition?: Location;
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
    sources.set(key, { definition: item.definition, conditions });
    return {
      condition: combineConditions(conditions),
      hasCode: item.definition !== undefined,
      file_ref: item.definition ? fileName(item.definition.uri) : ""
    };
  };

  const subworkflows: Record<string, MapSubworkflow> = {};
  for (const s of graph.subworkflows) {
    const chain = ancestors(s.parent);
    const path = pathOf([...chain, s]);
    subworkflows[path] = {
      nodes: [],
      label: lastSegment(s.name),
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

  // a line has the condition of the station that it leaves
  const conditions = new Map(nodes.map((n) => [n.id, n.condition]));
  const edges = graph.edges.map(({ source, target }) => ({
    A: source,
    B: target,
    condition: conditions.get(source)
  }));
  const map = { nodes, edges, subworkflows };
  return { map: { ...map, conditions: rankConditions(map) }, sources };
}

export function conditionText(condition: Condition): string {
  return condition.negated ? `!(${condition.text})` : condition.text;
}

function combineConditions(conditions: Condition[]): string | undefined {
  const texts = [...new Set(conditions.map(conditionText))];
  return texts.length > 1
    ? texts.map((text) => `(${text})`).join(" && ")
    : texts[0];
}

const lastSegment = (name: string) => name.slice(name.lastIndexOf(":") + 1);

/** The end of a path, e.g. `star/align/main.nf`. */
function fileName(uri: string): string {
  return `(${decodeURIComponent(uri).split("/").slice(-3).join("/")})`;
}
