import { Keys } from "./Keys.jsx";
import { Apps } from "./Apps.jsx";
import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  Button,
  Select,
  Tabs,
  Badge,
  Table,
  Switch,
  LayerCard,
} from "@cloudflare/kumo";
import { ShieldCheckIcon, ArrowClockwiseIcon } from "@phosphor-icons/react";
import "./style.css";
import { summarize } from "./summary.js";

const Trend = React.lazy(() => import("./Trend.jsx"));
const dev = import.meta.env.DEV;
async function api(path, value) {
  if (dev) return (await import("./demo.js")).demo(path, value);
  const r = await fetch(
    path,
    value
      ? {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(value),
        }
      : { cache: "no-store" },
  );
  if (path === "/api/keys" && r.status === 403 && !value)
    return { denied: true };
  if (!r.ok) throw Error();
  return r.json();
}
const fmt = (n) => n.toLocaleString("en-US");
const tabs = (values) =>
  Object.entries(values).map(([value, label]) => ({ value, label }));
const msgs = {
  issued: "Issued",
  verified: "Verified",
  replayed: "Replay detected",
  missing: "Missing token",
  invalid: "Invalid token",
  expired: "Expired token",
  origin: "Website mismatch",
  challenge: "Security check failed",
  rate_limit: "Rate limited",
  hostname: "Verification hostname mismatch",
  action: "Verification action mismatch",
  provider: "Verification provider error",
  unavailable: "Verification unavailable",
  invalid_request: "Invalid request",
  method: "Request method not allowed",
  size: "Request too large",
  configuration: "Configuration error",
};
function Stats({ report }) {
  const [stage, set] = useState("api");
  const { data, count, step, start } = report;
  const rows = data.filter((d) => d.blob1 === stage);
  const bars = Array.from({ length: count }, (_, i) => ({
    total: 0,
    pass: 0,
    time: (start + i * step) * 1000,
  }));
  const reasons = new Map();
  let total = 0,
    pass = 0;
  for (const d of rows) {
    const b = bars[d.bucket],
      n = Number(d.events);
    if (!b) continue;
    total += n;
    b.total += n;
    if (["verified", "issued"].includes(d.blob2)) {
      pass += n;
      b.pass += n;
    } else reasons.set(d.blob2, (reasons.get(d.blob2) || 0) + n);
  }

  const groups = summarize(rows.map((d) => ({ ...d, blob5: "site0" }))).sort(
    (a, b) => b.total - a.total,
  );
  return (
    <>
      <Tabs
        className="w-fit max-w-full justify-self-start"
        aria-label="Analytics metric"
        variant="underline"
        tabs={tabs({ api: "API verification", issuer: "Token issuance" })}
        value={stage}
        onValueChange={set}
      />
      <div className="kpis">
        {[
          ["Total requests", fmt(total)],
          [
            "Success rate",
            total ? ((100 * pass) / total).toFixed(2) + "%" : "—",
          ],
          ["Failed", fmt(total - pass)],
        ].map(([key, v]) => (
          <LayerCard key={key} className="box">
            <small>{key}</small>
            <strong>{v}</strong>
          </LayerCard>
        ))}
      </div>
      {total ? (
        <>
          <LayerCard className="box">
            <React.Suspense fallback={<p>Loading chart…</p>}>
              <Trend bars={bars} step={step} total={total} pass={pass} />
            </React.Suspense>
          </LayerCard>
          <div className="split">
            <LayerCard className="box">
              <h2>{stage === "api" ? "API routes" : "Issuer"}</h2>
              <div style={{ overflowX: "auto" }}>
                <Table>
                  <Table.Header>
                    <Table.Row>
                      {["Source", "Mode", "Requests", "Success rate"].map(
                        (h) => (
                          <Table.Head key={h}>{h}</Table.Head>
                        ),
                      )}
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {groups.map((g) => (
                      <Table.Row key={g.route + g.mode}>
                        <Table.Cell>
                          {g.route === "route0" ? stage : g.route}
                        </Table.Cell>
                        <Table.Cell>
                          <Badge
                            variant={
                              g.mode === "monitor" ? "warning" : "success"
                            }
                          >
                            {g.mode === "monitor" ? "Monitor" : "Enforce"}
                          </Badge>
                        </Table.Cell>
                        <Table.Cell>{fmt(g.total)}</Table.Cell>
                        <Table.Cell>{g.success}</Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table>
              </div>
            </LayerCard>
            <LayerCard className="box">
              <h2>Failure reasons</h2>
              {!reasons.size && <small>No failed requests</small>}
              {[...reasons]
                .sort((a, b) => b[1] - a[1])
                .map(([k, n]) => (
                  <div className="line reason" key={k}>
                    {msgs[k] || k}
                    <b>{fmt(n)}</b>
                  </div>
                ))}
            </LayerCard>
          </div>
        </>
      ) : (
        <p>
          {report.metricsAvailable === false
            ? "Analytics is not configured for this installation. App and signing-key management remain available."
            : "No activity in this period. Turn on analytics in Settings and send a test request."}
        </p>
      )}
      <small>
        Request counts are estimates. Times are shown in your local time.
        Monitor mode allows regular requests even if verification fails.
        Limited-use tokens still require verification.
      </small>
    </>
  );
}
function Settings({ initial }) {
  const [draft, set] = useState(initial),
    [status, show] = useState("");
  const change = (v) => {
    set(v);
    show("Unsaved changes");
  };
  async function save() {
    show("Saving…");
    try {
      set(
        await api("/api/settings", {
          enabled: draft.enabled,
          sites: draft.sites,
          playground: draft.playground !== false,
        }),
      );
      show(dev ? "Demo settings updated" : "Settings saved. Changes may take a moment to take effect.");
    } catch {
      show("Could not save. Try again.");
    }
  }
  return (
    <LayerCard className="box">
      <h2>Metrics and privacy</h2>
      {initial.editable ? (
        <>
          <Switch
            label="Collect verification events"
            checked={draft.enabled}
            onCheckedChange={(enabled) =>
              change({ ...draft, enabled, sites: enabled && draft.sites })
            }
          />
          <p>
            Track successful and failed verifications across services sharing
            these settings. Turning this off stops new records; past records
            remain available until they expire.
          </p>
          <Switch
            label="Record website labels"
            disabled={!draft.enabled}
            checked={draft.sites}
            onCheckedChange={(sites) => change({ ...draft, sites })}
          />
          <p>
            Record which allowed website each successful verification came
            from, using a numbered label instead of its address.
          </p>
          <hr />
          <h2>API playground</h2>
          <Switch
            label="Enable playground"
            checked={draft.playground !== false}
            onCheckedChange={(playground) => change({ ...draft, playground })}
          />
          <p>
            Turn the public API test page on or off. This does not interrupt
            verification for your apps.
          </p>
          <div className="line">
            <Button
              variant="primary"
              disabled={status === "Saving…"}
              onClick={save}
            >
              Save settings
            </Button>
            <small role="status">{status}</small>
          </div>
        </>
      ) : (
        <p>
          These settings are managed in your deployment configuration.
          Enable shared settings storage to make changes here.
        </p>
      )}
      <hr />
      <h2>How long data is kept</h2>
      <p>
        Cloudflare keeps verification records for three months. These records
        do not include IP addresses, website addresses, or verification tokens.
      </p>
    </LayerCard>
  );
}
function App() {
  const [page, set] = useState("stats"),
    [range, choose] = useState("24h"),
    [filter, pick] = useState(""),
    [apps, list] = useState([]),
    [tick, reload] = useState(0),
    [state, update] = useState({});
  useEffect(() => {
    let live = true;
    update({});
    api(
      page === "stats"
        ? "/api/stats?range=" +
            range +
            (filter ? "&app=" + encodeURIComponent(filter) : "")
        : page === "apps"
          ? "/api/apps"
          : page === "keys"
            ? "/api/keys"
            : "/api/settings",
    )
      .then((data) => {
        if (live) {
          if (page === "stats") list(data.apps ?? []);
          update({ data, page });
        }
      })
      .catch(() => live && update({ error: true }));
    return () => {
      live = false;
    };
  }, [page, range, tick, filter]);
  return (
    <>
      <header>
        <nav>
          <ShieldCheckIcon
            size={27}
            weight="fill"
            color="var(--color-kumo-brand)"
          />
          OpenClientCheck{" "}
          <Badge variant={dev ? "warning" : "outline"}>
            {dev ? "Demo data" : "Admin console"}
          </Badge>
        </nav>
      </header>
      <main>
        <Tabs
          className="w-fit max-w-full justify-self-start"
          aria-label="Admin sections"
          variant="segmented"
          tabs={tabs({
            stats: "Analytics",
            apps: "Applications",
            keys: "Keys",
            settings: "Settings",
          })}
          value={page}
          onValueChange={set}
        />
        <div className="line title">
          <h1>
            {page === "stats"
              ? "Analytics"
              : page === "apps"
                ? "Applications"
                : page === "keys"
                  ? "Signing keys"
                  : "Settings"}
          </h1>
          <div className="tools">
            {page === "stats" && (
              <Tabs
                className="w-fit max-w-full justify-self-start"
                aria-label="Reporting period"
                tabs={tabs({
                  "1h": "1 hour",
                  "24h": "24 hours",
                  "7d": "7 days",
                })}
                value={range}
                onValueChange={choose}
              />
            )}
            <Button aria-label="Refresh" onClick={() => reload(tick + 1)}>
              <ArrowClockwiseIcon size={18} />
            </Button>
          </div>
        </div>
        {page === "stats" && apps.length > 0 && (
          <Select
            aria-label="Filter applications"
            className="w-full"
            value={filter || "*"}
            items={Object.fromEntries([
              ["*", "All applications"],
              ...apps.map((id) => [id, id]),
            ])}
            onValueChange={(v) => pick(v === "*" ? "" : (v ?? ""))}
          />
        )}
        {state.error ? (
          <p role="alert">
            Could not load this page. Refresh and try again. If the problem
            continues, check your sign-in and deployment settings.
          </p>
        ) : state.page !== page ? (
          <p>Loading…</p>
        ) : page === "stats" ? (
          <Stats report={state.data} />
        ) : page === "apps" ? (
          <Apps key={tick} initial={state.data} api={api} />
        ) : page === "keys" ? (
          <Keys key={tick} initial={state.data} api={api} />
        ) : (
          <Settings key={tick} initial={state.data} />
        )}
      </main>
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
