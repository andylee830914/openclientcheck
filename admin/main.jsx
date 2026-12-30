import { Keys } from "./Keys.jsx";
import { Apps } from "./Apps.jsx";
import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  Button,
  Tabs,
  Badge,
  Table,
  Switch,
  LayerCard,
} from "@cloudflare/kumo";
import { ShieldCheckIcon, ArrowClockwiseIcon } from "@phosphor-icons/react";
import "@cloudflare/kumo/styles/standalone";
import "./style.css";
import { summarize } from "../summary.js";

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
  issued: "已簽發",
  verified: "驗證成功",
  missing: "缺少票證",
  invalid: "無效票證",
  expired: "票證過期",
  origin: "來源不符",
  challenge: "挑戰失敗",
  rate_limit: "流量限制",
  hostname: "網域不符",
  action: "動作不符",
  provider: "服務異常",
  unavailable: "無法驗證",
  invalid_request: "格式錯誤",
};
function Stats({ report }) {
  const [stage, set] = useState("api");
  const { data, count, step, start } = report;
  const rows = data.filter((d) => d.blob1 === stage);
  const bars = Array.from({ length: count }, (_, i) => ({
    total: 0,
    pass: 0,
    time: new Date((start + i * step) * 1000).toLocaleString("zh-TW", {
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }),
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
  const max = Math.max(1, ...bars.map((b) => b.total));
  const groups = summarize(rows.map((d) => ({ ...d, blob5: "site0" }))).sort(
    (a, b) => b.total - a.total,
  );
  return (
    <>
      <Tabs
        variant="underline"
        tabs={tabs({ api: "API 驗票", issuer: "票證簽發" })}
        value={stage}
        onValueChange={set}
      />
      <div className="kpis">
        {[
          ["請求總數", fmt(total)],
          ["成功率", total ? ((100 * pass) / total).toFixed(2) + "%" : "—"],
          ["未通過", fmt(total - pass)],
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
            <div className="line">
              <h2>請求趨勢</h2>
              <small>
                <i />
                成功　
                <i className="fail" />
                未通過
              </small>
            </div>
            <small>{fmt(max)}</small>
            <div className="bars">
              {bars.map((b) => (
                <div
                  className="col"
                  key={b.time}
                  tabIndex={0}
                  aria-label={
                    b.time + " 成功 " + b.pass + " 未通過 " + (b.total - b.pass)
                  }
                >
                  <div
                    className="fail"
                    style={{ height: (100 * (b.total - b.pass)) / max + "%" }}
                  />
                  <div style={{ height: (100 * b.pass) / max + "%" }} />
                  <span>
                    {b.time}
                    <br />
                    成功 {fmt(b.pass)}
                    <br />
                    未通過 {fmt(b.total - b.pass)}
                  </span>
                </div>
              ))}
            </div>
            <div className="line">
              <small>{bars[0].time}</small>
              <small>{bars.at(-1).time}</small>
            </div>
          </LayerCard>
          <div className="split">
            <LayerCard className="box">
              <h2>{stage === "api" ? "API 路由" : "簽發服務"}</h2>
              <div style={{ overflowX: "auto" }}>
                <Table>
                  <Table.Header>
                    <Table.Row>
                      {["來源", "模式", "請求", "成功率"].map((h) => (
                        <Table.Head key={h}>{h}</Table.Head>
                      ))}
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
                            {g.mode === "monitor" ? "觀察" : "強制"}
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
              <h2>未通過原因</h2>
              {!reasons.size && <small>沒有未通過的請求</small>}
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
        <p>這段時間沒有統計資料，請確認已啟用收集並收到請求。</p>
      )}
      <small>
        依採樣權重估算，時間採本機時區。觀察模式下未通過的請求仍會放行。
      </small>
    </>
  );
}
function Settings({ initial }) {
  const [draft, set] = useState(initial),
    [status, show] = useState("");
  const change = (v) => {
    set(v);
    show("尚未儲存");
  };
  async function save() {
    show("儲存中");
    try {
      set(
        await api("/api/settings", {
          enabled: draft.enabled,
          sites: draft.sites,
        }),
      );
      show(dev ? "已更新示範設定" : "已儲存，等待 KV 同步");
    } catch {
      show("儲存失敗，請重試");
    }
  }
  return (
    <LayerCard className="box">
      <h2>統計與隱私</h2>
      {initial.editable ? (
        <>
          <Switch
            label="收集驗證事件"
            checked={draft.enabled}
            onCheckedChange={(enabled) =>
              change({ ...draft, enabled, sites: enabled && draft.sites })
            }
          />
          <p>只影響接上同一組 KV 的服務。停用後，既有資料仍保留至到期。</p>
          <Switch
            label="記錄來源網域代號"
            disabled={!draft.enabled}
            checked={draft.sites}
            onCheckedChange={(sites) => change({ ...draft, sites })}
          />
          <p>只為成功事件附加允許清單中的序號。各服務必須使用相同順序。</p>
          <div className="line">
            <Button
              variant="primary"
              disabled={status === "儲存中"}
              onClick={save}
            >
              儲存設定
            </Button>
            <small role="status">{status}</small>
          </div>
        </>
      ) : (
        <p>
          目前由 Wrangler 管理設定。若要在此修改，請為管理端與簽發端綁定同一個
          SETTINGS KV。
        </p>
      )}
      <hr />
      <h2>資料保留</h2>
      <p>
        Analytics Engine 保留事件三個月。事件含時間與結果，不寫入
        IP、原始網域、網址或票證。
      </p>
    </LayerCard>
  );
}
function App() {
  const [page, set] = useState("stats"),
    [range, choose] = useState("24h"),
    [tick, reload] = useState(0),
    [state, update] = useState({});
  useEffect(() => {
    let live = true;
    update({});
    api(
      page === "stats"
        ? "/api/stats?range=" + range
        : page === "apps"
          ? "/api/apps"
          : page === "keys"
            ? "/api/keys"
            : "/api/settings",
    )
      .then((data) => live && update({ data, page }))
      .catch(() => live && update({ error: true }));
    return () => {
      live = false;
    };
  }, [page, range, tick]);
  return (
    <>
      <header>
        <nav>
          <ShieldCheckIcon size={27} weight="fill" color="#2463eb" />
          EdgeCheck{" "}
          <Badge variant={dev ? "warning" : "outline"}>
            {dev ? "示範資料" : "管理後台"}
          </Badge>
        </nav>
      </header>
      <main>
        <Tabs
          variant="segmented"
          tabs={tabs({
            stats: "驗證統計",
            apps: "應用程式",
            keys: "金鑰",
            settings: "管理設定",
          })}
          value={page}
          onValueChange={set}
        />
        <div className="line title">
          <h1>
            {page === "stats"
              ? "驗證統計"
              : page === "apps"
                ? "應用程式"
                : page === "keys"
                  ? "簽章金鑰"
                  : "管理設定"}
          </h1>
          <div className="tools">
            {page === "stats" && (
              <Tabs
                tabs={tabs({ "1h": "1 小時", "24h": "24 小時", "7d": "7 天" })}
                value={range}
                onValueChange={choose}
              />
            )}
            <Button aria-label="重新整理" onClick={() => reload(tick + 1)}>
              <ArrowClockwiseIcon size={18} />
            </Button>
          </div>
        </div>
        {state.error ? (
          <p role="alert">讀取失敗，請檢查登入狀態及服務設定後重新整理。</p>
        ) : state.page !== page ? (
          <p>載入中…</p>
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
