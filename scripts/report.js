import { summarize } from "../apps/admin/src/summary.js";
const { CF_ACCOUNT_ID, CF_ANALYTICS_TOKEN } = process.env;
if (!/^[a-f0-9]{32}$/i.test(CF_ACCOUNT_ID) || !CF_ANALYTICS_TOKEN)
  throw Error("Set CF_ACCOUNT_ID and CF_ANALYTICS_TOKEN");
const response = await fetch(
  "https://api.cloudflare.com/client/v4/accounts/" +
    CF_ACCOUNT_ID +
    "/analytics_engine/sql",
  {
    method: "POST",
    redirect: "error",
    headers: { Authorization: "Bearer " + CF_ANALYTICS_TOKEN },
    body: `SELECT blob1,blob2,blob3,blob4,blob5,SUM(_sample_interval) AS events
FROM openclientcheck_events WHERE timestamp >= NOW() - INTERVAL '1' DAY
GROUP BY blob1,blob2,blob3,blob4,blob5 FORMAT JSON`,
  },
);
if (!response.ok)
  throw Error("Analytics query failed: HTTP " + response.status);
const { data } = await response.json();
console.log("Last 24 hours · estimated counts");
console.table(summarize(data));
