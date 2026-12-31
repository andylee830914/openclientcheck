import { initializeApp } from "firebase/app";
import { initializeAppCheck, getToken } from "firebase/app-check";
import {
  OpenClientCheckProvider,
  getOpenClientCheckLimitedUseToken,
} from "@openclientcheck/firebase";

// The dedicated name prevents any reuse of an existing Firebase App Check cache.
const app = initializeApp(
  { appId: "1:123:web:openclientcheck-staging", apiKey: "staging-fixture-key" },
  "openclientcheck-staging-" + location.hostname,
);
const provider = new OpenClientCheckProvider({
  issuer: location.origin,
  appId: "staging-viewer",
  container: "#widget",
});
const appCheck = initializeAppCheck(app, {
  provider,
  isTokenAutoRefreshEnabled: false,
});
const output = document.querySelector("#result");
const buttons = Array.from(document.querySelectorAll("button"));
const limitedButton = document.getElementById("limited");
let managed = false;
try {
  const response = await fetch("/staging/info", { cache: "no-store" });
  if (response.ok) managed = (await response.json()).managed === true;
} catch {}
limitedButton.disabled = !managed;
const call = (path, token, method = "GET") =>
  fetch(path, {
    method,
    cache: "no-store",
    headers: { "X-Firebase-AppCheck": token },
  });
function action(id, run) {
  document.getElementById(id).onclick = async () => {
    buttons.forEach((button) => (button.disabled = true));
    output.textContent = "Verifying…";
    try {
      output.textContent = await run();
    } catch (error) {
      output.textContent = error.message || "Verification failed";
    } finally {
      buttons.forEach(
        (button) => (button.disabled = button === limitedButton && !managed),
      );
    }
  };
}
async function regular(force) {
  const { token } = await getToken(appCheck, force);
  const first = await call("/staging/compat", token);
  const cached = await getToken(appCheck, false);
  const second = await call("/staging/compat", cached.token);
  if (!first.ok || !second.ok || token !== cached.token)
    throw Error("Compatibility check failed");
  return (
    "API: HTTP " +
    first.status +
    "\nCached token: HTTP " +
    second.status +
    "\nSame reusable proof: yes"
  );
}
action("regular", () => regular(false));
action("refresh", async () => {
  const before = await getToken(appCheck, false);
  const refreshed = await getToken(appCheck, true);
  if (before.token === refreshed.token)
    throw Error("Force refresh did not issue a new proof");
  return "New proof: yes\n" + (await regular(false));
});
action("limited", async () => {
  const { token } = await getOpenClientCheckLimitedUseToken(
    provider,
    "staging.replay",
  );
  const first = await call("/staging/limited", token, "POST");
  const second = await call("/staging/limited", token, "POST");
  if (
    first.status !== 200 ||
    second.status !== 401 ||
    (await second.json()).result !== "replayed"
  )
    throw Error("Replay check failed");
  return "First use: HTTP 200\nSecond use: HTTP 401 (replayed)";
});
