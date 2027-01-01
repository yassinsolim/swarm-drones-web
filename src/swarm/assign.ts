/**
 * Optimal assignment of drones to targets by the sum of squared distances (Hungarian method with potentials).
 *
 * Squared distance matters: when it is minimal, drones that fly straight and in step never get closer than
 * 1/√2 of the smaller of the start and goal spacing (Turpin, Michael and Kumar, "CAPT", 2014).
 *
 * A generator, so the caller can spread the work over several frames. Returns the target index of each drone.
 */
export function* assignment(from: ArrayLike<number>, to: ArrayLike<number>): Generator<void, Int32Array> {
  const n = from.length / 3;
  const cost = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const x = from[i * 3] - to[j * 3], y = from[i * 3 + 1] - to[j * 3 + 1], z = from[i * 3 + 2] - to[j * 3 + 2];
      cost[i * n + j] = x * x + y * y + z * z;
    }
  }
  yield;
  const u = new Float64Array(n), v = new Float64Array(n), least = new Float64Array(n);
  const owner = new Int32Array(n).fill(-1), via = new Int32Array(n), seen = new Uint8Array(n);
  const target = new Int32Array(n).fill(-1);
  // Start from each target's cheapest drone; most drones are placed by this alone or by one short search.
  for (let j = 0; j < n; j++) {
    let best = 0;
    for (let i = 1; i < n; i++) if (cost[i * n + j] < cost[best * n + j]) best = i;
    v[j] = cost[best * n + j];
    if (target[best] < 0) { target[best] = j; owner[j] = best; }
  }
  yield;
  const visited = new Int32Array(n);
  for (let start = 0; start < n; start++) {
    if (target[start] >= 0) continue;
    least.fill(Infinity);
    seen.fill(0);
    let row = start, column = -1, count = 0, reach = 0;
    // Dijkstra over reduced costs until a free target is reached.
    for (;;) {
      let next = -1, nearest = Infinity;
      const at = row * n, offset = reach - u[row];
      for (let j = 0; j < n; j++) {
        if (seen[j]) continue;
        const d = cost[at + j] + offset - v[j];
        if (d < least[j]) { least[j] = d; via[j] = column; }
        if (least[j] < nearest) { nearest = least[j]; next = j; }
      }
      reach = nearest;
      column = next;
      if (owner[column] < 0) break;
      seen[column] = 1;
      visited[count++] = column;
      row = owner[column];
    }
    u[start] += reach;
    for (let k = 0; k < count; k++) {
      const j = visited[k], slack = reach - least[j];
      u[owner[j]] += slack;
      v[j] -= slack;
    }
    for (let j = column; j >= 0;) {
      const before = via[j];
      const drone = before < 0 ? start : owner[before];
      owner[j] = drone;
      target[drone] = j;
      j = before;
    }
    yield;
  }
  return target;
}

export function finish<T>(work: Generator<void, T>): T {
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
}
