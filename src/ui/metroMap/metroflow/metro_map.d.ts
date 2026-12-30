import type { Layout, LayoutEdge, LayoutNode } from "../layout";
import type { SavedLayout } from "@shared/pipelineGraph";
import type { MetroMap } from "../metroMap";

export interface MetroflowOptions {
  container: string | HTMLElement;
  layout: (nodes: LayoutNode[], edges: LayoutEdge[]) => Layout;
  /** The subworkflows that are collapsed when there is no saved layout. */
  collapsed: string[];
  groupMargin: number;
  /** What was last given to `host.saveLayout`. */
  savedLayout: SavedLayout | null;
  theme?: Partial<Record<"background" | "text" | "fontFamily", string>>;
  /** Keep the zoom and pan of the map that this one replaces. */
  keepView?: boolean;
  export?: { pngScales?: number[]; copy?: boolean };
  host: {
    saveFile(filename: string, blob: Blob): void;
    saveLayout(layout: SavedLayout | null): void;
    reload(): void;
    /** Open the code or a condition of a station or subworkflow. */
    openSource(id: string, options: { onlyConditions: boolean }): void;
  };
}

export function renderMetroflow(map: MetroMap, options: MetroflowOptions): void;
