import React, { useEffect, useState } from "react";
import { Button, LayerCard, LayerDialog, Badge } from "@cloudflare/kumo";
const actions = {
  initialize: [
    "Initialize keys",
    "Preserve the existing signing key. If none exists, the issuer creates its first private key.",
  ],
  stage: [
    "Stage new key",
    "Generate a new key pair and publish its public key. The issuer continues signing with the current key.",
  ],
  activate: [
    "Activate new key",
    "All apps will use the new signing key. Confirm that every verifier has refreshed its public key cache.",
  ],
  retire: [
    "Retire old public key",
    "Remove the retired key from JWKS. Confirm that every token signed by it has expired.",
  ],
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
          ? "You do not have permission to manage signing keys."
          : "Managed signing keys are not enabled. Check the KEY_ADMIN binding, rotation mode, and dedicated key database."}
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
        <h2>JWT signing keys</h2>
        <Badge variant="outline">
          {
            {
              empty: "Not initialized",
              ready: "Active",
              staged: "New public key published",
              overlap: "Rotation overlap",
            }[state.phase]
          }
        </Badge>
      </div>
      <p>
        All apps on this issuer share the signing ring. Only public key IDs
        appear below.
      </p>
      {[
        ["Signing with", state.active],
        [state.phase === "staged" ? "Staged" : "Retiring", state.secondary],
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
              Available from {new Date(state.after).toLocaleString("en-US")}{" "}
              (remaining: {wait} seconds)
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
              <LayerDialog.Title>{label}?</LayerDialog.Title>
              <LayerDialog.Description>{hint}</LayerDialog.Description>
              <LayerDialog.Body>
                <div className="tools">
                  <Button disabled={busy} onClick={() => toggle(false)}>
                    Cancel
                  </Button>
                  <Button disabled={busy} variant="primary" onClick={run}>
                    Confirm
                  </Button>
                </div>
              </LayerDialog.Body>
            </LayerDialog.Content>
          </LayerDialog.Root>
        </>
      ) : (
        <p>
          Initialized. Set KEY_MODE to managed on the issuer, deploy it, then
          refresh.
        </p>
      )}
      {error && (
        <p role="alert">
          Operation not confirmed. Refresh to check the current state.
        </p>
      )}
    </LayerCard>
  );
}
