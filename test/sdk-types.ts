import { initializeApp } from "firebase/app";
import { initializeAppCheck, getToken } from "firebase/app-check";
import { createAppCheck } from "@edgecheck/web";
import {
  EdgeCheckProvider,
  getEdgeCheckLimitedUseToken,
} from "@edgecheck/firebase";
import { createRequestVerifier, verifier } from "@edgecheck/server";
import { edgeCheck, type EdgeCheckVariables } from "@edgecheck/hono";
import { Hono } from "hono";
const issuer = "https://check.example.com";
const appId = "viewer";
const provider = new EdgeCheckProvider({ issuer, appId });
const appCheck = initializeAppCheck(initializeApp({ appId: "example" }), {
  provider,
});
const normal: Promise<{ token: string }> = getToken(appCheck);
const limited: Promise<{ token: string }> = getEdgeCheckLimitedUseToken(
  provider,
  "notebook.generate",
);
const client = createAppCheck({ issuer, appId });
const token: Promise<string> = client.getToken();
const verify = createRequestVerifier({
  issuer,
  appId,
  origins: ["https://app.example.com"],
  headerName: "X-Firebase-AppCheck",
});
const app = new Hono<{ Variables: EdgeCheckVariables }>();
app.use(
  "/api/*",
  edgeCheck({ issuer, appId, origins: ["https://app.example.com"] }),
);
app.get("/api/data", (c) => c.json({ app: c.get("edgecheck").aud }));
void [normal, limited, token, verify, verifier];
