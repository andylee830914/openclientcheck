import { initializeApp } from "firebase/app";
import { initializeAppCheck, getToken } from "firebase/app-check";
import { createClientCheck } from "@openclientcheck/web";
import {
  OpenClientCheckProvider,
  getOpenClientCheckLimitedUseToken,
} from "@openclientcheck/firebase";
import { createRequestVerifier, verifier } from "@openclientcheck/server";
import {
  openClientCheck,
  type OpenClientCheckVariables,
} from "@openclientcheck/hono";
import { Hono } from "hono";
const issuer = "https://check.example.com";
const appId = "viewer";
const provider = new OpenClientCheckProvider({ issuer, appId });
const appCheck = initializeAppCheck(initializeApp({ appId: "example" }), {
  provider,
});
const normal: Promise<{ token: string }> = getToken(appCheck);
const limited: Promise<{ token: string }> = getOpenClientCheckLimitedUseToken(
  provider,
  "notebook.generate",
);
const client = createClientCheck({ issuer, appId });
const token: Promise<string> = client.getToken();
const verify = createRequestVerifier({
  issuer,
  appId,
  origins: ["https://app.example.com"],
  headerName: "X-Firebase-AppCheck",
});
const app = new Hono<{ Variables: OpenClientCheckVariables }>();
app.use(
  "/api/*",
  openClientCheck({ issuer, appId, origins: ["https://app.example.com"] }),
);
app.get("/api/data", (c) => c.json({ app: c.get("openclientcheck").aud }));
void [normal, limited, token, verify, verifier];
