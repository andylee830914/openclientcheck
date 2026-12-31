export function summarize(rows) {
  const groups = new Map();
  for (const {
    blob1: stage,
    blob2: result,
    blob3: mode,
    blob4: route,
    blob5: label,
    events,
  } of rows) {
    for (const site of label === "site0" ? ["all"] : ["all", label]) {
      const key = JSON.stringify([stage, mode, route, site]);
      const group = groups.get(key) || {
        stage,
        mode,
        route,
        site,
        total: 0,
        passed: 0,
        breakdown: [],
      };
      group.total += Number(events);
      if (result === "issued" || result === "verified")
        group.passed += Number(events);
      group.breakdown.push(result + " " + events);
      groups.set(key, group);
    }
  }
  return [...groups.values()].map(({ breakdown, ...g }) => ({
    ...g,
    success:
      g.site === "all" ? ((100 * g.passed) / g.total).toFixed(1) + "%" : "—",
    results: breakdown.join(", "),
  }));
}
