import React, { useState } from "react";
import {
  Tabs,
  Field,
  Input,
  TagInput,
  LayerCard,
  Switch,
  Button,
  Badge,
  Select,
} from "@cloudflare/kumo";
import { RATE_PROFILES } from "../../../packages/server/policy.js";

function validWebsiteOrigin(value, accepted) {
  try {
    const url = new URL(value);
    return (
      [...accepted, value].join(",").length <= 4096 &&
      url.origin === value &&
      (url.protocol === "https:" ||
        (url.protocol === "http:" &&
          ["localhost", "127.0.0.1"].includes(url.hostname)))
    );
  } catch {
    return false;
  }
}
const originHelp =
  "Enter an exact HTTPS origin without a path or trailing slash. HTTP is allowed for localhost or 127.0.0.1 only. The full list must be at most 4,096 characters.";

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
    [busy, lock] = useState(false),
    [originError, setOriginError] = useState(""),
    [originInputKey, resetOriginInput] = useState(0);
  if (!data.managed)
    return (
      <LayerCard className="box">
        <h2>Single-app mode</h2>
        <p>
          Your app is managed in the deployment configuration. To manage multiple
          apps here, set up a shared application database using the deployment guide.
        </p>
      </LayerCard>
    );
  const change = (d) => {
    setOriginError("");
    resetOriginInput((key) => key + 1);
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
      if (payload.op === "save") {
        edit(blank);
        setOriginError("");
        resetOriginInput((key) => key + 1);
      }
      const next = await api("/api/apps");
      set(next);
      show("Updated");
    } catch {
      show(
        "Could not update the app. Check the app settings and try again.",
      );
    } finally {
      lock(false);
    }
  }
  return (
    <>
      <LayerCard className="box">
        <h2>{draft.revision ? "Edit app" : "Register app"}</h2>
        <form
          className="appform"
          onSubmit={(e) => {
            e.preventDefault();
            const input = e.currentTarget.querySelector("[data-origin-input]");
            const pending = (input?.value ?? "")
              .split(/[,\n]+/)
              .map((origin) => origin.trim())
              .filter(Boolean);
            const origins = [
              ...new Set([
                ...new FormData(e.currentTarget).getAll("origins").map(String),
                ...pending,
              ]),
            ];
            if (
              !origins.length ||
              origins.length > 99 ||
              !origins.every((origin, index) =>
                validWebsiteOrigin(origin, origins.slice(0, index)),
              )
            ) {
              setOriginError(
                origins.length > 99
                  ? "You can add up to 99 website origins."
                  : origins.length
                    ? originHelp
                    : "Add at least one website origin.",
              );
              input?.focus();
              return;
            }
            send({ ...draft, origins: origins.join(","), op: "save" });
          }}
        >
          <Input
            label="App ID"
            placeholder="viewer"
            value={draft.id}
            disabled={!!draft.revision}
            onChange={(e) => edit({ ...draft, id: e.target.value })}
          />
          <TagInput
            key={originInputKey}
            name="origins"
            data-origin-input=""
            label="Allowed website origins"
            description="Enter a website origin and press Enter, or paste several at once. Include https:// with no path or trailing slash."
            placeholder="https://viewer.example.com"
            autoComplete="off"
            inputMode="url"
            required
            value={draft.origins
              .split(",")
              .map((origin) => origin.trim())
              .filter(Boolean)}
            error={originError || undefined}
            onChange={() => setOriginError("")}
            onValueChange={(origins) => {
              setOriginError("");
              edit({ ...draft, origins: origins.join(",") });
            }}
            validateValue={validWebsiteOrigin}
            maxValues={99}
            labels={{
              invalidValue: () => originHelp,
              maxValuesReached: (max) => `You can add up to ${max} website origins.`,
            }}
          />
          <Field
            label="Verification provider"
            description={
              draft.provider === "custom"
                ? "Set up your custom verification provider and configure your backend to accept its tokens before enabling this app."
                : undefined
            }
          >
            <Tabs
              className="w-fit max-w-full justify-self-start"
              aria-label="Verification provider"
              value={draft.provider}
              onValueChange={(provider) => edit({ ...draft, provider })}
              tabs={[
                { value: "turnstile", label: "Turnstile" },
                { value: "custom", label: "Custom provider" },
              ]}
            />
          </Field>
          <Input
            label="Token lifetime (120–3600 seconds)"
            type="number"
            min={120}
            max={3600}
            value={draft.ttl}
            onChange={(e) => edit({ ...draft, ttl: Number(e.target.value) })}
          />
          <Switch
            label="Refresh tokens automatically by default"
            checked={draft.refresh}
            onCheckedChange={(refresh) => edit({ ...draft, refresh })}
          />
          <Select
            label="Traffic profile"
            value={draft.rate_profile}
            onValueChange={(rate_profile) =>
              rate_profile && edit({ ...draft, rate_profile })
            }
            items={RATE_PROFILES.filter(
              (value) => data.traffic?.profiles?.[value],
            ).map((value) => {
              const profile = data.traffic.profiles[value];
              return {
                value,
                label: `${profile.label} · ${profile.ip.toLocaleString("en-US")} / IP · ${profile.app.toLocaleString("en-US")} / app`,
              };
            })}
            disabled={!data.traffic}
            description={
              data.traffic
                ? `Requests per minute at each Cloudflare location. Maximum for this deployment: ${data.traffic.ceilings.ip.toLocaleString("en-US")} per IP and ${data.traffic.ceilings.issuer.toLocaleString("en-US")} across all apps.`
                : "Traffic limits are unavailable. Sync the admin and verification service settings."
            }
          />
          <Field
            label="API protection mode"
            description={
              draft.mode === "monitor" ? (
                <span role="alert">
                  Monitor checks regular requests without blocking those that fail.
                  Limited-use tokens still require verification.
                </span>
              ) : (
                "Enforce blocks requests that fail verification."
              )
            }
          >
            <Tabs
              className="w-fit max-w-full justify-self-start"
              aria-label="API protection mode"
              value={draft.mode}
              tabs={[
                { value: "enforce", label: "Enforce" },
                { value: "monitor", label: "Monitor" },
              ]}
              onValueChange={(mode) => edit({ ...draft, mode })}
            />
          </Field>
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
            Set up the app's credentials in the verification service before
            registering it. Saving changes revokes existing debug tokens for
            this app. Verification tokens already issued remain valid until
            they expire.
          </small>
          <div className="tools">
            <Button
              variant="primary"
              type="submit"
              // Keep the tag draft in place until submit. Committing it on blur
              // can wrap onto another line and move the button mid-click.
              onPointerDown={(event) => {
                if (document.activeElement?.hasAttribute("data-origin-input"))
                  event.preventDefault();
              }}
              disabled={busy || !draft.id}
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
            <h2>Copy your debug token</h2>
            <p>This token expires in one hour. Copy it before closing this message.</p>
            <code style={{ overflowWrap: "anywhere" }}>{secret}</code>{" "}
            <Button onClick={() => reveal("")}>Hide</Button>
          </section>
        )}
      </LayerCard>
      {!data.apps.length && <p>No apps registered.</p>}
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
                  Expires {new Date(t.expires).toLocaleString("en-US")}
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
