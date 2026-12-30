// Run with: npm run test:metro-map

import assert from "node:assert/strict";
import { test } from "node:test";

import type { PipelineGraph } from "@shared/pipelineGraph";
import { getFacts, mergeFacts } from "./facts";
import { assignLanes, type LaneLine } from "./lanes";
import { createLayout, findShortcuts } from "./layout";
import { buildMetroMap, conditionText } from "./metroMap";
import { findNamedRoutes } from "./namedRoutes";
import { assignColors, findRoutes } from "./routes";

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

test("include the conditions of the calls that contain a call", () => {
  const { map, sources } = buildMetroMap(GRAPH);
  const conditions = (id: string) =>
    map.nodes.find((n) => n.id === id)?.conditions.map(conditionText);
  assert.deepEqual(conditions("PREPARE"), []);
  assert.deepEqual(conditions("ALIGN:STAR"), ["!(params.a)", "x"]);
  assert.deepEqual(conditions("ALIGN:STAR#2"), ["params.a"]);
  assert.equal(sources.get("ALIGN:STAR")?.conditions.length, 2);
});

/** The facts of a condition, or of its else branch if it starts with "else ". */
const facts = (text: string) =>
  getFacts([
    { text: text.replace(/^else /, ""), negated: text.startsWith("else ") }
  ]);

test("tell when conditions contradict each other", () => {
  const canHold = (a: string, b: string) =>
    mergeFacts(facts(a)!, facts(b)!) !== null;
  for (const [a, b] of [
    ["a", "else a"],
    ["a", "!a"],
    ["a && b", "else b"],
    ["f(a) || b", "else f(a) || b"],
    ["p.x == 'a'", 'p.x == "b"'],
    ["p.x == 'a'", "else p.x == 'a'"],
    ["p.x == 'a'", "p.x != 'a'"],
    ["!s && (p.x == 'a' || p.x == 'b')", "!s && p.x == 'c'"],
    ["p.x in ['a', 'b']", "else p.x in ['a', 'b', 'c']"]
  ]) {
    assert.ok(!canHold(a, b), `${a} and ${b}`);
    assert.ok(!canHold(b, a), `${b} and ${a}`);
  }
  for (const [a, b] of [
    ["a", "b"],
    ["a || b", "!a"],
    ["else a && b", "a"],
    ["a && b || c", "!a"],
    ["p.x == 'a'", "p.y == 'b'"],
    ["p.x in ['a', 'b']", "p.x in ['b', 'c']"],
    ["p.x != 'a'", "p.x != 'b'"],
    ["p.x != 'a' || p.x != 'b'", "p.x == 'a'"],
    ["'a' in tools", "'b' in tools"],
    ["p.x == a", "p.x == b"],
    ["!p.x == 'a'", "p.x == 'a'"]
  ]) {
    assert.ok(canHold(a, b), `${a} and ${b}`);
  }
});

test("find the main routes, without stations that exclude each other", () => {
  const found = (lines: ReturnType<typeof edges>, conditions = {}) =>
    findRoutes(lines, 8, (id) => {
      const text = (conditions as Record<string, string>)[id];
      return text ? facts(text) : new Map();
    }).map((route) => route.map((e) => e.A + e.B).join(" "));
  // the main route ends where the most stations lead, even if it is shorter
  assert.deepEqual(found(edges("AZ", "BZ", "CZ", "DZ", "EF", "FG")), [
    "AZ",
    "EF FG",
    "BZ",
    "CZ",
    "DZ"
  ]);
  const lines = edges("AB", "BC", "XC", "CD", "DE");
  assert.deepEqual(found(lines), ["AB BC CD DE", "XC"]);
  assert.deepEqual(found(lines, { A: "p == 'a'", D: "p == 'd'" }), [
    "BC CD DE",
    "AB",
    "XC"
  ]);
  // a route can go through a cycle
  assert.equal(
    found(edges("AB", "BA", "BC"))
      .flat()
      .join(" "),
    "AB BA BC"
  );
});

test("keep the color of a route that changes a little", () => {
  const route = (...connections: string[]) => [{ connections }];
  const previous = new Map<string, number>();
  assert.deepEqual(
    assignColors([route("a", "b"), route("c")], previous),
    [0, 1]
  );
  assert.deepEqual(
    assignColors([route("d"), route("c", "e"), route("a", "b")], previous),
    [2, 1, 0]
  );
  assert.equal(previous.get("e"), 1);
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

const lane = (
  route: number,
  [x1, y1]: number[],
  [x2, y2]: number[],
  elbow: number | null = x2 - 40
): LaneLine => ({
  route,
  source: { x: x1, y: y1 },
  target: { x: x2, y: y2 },
  elbow
});

test("a line on its own is not moved", () => {
  const none = { start: 0, turn: 0, end: 0 };
  assert.deepEqual(
    assignLanes([
      lane(0, [0, 0], [100, 50]),
      lane(0, [100, 50], [200, 50]),
      lane(1, [0, 200], [100, 300])
    ]),
    [none, none, none]
  );
});

test("routes between the same stations are side by side", () => {
  const [a, b] = assignLanes([
    lane(0, [0, 0], [100, 100]),
    lane(1, [0, 0], [100, 100])
  ]);
  assert.equal(Math.abs(a.start - b.start), 7);
  assert.equal(Math.abs(a.turn - b.turn), 7);
  assert.equal(Math.abs(a.end - b.end), 7);
  // they don't cross: the one that leaves on top turns down last
  assert.equal(a.start < b.start, a.turn > b.turn);
  assert.equal(a.end < b.end, a.turn > b.turn);
});

test("a route that turns up is above one that turns down", () => {
  const [down, up] = assignLanes([
    lane(0, [0, 0], [100, 100]),
    lane(1, [0, 0], [100, -100])
  ]);
  assert.ok(up.start < down.start);
});

test("a route keeps its lane through the stations of a row", () => {
  const [a, b] = assignLanes([
    lane(0, [0, 0], [100, 0]),
    lane(0, [100, 0], [200, 0]),
    lane(1, [100, 0], [200, 100])
  ]);
  assert.notEqual(a.end, 0);
  assert.equal(a.end, b.start);
});

test("lanes stay within the shape of a station", () => {
  const starts = assignLanes(
    [...Array(8).keys()].map((i) => lane(i, [0, 0], [100, 50 * (i + 1)]))
  ).map(({ start }) => start);
  assert.equal(new Set(starts).size, 8);
  assert.ok(Math.max(...starts.map(Math.abs)) <= 7);
});

/**
 * GENOME leads to both aligners, which are for different values of a
 * parameter. READS has a side branch, QC, and so does STAR, STATS.
 */
const ROUTED = buildMetroMap({
  nodes: (
    [
      ["GENOME"],
      ["READS"],
      ["QC"],
      ["ALIGN:STAR", "p.aligner == 'star'"],
      ["ALIGN:BWA", "p.aligner == 'bwa'"],
      ["STATS"],
      ["COUNT:SORT"],
      ["REPORT"],
      ["OTHER:SORT"]
    ] as [string, string?][]
  ).map(([id, text]) => ({
    id,
    name: id,
    kind: "process",
    parent: id.includes(":") ? id.split(":")[0] : undefined,
    conditions: text ? [{ text, negated: false }] : []
  })),
  edges: [
    ["GENOME", "ALIGN:STAR"],
    ["GENOME", "ALIGN:BWA"],
    ["READS", "QC"],
    ["READS", "ALIGN:STAR"],
    ["READS", "ALIGN:BWA"],
    ["ALIGN:STAR", "STATS"],
    ["ALIGN:STAR", "COUNT:SORT"],
    ["ALIGN:BWA", "COUNT:SORT"],
    ["COUNT:SORT", "REPORT"]
  ].map(([source, target]) => ({ source, target })),
  subworkflows: ["ALIGN", "COUNT", "OTHER"].map((id) => ({
    id,
    name: id,
    conditions: []
  })),
  scripts: []
}).map;

const findNamed = (through: string[], from?: string) => {
  const { routes, warnings } = findNamedRoutes(
    { from, routes: [{ name: "R", through }] },
    ROUTED
  );
  return { connections: [...routes[0].connections], warnings };
};

test("find a named route from a few of its steps", () => {
  // with its branches, but without the steps that exclude it
  assert.deepEqual(findNamed(["STAR", "COUNT"], "READS"), {
    connections: [
      "READS__ALIGN:STAR",
      "ALIGN:STAR__STATS",
      "ALIGN:STAR__COUNT:SORT",
      "COUNT:SORT__REPORT"
    ],
    warnings: []
  });
  // without a start, it has everything that leads to its first step
  assert.ok(findNamed(["BWA"]).connections.includes("GENOME__ALIGN:BWA"));
  // both aligners lead to a step that doesn't tell which one it is
  assert.equal(findNamed(["COUNT"], "READS").connections.length, 5);
});

test("tell why a named route can't be found", () => {
  for (const [through, warning] of [
    [["NONE"], "R: there is no process or subworkflow NONE"],
    [["SORT"], "R: SORT can be COUNT:SORT or OTHER:SORT"],
    [["COUNT", "STAR"], "R: STAR does not follow COUNT"],
    [["STAR", "BWA"], "R: the conditions of its steps contradict each other"]
  ] as [string[], string][]) {
    assert.deepEqual(findNamed(through), {
      connections: [],
      warnings: [warning]
    });
  }
});

test("the branches of a route share a lane", () => {
  const [a, b, c] = assignLanes([
    lane(0, [0, 0], [100, 100]),
    lane(0, [0, 0], [100, 200]),
    lane(1, [0, 0], [100, 200])
  ]);
  assert.equal(a.turn, b.turn);
  assert.notEqual(b.turn, c.turn);
});
