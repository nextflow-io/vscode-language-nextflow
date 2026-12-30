// Run with: npm run test:metro-map

import assert from "node:assert/strict";
import { test } from "node:test";

import type { PipelineGraph } from "@shared/pipelineGraph";
import { getFacts, mergeFacts } from "./facts";
import { createLayout, findShortcuts } from "./layout";
import { buildMetroMap, conditionText } from "./metroMap";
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
