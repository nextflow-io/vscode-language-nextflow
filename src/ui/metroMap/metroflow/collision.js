// Prevents nodes (and their labels) from overlapping, like a force field around each node.
//
// Each item is { id, x, y, box } where box = { left, right, top, bottom } is the area taken by
// the node and its label, relative to (x, y). Overlapping items are pushed apart along the axis
// where they overlap the least, which keeps the horizontal/vertical alignment of metro lines.
// Pinned items (e.g. the ones being dragged) never move, the others make room for them.
//
// Returns a Map id -> { dx, dy } with the displacement of every item that had to move.
export function resolveOverlaps(items, { pinned = new Set(), padding = 6, maxIterations = 50 } = {}) {
    const half = padding / 2;
    const entries = items.map(item => ({
        id: item.id,
        x: item.x,
        y: item.y,
        x0: item.x,
        y0: item.y,
        box: item.box,
        pinned: pinned.has(item.id),
    }));

    const bounds = e => ({
        left: e.x + e.box.left - half,
        right: e.x + e.box.right + half,
        top: e.y + e.box.top - half,
        bottom: e.y + e.box.bottom + half,
    });

    for (let iteration = 0; iteration < maxIterations; iteration++) {
        let moved = false;
        // Sweep along x: only items whose horizontal extents intersect can overlap
        const sorted = entries
            .map(e => ({ e, b: bounds(e) }))
            .sort((p, q) => p.b.left - q.b.left);

        for (let i = 0; i < sorted.length; i++) {
            const a = sorted[i].e;
            for (let j = i + 1; j < sorted.length; j++) {
                const b = sorted[j].e;
                const ba = bounds(a);
                if (sorted[j].b.left >= ba.right) break;
                const bb = bounds(b);

                const overlapX = Math.min(ba.right, bb.right) - Math.max(ba.left, bb.left);
                const overlapY = Math.min(ba.bottom, bb.bottom) - Math.max(ba.top, bb.top);
                if (overlapX <= 0 || overlapY <= 0) continue;
                if (a.pinned && b.pinned) continue;

                // Share of the push taken by each item
                const shareA = a.pinned ? 0 : (b.pinned ? 1 : 0.5);
                const shareB = 1 - shareA;

                if (overlapX < overlapY) {
                    const direction = (bb.left + bb.right) >= (ba.left + ba.right) ? 1 : -1;
                    a.x -= direction * overlapX * shareA;
                    b.x += direction * overlapX * shareB;
                } else {
                    const direction = (bb.top + bb.bottom) >= (ba.top + ba.bottom) ? 1 : -1;
                    a.y -= direction * overlapY * shareA;
                    b.y += direction * overlapY * shareB;
                }
                moved = true;
            }
        }
        if (!moved) break;
    }

    const displacements = new Map();
    entries.forEach(e => {
        const dx = e.x - e.x0;
        const dy = e.y - e.y0;
        if (Math.abs(dx) > 1e-6 || Math.abs(dy) > 1e-6) displacements.set(e.id, { dx, dy });
    });
    return displacements;
}

// Nearest move { dx, dy } that puts a group of items where it overlaps none of the static items,
// the group moving as a whole (its shape is kept). Used when dragged nodes are dropped onto
// others: they settle in the closest free spot. Searches rings of candidate moves of growing
// size, up to maxDistance; returns null if there is no free spot within it.
export function nearestFreeMove(movingItems, staticItems, { padding = 6, step = 5, maxDistance = 400 } = {}) {
    const half = padding / 2;
    const bounds = (item, ox = 0, oy = 0) => ({
        left: item.x + ox + item.box.left - half,
        right: item.x + ox + item.box.right + half,
        top: item.y + oy + item.box.top - half,
        bottom: item.y + oy + item.box.bottom + half,
    });
    const moving = movingItems.map(item => bounds(item));
    if (moving.length === 0) return { dx: 0, dy: 0 };

    // Only the static items that the group can reach matter
    const reach = {
        left: Math.min(...moving.map(b => b.left)) - maxDistance,
        right: Math.max(...moving.map(b => b.right)) + maxDistance,
        top: Math.min(...moving.map(b => b.top)) - maxDistance,
        bottom: Math.max(...moving.map(b => b.bottom)) + maxDistance,
    };
    const obstacles = staticItems.map(item => bounds(item)).filter(s =>
        s.right > reach.left && s.left < reach.right && s.bottom > reach.top && s.top < reach.bottom);

    const isFree = (dx, dy) => moving.every(m => obstacles.every(s =>
        m.right + dx <= s.left || m.left + dx >= s.right || m.bottom + dy <= s.top || m.top + dy >= s.bottom));

    if (isFree(0, 0)) return { dx: 0, dy: 0 };
    let best = null;
    for (let r = step; r <= maxDistance; r += step) {
        // the ring is a square, a free spot on a later ring can still be closer
        if (best && r > Math.hypot(best.dx, best.dy)) break;
        for (let i = -r; i < r; i += step) {
            for (const [dx, dy] of [[i, -r], [r, i], [-i, r], [-r, -i]]) {
                if ((!best || Math.hypot(dx, dy) < Math.hypot(best.dx, best.dy)) && isFree(dx, dy)) {
                    best = { dx, dy };
                }
            }
        }
    }
    return best;
}
