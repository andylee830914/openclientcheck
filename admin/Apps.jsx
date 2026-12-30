import React, { useState } from "react";
import {
  Tabs,
  Input,
  LayerCard,
  Switch,
  Button,
  Badge,
} from "@cloudflare/kumo";
const blank = {
  provider: "turnstile",
  id: "",
  origins: "",
  enabled: true,
  debug: false,
  revision: 0,
  mode: "enforce",
  ttl: 600,
  rpm: 30,
  refresh: false,
};
export function Apps({ initial, api }) {
  const [data, set] = useState(initial),
    [draft, edit] = useState(blank),
    [secret, reveal] = useState(""),
    [message, show] = useState(""),
    [busy, lock] = useState(false);
  if (!data.managed)
    return (
      <LayerCard className="box">
        <h2>單一應用程式模式</h2>目前使用 Worker 環境設定。請先完成 D1
        遷移並在兩個 Worker 綁定 DB，再管理多個 App。
      </LayerCard>
    );
  const change = (d) => {
    edit({
      ...d,
      refresh: !!d.refresh,
      enabled: !!d.enabled,
      debug: !!d.debug,
    });
    show("");
    reveal("");
  };
  async function send(payload) {
    lock(true);
    show("");
    reveal("");
    try {
      const result = await api("/api/apps", payload);
      if (result.secret) reveal(result.secret);
      if (payload.op === "save") edit(blank);
      const next = await api("/api/apps");
      set(next);
      show("已更新");
    } catch {
      show("無法完成更新，請檢查網址或重新整理確認設定。");
    } finally {
      lock(false);
    }
  }
  return (
    <>
      <LayerCard className="box">
        <h2>{draft.revision ? "編輯應用程式" : "註冊應用程式"}</h2>
        <form
          className="appform"
          onSubmit={(e) => {
            e.preventDefault();
            send({ ...draft, op: "save" });
          }}
        >
          <Input
            label="App ID"
            placeholder="viewer"
            value={draft.id}
            disabled={!!draft.revision}
            onChange={(e) => edit({ ...draft, id: e.target.value })}
          />
          <Input
            label="允許來源（以逗號分隔）"
            placeholder="https://viewer.example.com"
            value={draft.origins}
            onChange={(e) => edit({ ...draft, origins: e.target.value })}
          />
          <div>驗證服務</div>
          <Tabs
            value={draft.provider}
            onValueChange={(provider) => edit({ ...draft, provider })}
            tabs={[
              { value: "turnstile", label: "Turnstile" },
              { value: "custom", label: "自訂 Provider" },
            ]}
          />
          {draft.provider === "custom" && (
            <small>
              需先設定 CUSTOM_PROVIDER 服務綁定，並讓後端指定 custom 驗票。
            </small>
          )}
          <Input
            label="一般票證有效秒數（120–3600）"
            type="number"
            min={120}
            max={3600}
            value={draft.ttl}
            onChange={(e) => edit({ ...draft, ttl: Number(e.target.value) })}
          />
          <Switch
            label="預設在有效期過半時自動更新"
            checked={draft.refresh}
            onCheckedChange={(refresh) => edit({ ...draft, refresh })}
          />
          <div>每個 IP 每分鐘可換票次數</div>
          <Tabs
            value={String(draft.rpm)}
            tabs={[10, 30, 60].map((r) => ({
              value: String(r),
              label: String(r),
            }))}
            onValueChange={(v) => edit({ ...draft, rpm: Number(v) })}
          />
          <div>一般 API 驗票模式</div>
          <Tabs
            value={draft.mode}
            tabs={[
              { value: "enforce", label: "強制驗證" },
              { value: "monitor", label: "觀察模式" },
            ]}
            onValueChange={(mode) => edit({ ...draft, mode })}
          />
          {draft.mode === "monitor" && (
            <small role="alert">
              一般請求未通過也會放行。一次性票證仍強制驗證。
            </small>
          )}
          <Switch
            label="啟用 App"
            checked={draft.enabled}
            onCheckedChange={(enabled) => edit({ ...draft, enabled })}
          />
          <Switch
            label="允許 Debug Token"
            checked={draft.debug}
            onCheckedChange={(debug) => edit({ ...draft, debug })}
          />
          <small>
            請先在簽發端設定對應的憑證。編輯後會撤銷此 App 的全部 Debug
            Token，已簽發的票證仍可用到過期。
          </small>
          <div className="tools">
            <Button
              variant="primary"
              type="submit"
              disabled={busy || !draft.id || !draft.origins}
            >
              {draft.revision ? "儲存變更" : "註冊 App"}
            </Button>
            {!!draft.revision && (
              <Button type="button" onClick={() => change(blank)}>
                取消
              </Button>
            )}
          </div>
        </form>
        <div role="status">{message}</div>
        {secret && (
          <section>
            <h2>請立即複製，一小時後失效</h2>
            <code style={{ overflowWrap: "anywhere" }}>{secret}</code>{" "}
            <Button onClick={() => reveal("")}>隱藏</Button>
          </section>
        )}
      </LayerCard>
      {!data.apps.length && <p>尚未註冊 App。</p>}
      {data.apps.map((d) => (
        <LayerCard className="box" key={d.id}>
          <div className="line">
            <b>
              {d.id} · {d.provider} · {d.ttl} 秒 ·{" "}
              {d.mode === "enforce" ? "強制" : "觀察"}{" "}
              <Badge variant={d.enabled ? "success" : "neutral"}>
                {d.enabled ? "已啟用" : "停用"}
              </Badge>
            </b>
            <Button disabled={busy} onClick={() => change(d)}>
              編輯
            </Button>
          </div>
          <p style={{ overflowWrap: "anywhere" }}>{d.origins}</p>
          {!!d.debug && !!d.enabled && (
            <Button
              disabled={busy}
              onClick={() =>
                send({ op: "issue", id: d.id, revision: d.revision })
              }
            >
              建立 Debug Token
            </Button>
          )}
          {data.tokens
            .filter((t) => t.app === d.id)
            .map((t) => (
              <div className="line reason" key={t.id}>
                <small>
                  {t.id.slice(0, 8)} · {new Date(t.expires).toLocaleString()}{" "}
                  到期
                </small>
                <Button
                  disabled={busy}
                  onClick={() => send({ op: "revoke", id: d.id, token: t.id })}
                >
                  撤銷
                </Button>
              </div>
            ))}
        </LayerCard>
      ))}
    </>
  );
}
