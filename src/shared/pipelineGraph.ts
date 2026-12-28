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

/** What the metro map asks of the extension. */
export type MetroMapRequest =
  | { type: "open"; location: Location }
  | { type: "getCode"; requestId: number; location: Location }
  | { type: "storage"; key: string; value: string | null }
  | { type: "saveFile"; filename: string; data: string }
  | { type: "toggleFullscreen" }
  | { type: "notify"; message: string };

/** What the extension sends to the metro map. */
export type MetroMapEvent =
  | { type: "update"; graph: PipelineGraph }
  | { type: "code"; requestId: number; code: string };
