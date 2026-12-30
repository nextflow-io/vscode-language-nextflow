export interface LanePoint {
  x: number;
  y: number;
}

/** A line of a route: horizontal, vertical at the elbow, then horizontal. */
export interface LaneLine {
  route: number;
  source: LanePoint;
  target: LanePoint;
  /** Null if the line arrives vertically at its target. */
  elbow: number | null;
}

/** How far each part of a line is from where it would be on its own. */
export interface Offsets {
  /** Of the part that leaves the source, downwards. */
  start: number;
  /** Of the vertical part, to the right. */
  turn: number;
  /** Of the part that arrives at the target, downwards. */
  end: number;
}

export const NO_OFFSETS: Offsets = { start: 0, turn: 0, end: 0 };

/** Between the centres of two lanes: the width of a line, and a small gap. */
const LANE_SPACING = 7;

/** The most room for lanes, so that lines end within the shape of a station. */
const MAX_ROW_SPREAD = 14;

/** The same for vertical parts, so that they stay in the gap between columns. */
const MAX_COLUMN_SPREAD = 24;

/** The horizontal part of a line, or several of a route that are joined. */
interface Run {
  route: number;
  from: number;
  to: number;
  /** Below 0 if the lines turn up at their ends, above 0 if they turn down. */
  lean: number;
  apply: ((offset: number) => void)[];
}

/**
 * Put the lines of different routes side by side where they would be on top of
 * each other. A route keeps its lane as long as it stays in the same row.
 */
export function assignLanes(lines: LaneLine[]): Offsets[] {
  const offsets = lines.map(() => ({ ...NO_OFFSETS }));
  assignRows(lines, offsets);
  assignColumns(lines, offsets);
  return offsets;
}

function assignRows(lines: LaneLine[], offsets: Offsets[]) {
  const rows = new Map<number, Run[]>();
  lines.forEach(({ route, source, target, elbow }, i) => {
    const dy = target.y - source.y;
    const add = (
      y: number,
      a: number,
      b: number,
      lean: number,
      apply: Run["apply"][number]
    ) => {
      if (a === b) return;
      const [from, to] = a < b ? [a, b] : [b, a];
      push(rows, Math.round(y), { route, from, to, lean, apply: [apply] });
    };
    if (dy === 0) {
      add(source.y, source.x, target.x, 0, (offset) => {
        offsets[i].start = offsets[i].end = offset;
      });
      return;
    }
    const lean = Math.sign(dy);
    add(source.y, source.x, elbow ?? target.x, lean, (offset) => {
      offsets[i].start = offset;
    });
    if (elbow !== null) {
      add(target.y, elbow, target.x, -lean, (offset) => {
        offsets[i].end = offset;
      });
    }
  });

  for (const row of rows.values()) {
    for (const group of groupOverlapping(joinRuns(row))) {
      // each run takes the first lane that is free, from left to right
      const lanes: Run[][] = [];
      for (const run of group) {
        const free = lanes.find((lane) => lane.at(-1)!.to <= run.from);
        if (free) free.push(run);
        else lanes.push([run]);
      }
      // lines that turn up are above those that turn down, to not cross them
      const lean = (lane: Run[]) =>
        lane.reduce((sum, run) => sum + run.lean, 0) / lane.length;
      lanes.sort((a, b) => lean(a) - lean(b) || a[0].route - b[0].route);
      const spacing = laneSpacing(lanes.length, MAX_ROW_SPREAD);
      lanes.forEach((lane, index) => {
        const offset = (index - (lanes.length - 1) / 2) * spacing;
        lane.forEach((run) => run.apply.forEach((apply) => apply(offset)));
      });
    }
  }
}

/** Join the runs of a route that follow each other, e.g. through a station. */
function joinRuns(runs: Run[]): Run[] {
  const joined: Run[] = [];
  const last = new Map<number, Run>();
  for (const run of [...runs].sort((a, b) => a.from - b.from)) {
    const previous = last.get(run.route);
    if (previous && run.from <= previous.to) {
      previous.to = Math.max(previous.to, run.to);
      previous.lean += run.lean;
      previous.apply.push(...run.apply);
    } else {
      joined.push(run);
      last.set(run.route, run);
    }
  }
  return joined;
}

/** The vertical parts of a route in a column, once their ends are in lanes. */
interface Turn {
  route: number;
  /** The lines that it consists of, by index. */
  lines: number[];
  /** Where it comes from on the left, and goes to on the right. */
  start: number;
  end: number;
  from: number;
  to: number;
}

function assignColumns(lines: LaneLine[], offsets: Offsets[]) {
  const columns = new Map<number, Turn[]>();
  lines.forEach(({ route, source, target, elbow }, index) => {
    if (elbow === null || source.y === target.y) return;
    const start = source.y + offsets[index].start;
    const end = target.y + offsets[index].end;
    push(columns, Math.round(elbow), {
      route,
      lines: [index],
      start,
      end,
      from: Math.min(start, end),
      to: Math.max(start, end)
    });
  });
  for (const column of columns.values()) {
    for (const group of groupOverlapping(column)) {
      const order = orderTurns(joinTurns(group));
      const spacing = laneSpacing(order.length, MAX_COLUMN_SPREAD);
      // the last lane is the closest to the stations, the others are before it
      order.forEach((turn, i) => {
        for (const line of turn.lines) {
          offsets[line].turn = (i - order.length + 1) * spacing;
        }
      });
    }
  }
}

/** Join the branches of each route, which share a lane. */
function joinTurns(turns: Turn[]): Turn[] {
  const byRoute = new Map<number, Turn[]>();
  turns.forEach((turn) => push(byRoute, turn.route, turn));
  const mean = (values: number[]) =>
    values.reduce((a, b) => a + b, 0) / values.length;
  return [...byRoute].map(([route, branches]) => ({
    route,
    lines: branches.flatMap((t) => t.lines),
    start: mean(branches.map((t) => t.start)),
    end: mean(branches.map((t) => t.end)),
    from: Math.min(...branches.map((t) => t.from)),
    to: Math.max(...branches.map((t) => t.to))
  }));
}

/** Order vertical parts from left to right, so that few lines cross. */
function orderTurns(turns: Turn[]): Turn[] {
  const within = (y: number, turn: Turn) => y > turn.from && y < turn.to;
  const crossings = (left: Turn, right: Turn) =>
    Number(within(right.start, left)) + Number(within(left.end, right));
  const order: Turn[] = [];
  for (const turn of [...turns].sort((a, b) => a.route - b.route)) {
    // insert each one where it crosses the fewest of the others
    let best = 0;
    let fewest = Infinity;
    for (let i = 0; i <= order.length; i++) {
      const count = order.reduce(
        (sum, other, j) =>
          sum + (j < i ? crossings(other, turn) : crossings(turn, other)),
        0
      );
      if (count < fewest) {
        fewest = count;
        best = i;
      }
    }
    order.splice(best, 0, turn);
  }
  return order;
}

/** Split ranges into groups that don't overlap. Ranges are sorted by start. */
function groupOverlapping<T extends { from: number; to: number }>(
  ranges: T[]
): T[][] {
  const groups: T[][] = [];
  let end = -Infinity;
  for (const range of [...ranges].sort((a, b) => a.from - b.from)) {
    if (range.from < end) groups.at(-1)!.push(range);
    else groups.push([range]);
    end = Math.max(end, range.to);
  }
  return groups;
}

/** Lanes get closer, and overlap in part, if there are too many of them. */
function laneSpacing(count: number, spread: number): number {
  return count > 1 ? Math.min(LANE_SPACING, spread / (count - 1)) : 0;
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const values = map.get(key);
  if (values) values.push(value);
  else map.set(key, [value]);
}
