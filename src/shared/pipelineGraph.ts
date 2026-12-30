/**
 * The response of the `nextflow.server.previewPipeline` command of the
 * language server, and the messages between the metro map and the extension.
 */

/** A range of a file, as defined by the Language Server Protocol. */
export interface Location {
  uri: string;
  range: {
    start: { line: number; character: number };
    end: { line: number; character: number };
  };
}

/** A condition of a branch that contains a call. */
export interface Condition {
  text: string;
  /** Whether the call is in the else branch. */
  negated: boolean;
  location?: Location;
}

export interface PipelineNode {
  id: string;
  /** `workflow` is a workflow call that can't be expanded. */
  kind: "process" | "input" | "output" | "workflow";
  /** The fully qualified name of a call, or the name of an input or output. */
  name: string;
  /** The id of the subworkflow that contains the node. */
  parent?: string;
  definition?: Location;
  call?: Location;
  /** The conditions in the workflow that calls it, outermost first. */
  conditions?: Condition[];
}

export interface PipelineSubworkflow {
  id: string;
  name: string;
  parent?: string;
  definition?: Location;
  call?: Location;
  conditions: Condition[];
}

export interface PipelineGraph {
  nodes: PipelineNode[];
  edges: { source: string; target: string }[];
  subworkflows: PipelineSubworkflow[];
  scripts: { uri: string; errors: boolean }[];
}

/** The routes that a pipeline names in `assets/metro_map.yml`. */
export interface RoutesConfig {
  /** Where routes start, if they don't have their own start. */
  from?: string;
  routes: {
    name: string;
    color?: string;
    /** The processes and subworkflows that it passes, in order. */
    through: string[];
    from?: string;
  }[];
}

/** What the metro map shows. */
export interface MetroMapData {
  graph: PipelineGraph;
  /** Null if the pipeline doesn't name its routes. */
  routes: RoutesConfig | null;
}

/** What the user changed in a metro map. */
export interface SavedLayout {
  /** The stations that were moved, by id. */
  positions: Record<string, { x: number; y: number }>;
  /** The paths of the subworkflows that are expanded. */
  expanded: string[];
}

/** What the metro map asks of the extension. */
export type MetroMapRequest =
  | { type: "open"; location: Location }
  | { type: "saveLayout"; layout: SavedLayout | null }
  | { type: "saveFile"; filename: string; data: string }
  /** What is wrong with the routes of the pipeline, each time it is shown. */
  | { type: "routeWarnings"; warnings: string[] };

/** What the extension sends to the metro map. */
export type MetroMapEvent = { type: "update"; data: MetroMapData };
