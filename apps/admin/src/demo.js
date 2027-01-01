let keys = {
  available: true,
  phase: "ready",
  nextOp: "stage",
  revision: 1,
  active: "demo-current",
  activeAlgorithm: "RS256",
  after: 0,
};
import {
  DEFAULT_TRAFFIC_PROFILES,
  DEFAULT_CEILINGS,
} from "../../issuer/src/traffic.js";
const registry = {
  managed: true,
  apps: [],
  tokens: [],
  traffic: {
    // Simulate metadata whose object keys arrive in an arbitrary order.
    profiles: Object.fromEntries(
      Object.entries(DEFAULT_TRAFFIC_PROFILES).reverse(),
    ),
    ceilings: DEFAULT_CEILINGS,
  },
};
let prefs = { enabled: true, sites: false, playground: true, editable: true };
export function demo(path, value) {
  if (path === "/api/keys") {
    if (value?.op === "stage")
      keys = {
        ...keys,
        phase: "staged",
        nextOp: "activate",
        secondary: "demo-" + keys.revision,
        secondaryAlgorithm: value.algorithm ?? keys.activeAlgorithm,
      };
    if (value?.op === "activate")
      keys = {
        ...keys,
        phase: "overlap",
        nextOp: "retire",
        active: keys.secondary,
        secondary: keys.active,
        activeAlgorithm: keys.secondaryAlgorithm,
        secondaryAlgorithm: keys.activeAlgorithm,
      };
    if (value?.op === "retire")
      keys = {
        ...keys,
        phase: "ready",
        nextOp: "stage",
        secondary: null,
        secondaryAlgorithm: null,
      };
    if (value) keys.revision++;
    return { ...keys };
  }
  if (path === "/api/apps") {
    if (!value) return { ...registry };
    const { op, id, token, ...rest } = value;
    if (op === "save") {
      registry.apps = registry.apps
        .filter((a) => a.id !== id)
        .concat({ ...rest, id, revision: rest.revision + 1 });
      registry.tokens = registry.tokens.filter((t) => t.app !== id);
    }
    if (op === "issue") {
      registry.tokens.push({
        id: crypto.randomUUID(),
        app: id,
        expires: Date.now() + 3600000,
      });
      return { secret: "demo-only" };
    }
    if (op === "revoke")
      registry.tokens = registry.tokens.filter((t) => t.id !== token);
    return {};
  }
  if (path === "/api/settings") return (prefs = { ...prefs, ...value });
  const u = new URL(path, "https://demo.invalid");
  const apps = [
    ...new Set(["viewer", "cms", ...registry.apps.map((a) => a.id)]),
  ];
  const filter = u.searchParams.get("app");
  const weight = filter
    ? filter === "viewer"
      ? 0.8
      : filter === "cms"
        ? 0.2
        : 0
    : 1;
  path = u.searchParams.get("range");
  const [count, step] = path.endsWith("24h")
    ? [24, 3600]
    : path.endsWith("7d")
      ? [28, 21600]
      : [12, 300];
  const data = [];
  for (let bucket = 0; bucket < count; bucket++) {
    for (const [blob1, blob2, blob4, n] of [
      ["issuer", "issued", "route0", 72],
      ["issuer", "challenge", "route0", 3],
      ["api", "verified", "route1", 242],
      ["api", "verified", "route2", 170],
      ["api", "missing", "route1", 7],
      ["api", "expired", "route2", 4],
      ["api", "invalid", "route2", 2],
    ]) {
      data.push({
        bucket,
        blob1,
        blob2,
        blob3: blob4 === "route2" ? "monitor" : "enforce",
        blob4,
        events: Math.round(
          (weight *
            n *
            (1.3 +
              0.55 * Math.sin(bucket * 0.6) +
              0.32 * Math.cos(bucket * 1.9)) *
            step) /
            3600,
        ),
      });
    }
  }
  return {
    data: weight ? data : [],
    apps,
    step,
    count,
    start: Math.floor(Date.now() / 1000) - count * step,
  };
}
