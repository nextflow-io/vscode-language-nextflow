// Run with: npm run test:metro-map

import assert from "node:assert/strict";
import { test } from "node:test";

import type { PipelineGraph } from "@shared/pipelineGraph";
import { createLayout, findShortcuts } from "./layout";
import { buildMetroMap, defaultCollapsed } from "./metroMap";

const location = (uri: string, line: number) => ({
  uri,
  range: { start: { line, character: 0 }, end: { line, character: 10 } }
});

/** PREPARE and ALIGN, which is called in two branches and calls SORT. */
const GRAPH: PipelineGraph = {
  nodes: [
    { id: "params.reads", kind: "input", name: "reads" },
    ...["PREPARE", "ALIGN:STAR", "ALIGN:SORT:SAMTOOLS", "ALIGN:STAR#2"].map(
      (id) => ({
        id,
        kind: "process" as const,
        name: id.replace("#2", ""),
        parent: {
          "ALIGN:STAR": "ALIGN",
          "ALIGN:SORT:SAMTOOLS": "ALIGN:SORT",
          "ALIGN:STAR#2": "ALIGN#2"
        }[id],
        definition: location("file:///p/modules/star/main.nf", 3),
        conditions:
          id === "ALIGN:STAR"
            ? [{ text: "x", negated: false, location: location("a.nf", 1) }]
            : []
      })
    )
  ],
  edges: [
    { source: "params.reads", target: "PREPARE" },
    { source: "PREPARE", target: "ALIGN:STAR" },
    { source: "ALIGN:STAR", target: "ALIGN:SORT:SAMTOOLS" }
  ],
  subworkflows: [
    { id: "ALIGN", name: "ALIGN", negated: true },
    { id: "ALIGN:SORT", name: "ALIGN:SORT", parent: "ALIGN" },
    { id: "ALIGN#2", name: "ALIGN", negated: false },
    { id: "EMPTY", name: "EMPTY" }
  ].map(({ negated, ...s }) => ({
    ...s,
    conditions: negated === undefined ? [] : [{ text: "params.a", negated }]
  })),
  scripts: []
};

test("identify subworkflows by the path of their calls", () => {
  const { map } = buildMetroMap(GRAPH);
  assert.deepEqual(
    Object.entries(map.subworkflows).map(([k, s]) => [k, s.label, s.nodes]),
    [
      ["ALIGN", "ALIGN", ["ALIGN:STAR", "ALIGN:SORT:SAMTOOLS"]],
      ["ALIGN.SORT", "SORT", ["ALIGN:SORT:SAMTOOLS"]],
      ["ALIGN#2", "ALIGN", ["ALIGN:STAR#2"]]
    ]
  );
});

test("combine the conditions of a call and of the calls that contain it", () => {
  const { map, sources } = buildMetroMap(GRAPH);
  const condition = (id: string) =>
    map.nodes.find((n) => n.id === id)?.condition;
  assert.equal(condition("PREPARE"), undefined);
  assert.equal(condition("ALIGN:STAR"), "(!(params.a)) && (x)");
  assert.equal(condition("ALIGN:STAR#2"), "params.a");
  assert.equal(sources.get("ALIGN:STAR")?.conditions.length, 2);
  // a line has the condition of the station that it leaves
  assert.equal(map.edges[2].condition, "(!(params.a)) && (x)");
});

test("show the code only of what has a definition", () => {
  const { map } = buildMetroMap(GRAPH);
  assert.equal(map.nodes[0].hasCode, false);
  assert.equal(map.nodes[1].hasCode, true);
  assert.equal(map.nodes[1].file_ref, "(modules/star/main.nf)");
});

test("open the largest subworkflows first, up to the limit", () => {
  const { map } = buildMetroMap(GRAPH);
  const collapsed = (limit: number) => defaultCollapsed(map, limit).sort();
  assert.deepEqual(collapsed(10), []);
  // reads, PREPARE, ALIGN and the contents of ALIGN#2
  assert.deepEqual(collapsed(4), ["ALIGN", "ALIGN.SORT"]);
  assert.deepEqual(collapsed(3), ["ALIGN", "ALIGN#2", "ALIGN.SORT"]);
});

test("do not confuse subworkflows whose names start the same", () => {
  const nodes = ["A", "B", "C", "D"].map((id) => ({ id }));
  const map = {
    nodes,
    edges: [],
    subworkflows: {
      ALIGN: { nodes: ["A", "B"] },
      ALIGN2: { nodes: ["C", "D"] }
    }
  } as unknown as Parameters<typeof defaultCollapsed>[0];
  // opening one of them shows 3 stations
  assert.deepEqual(defaultCollapsed(map, 3), ["ALIGN2"]);
});

const edges = (...names: string[]) =>
  names.map((name) => ({ A: name[0], B: name[1] }));
const names = (found: Set<{ A: string; B: string }>) =>
  [...found].map((e) => e.A + e.B).sort();

test("find the edges that bypass a longer route", () => {
  assert.deepEqual(names(findShortcuts(edges("AB", "BC", "AC"))), ["AC"]);
  assert.deepEqual(names(findShortcuts(edges("AD", "AB", "BC", "CD", "BD"))), [
    "AD",
    "BD"
  ]);
  assert.deepEqual(names(findShortcuts(edges("AB", "AC", "BD", "CD"))), []);
});

test("keep every node of a cycle connected", () => {
  // collapsed subworkflows can depend on each other
  assert.deepEqual(names(findShortcuts(edges("AB", "BA", "BC"))), []);
});

test("lay out stations from left to right without overlaps", async () => {
  const layout = await createLayout();
  const nodes = ["A", "B", "C", "D"].map((id) => ({
    id,
    label: `PROCESS_${id}`,
    groups: id === "B" || id === "C" ? ["SUB"] : []
  }));
  const input = edges("AB", "AC", "BD", "CD", "AD");
  const { positions, shortcuts } = layout(nodes, input);
  const [a, b, c, d] = nodes.map((n) => positions.get(n.id)!);
  assert.ok(a.x < b.x && b.x === c.x && c.x < d.x);
  assert.ok(Math.abs(b.y - c.y) >= 50);
  assert.deepEqual([...shortcuts], [input[4]]);
});
