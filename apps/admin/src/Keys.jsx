import React, { useEffect, useState } from "react";
import {
  Button,
  LayerCard,
  LayerDialog,
  Badge,
  Select,
} from "@cloudflare/kumo";
import {
  SIGNING_ALGORITHMS,
  DEFAULT_SIGNING_ALGORITHM,
} from "../../../packages/server/algorithms.js";
const actions = {
  replace: [
    "Replace unsupported key",
    "Generate a new supported signing key. All previous verification tokens will immediately become invalid. App settings and stored data are unaffected.",
  ],
  initialize: [
    "Initialize keys",
    "Keep the existing signing key, or create the first key if none exists.",
  ],
  stage: [
    "Prepare new key",
    "Create a new key pair and make its public key available to your apps. New tokens are still signed with the current key.",
  ],
  activate: [
    "Activate new key",
    "Start signing new tokens with the new key. Make sure your API services have refreshed their public keys. Existing tokens can still be verified.",
  ],
  retire: [
    "Retire old public key",
    "Remove the old public key. Make sure all tokens signed with it have expired first.",
  ],
};
export function Keys({ initial, api }) {
  const [state, set] = useState(initial),
    [busy, lock] = useState(false),
    [error, show] = useState(false),
    [open, toggle] = useState(false),
    [now, time] = useState(Date.now()),
    [algorithm, selectAlgorithm] = useState(null);
  useEffect(() => {
    const timer = setInterval(() => time(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  if (!state.available)
    return (
      <LayerCard className="box">
        {state.denied
          ? "You do not have permission to manage signing keys."
          : "Signing key management is not enabled. Follow the key management setup guide to enable rotation."}
      </LayerCard>
    );
  const [label, hint] = actions[state.nextOp] || [];
  const choosesAlgorithm = ["stage", "replace"].includes(state.nextOp);
  const selectedAlgorithm =
    algorithm ?? state.activeAlgorithm ?? DEFAULT_SIGNING_ALGORITHM;
  const wait = Math.max(0, Math.ceil((state.after - now) / 1000));
  async function run() {
    lock(true);
    show(false);
    try {
      set(
        await api("/api/keys", {
          op: state.nextOp,
          revision: state.revision,
          ...(choosesAlgorithm ? { algorithm: selectedAlgorithm } : {}),
        }),
      );
      selectAlgorithm(null);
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
        <h2>Signing key status</h2>
        <Badge variant="outline">
          {
            {
              empty: "Not set up",
              incompatible: "Replacement required",
              ready: "Active",
              staged: "New key ready",
              overlap: "Both keys available",
            }[state.phase]
          }
        </Badge>
      </div>
      <p>
        All apps use the same signing keys. Only public key IDs are shown here,
        never private keys.
      </p>
      {[
        ["Current signing key", state.active, state.activeAlgorithm],
        [
          state.phase === "staged"
            ? "Next signing key"
            : "Previous signing key",
          state.secondary,
          state.secondaryAlgorithm,
        ],
      ].map(
        ([title, id, alg]) =>
          id && (
            <div key={id} style={{ marginBottom: 16 }}>
              <small>
                {title} {alg && <Badge variant="outline">{alg}</Badge>}
              </small>
              <br />
              <code style={{ overflowWrap: "anywhere" }}>{id}</code>
            </div>
          ),
      )}
      <hr />
      {label ? (
        <>
          <p>{hint}</p>
          <div className="flex flex-col items-start gap-3 sm:flex-row sm:flex-wrap sm:items-end">
            {choosesAlgorithm && (
              <div className="w-full min-w-0 sm:w-auto sm:max-w-full">
                <Select
                  label="Signing algorithm"
                  value={selectedAlgorithm}
                  onValueChange={(value) => value && selectAlgorithm(value)}
                  items={SIGNING_ALGORITHMS.map((value) => ({
                    value,
                    label:
                      value +
                      (value === "RS256" ? " (compatible)" : " (post-quantum)"),
                  }))}
                  className="w-full"
                  disabled={busy}
                />
              </div>
            )}
            <Button
              variant="primary"
              disabled={busy || !!wait || error}
              onClick={() => toggle(true)}
            >
              {label}
            </Button>
          </div>
          {wait > 0 && (
            <p role="timer">
              Available at {new Date(state.after).toLocaleString("en-US")} (
              {wait} seconds remaining)
            </p>
          )}
          <LayerDialog.Root open={open} onOpenChange={toggle}>
            <LayerDialog.Content>
              <LayerDialog.Title>{label}?</LayerDialog.Title>
              <LayerDialog.Description>
                {hint}
                {choosesAlgorithm
                  ? " Selected algorithm: " + selectedAlgorithm + "."
                  : ""}
              </LayerDialog.Description>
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
          Your signing keys are ready. Enable managed key mode in your
          deployment settings and refresh to continue.
        </p>
      )}
      {error && (
        <p role="alert">
          Could not confirm the change. Refresh to check the current key status.
        </p>
      )}
    </LayerCard>
  );
}
