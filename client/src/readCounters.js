export function confirmedReadCounters(summary, snapshots, resources = {}) {
  const next = {...summary.resources};
  const unique = new Set();
  for (const snapshot of snapshots) {
    const key = JSON.stringify([snapshot.resource, snapshot.id, snapshot.version]);
    if (!snapshot.unread || unique.has(key)) continue;
    unique.add(key);
    const previous = next[snapshot.resource];
    if (previous) next[snapshot.resource] = {...previous, unread: Math.max(0, previous.unread - 1)};
  }
  return {...summary, resources: {...next, ...resources}};
}
