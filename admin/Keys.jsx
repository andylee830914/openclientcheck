import React, { useEffect, useState } from "react";
import { Button, LayerCard, LayerDialog, Badge } from "@cloudflare/kumo";
const actions = {
  initialize: [
    "初始化金鑰",
    "保留既有簽章金鑰。若尚無金鑰，簽發服務會產生第一把私鑰。",
  ],
  stage: [
    "預備新金鑰",
    "產生一對新金鑰並公開新公鑰。簽發服務會繼續用目前的私鑰簽發。",
  ],
  activate: [
    "啟用新金鑰",
    "所有 App 將使用新金鑰簽發。請先確認驗票服務均已更新公鑰快取。",
  ],
  retire: ["移除舊公鑰", "舊公鑰將從 JWKS 移除。請先確認舊票證都已過期。"],
};
export function Keys({ initial, api }) {
  const [state, set] = useState(initial),
    [busy, lock] = useState(false),
    [error, show] = useState(false),
    [open, toggle] = useState(false),
    [now, time] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => time(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  if (!state.available)
    return (
      <LayerCard className="box">
        {state.denied
          ? "此帳號沒有金鑰操作權限。"
          : "尚未啟用伺服器金鑰管理。請確認 KEY_ADMIN 綁定、輪替模式及獨立的金鑰資料庫。"}
      </LayerCard>
    );
  const [label, hint] = actions[state.nextOp] || [];
  const wait = Math.max(0, Math.ceil((state.after - now) / 1000));
  async function run() {
    lock(true);
    show(false);
    try {
      set(
        await api("/api/keys", { op: state.nextOp, revision: state.revision }),
      );
    } catch {
      show(true);
    } finally {
      toggle(false);
      lock(false);
    }
  }
  return (
    <LayerCard className="box">
      <div className="line">
        <h2>JWT 簽章金鑰</h2>
        <Badge variant="outline">
          {
            {
              empty: "尚未初始化",
              ready: "使用中",
              staged: "新公鑰已公布",
              overlap: "新舊公鑰並存",
            }[state.phase]
          }
        </Badge>
      </div>
      <p>此簽發服務的所有 App 共用金鑰。下方只顯示公開識別碼。</p>
      {[
        ["目前簽發", state.active],
        [state.phase === "staged" ? "待啟用" : "待移除", state.secondary],
      ].map(
        ([title, id]) =>
          id && (
            <div key={id} style={{ marginBottom: 16 }}>
              <small>{title}</small>
              <br />
              <code style={{ overflowWrap: "anywhere" }}>{id}</code>
            </div>
          ),
      )}
      <hr />
      {label ? (
        <>
          <p>{hint}</p>
          {wait > 0 && (
            <p role="timer">
              最早可操作時間 {new Date(state.after).toLocaleString()}（剩餘{" "}
              {wait} 秒）
            </p>
          )}
          <Button
            variant="primary"
            disabled={busy || !!wait || error}
            onClick={() => toggle(true)}
          >
            {label}
          </Button>
          <LayerDialog.Root open={open} onOpenChange={toggle}>
            <LayerDialog.Content>
              <LayerDialog.Title>{label}？</LayerDialog.Title>
              <LayerDialog.Description>{hint}</LayerDialog.Description>
              <LayerDialog.Body>
                <div className="tools">
                  <Button disabled={busy} onClick={() => toggle(false)}>
                    取消
                  </Button>
                  <Button disabled={busy} variant="primary" onClick={run}>
                    確認操作
                  </Button>
                </div>
              </LayerDialog.Body>
            </LayerDialog.Content>
          </LayerDialog.Root>
        </>
      ) : (
        <p>
          已初始化。請將簽發服務的 KEY_MODE 設為 managed 並部署，再重新整理。
        </p>
      )}
      {error && <p role="alert">操作未確認，請重新整理查看最新狀態。</p>}
    </LayerCard>
  );
}
