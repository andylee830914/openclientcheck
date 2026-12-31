import React, { useState } from "react";
import {
  Tabs,
  Input,
  LayerCard,
  Switch,
  Button,
  Badge,
  Select,
} from "@cloudflare/kumo";
const blank = {
  provider: "turnstile",
  id: "",
  origins: "",
  enabled: true,
  debug: false,
  revision: 0,
  mode: "enforce",
  ttl: 1800,
  rate_profile: "standard",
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
        <h2>Single-app mode</h2>Settings are managed by the Worker
        configuration. Apply D1 migrations and bind DB to both Workers to manage
        multiple apps.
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
      show("Updated");
    } catch {
      show(
        "Update failed. Check the origins or refresh to confirm the settings.",
      );
    } finally {
      lock(false);
    }
  }
  return (
    <>
      <LayerCard className="box">
        <h2>{draft.revision ? "Edit application" : "Register application"}</h2>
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
            label="Allowed origins (comma-separated)"
            placeholder="https://viewer.example.com"
            value={draft.origins}
            onChange={(e) => edit({ ...draft, origins: e.target.value })}
          />
          <div>Attestation provider</div>
          <Tabs
            className="w-fit max-w-full justify-self-start"
            aria-label="Attestation provider"
            value={draft.provider}
            onValueChange={(provider) => edit({ ...draft, provider })}
            tabs={[
              { value: "turnstile", label: "Turnstile" },
              { value: "custom", label: "Custom provider" },
            ]}
          />
          {draft.provider === "custom" && (
            <small>
              Configure the CUSTOM_PROVIDER service binding and pin the custom
              provider in your backend verifier.
            </small>
          )}
          <Input
            label="Token lifetime (120–3600 seconds)"
            type="number"
            min={120}
            max={3600}
            value={draft.ttl}
            onChange={(e) => edit({ ...draft, ttl: Number(e.target.value) })}
          />
          <Switch
            label="Auto-refresh at half the token lifetime by default"
            checked={draft.refresh}
            onCheckedChange={(refresh) => edit({ ...draft, refresh })}
          />
          <Select
            label="Traffic profile"
            value={draft.rate_profile}
            onValueChange={(rate_profile) =>
              rate_profile && edit({ ...draft, rate_profile })
            }
            items={Object.entries(data.traffic?.profiles ?? {}).map(
              ([value, profile]) => ({
                value,
                label: `${profile.label} · ${profile.ip.toLocaleString("en-US")} / IP · ${profile.app.toLocaleString("en-US")} / app`,
              }),
            )}
            disabled={!data.traffic}
            description={
              data.traffic
                ? `Requests/minute per Cloudflare location. Issuer ceilings: ${data.traffic.ceilings.ip.toLocaleString("en-US")} / IP and ${data.traffic.ceilings.issuer.toLocaleString("en-US")} total.`
                : "Sync the issuer configuration with the Admin installer to show actual limits."
            }
          />
          <div>Regular API verification mode</div>
          <Tabs
            className="w-fit max-w-full justify-self-start"
            aria-label="Regular API verification mode"
            value={draft.mode}
            tabs={[
              { value: "enforce", label: "Enforce" },
              { value: "monitor", label: "Monitor" },
            ]}
            onValueChange={(mode) => edit({ ...draft, mode })}
          />
          {draft.mode === "monitor" && (
            <small role="alert">
              Failed regular checks are allowed. Limited-use tokens always
              require verification.
            </small>
          )}
          <Switch
            label="Enable app"
            checked={draft.enabled}
            onCheckedChange={(enabled) => edit({ ...draft, enabled })}
          />
          <Switch
            label="Allow debug tokens"
            checked={draft.debug}
            onCheckedChange={(debug) => edit({ ...draft, debug })}
          />
          <small>
            Configure credentials on the issuer first. Editing this app revokes
            all its debug secrets. Previously issued tokens remain valid until
            expiry.
          </small>
          <div className="tools">
            <Button
              variant="primary"
              type="submit"
              disabled={busy || !draft.id || !draft.origins}
            >
              {draft.revision ? "Save changes" : "Register app"}
            </Button>
            {!!draft.revision && (
              <Button type="button" onClick={() => change(blank)}>
                Cancel
              </Button>
            )}
          </div>
        </form>
        <div role="status">{message}</div>
        {secret && (
          <section>
            <h2>Copy now. Expires in one hour.</h2>
            <code style={{ overflowWrap: "anywhere" }}>{secret}</code>{" "}
            <Button onClick={() => reveal("")}>Hide</Button>
          </section>
        )}
      </LayerCard>
      {!data.apps.length && <p>No registered applications.</p>}
      {data.apps.map((d) => (
        <LayerCard className="box" key={d.id}>
          <div className="line">
            <b>
              {d.id} · {d.provider} · {d.ttl} sec ·{" "}
              {data.traffic?.profiles?.[d.rate_profile]?.label ??
                d.rate_profile}{" "}
              · {d.mode === "enforce" ? "Enforce" : "Monitor"}{" "}
              <Badge variant={d.enabled ? "success" : "neutral"}>
                {d.enabled ? "Enabled" : "Disabled"}
              </Badge>
            </b>
            <Button disabled={busy} onClick={() => change(d)}>
              Edit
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
              Create debug token
            </Button>
          )}
          {data.tokens
            .filter((t) => t.app === d.id)
            .map((t) => (
              <div className="line reason" key={t.id}>
                <small>
                  {t.id.slice(0, 8)} ·{" "}
                  {new Date(t.expires).toLocaleString("en-US")} expires
                </small>
                <Button
                  disabled={busy}
                  onClick={() => send({ op: "revoke", id: d.id, token: t.id })}
                >
                  Revoke
                </Button>
              </div>
            ))}
        </LayerCard>
      ))}
    </>
  );
}
