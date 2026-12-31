// Require the actual website address for a production deployment.
const value = process.env.DOCS_SITE_URL;
try {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.origin !== value || /(^|\.)example\.(com|org|net)$/.test(url.hostname) || url.hostname.endsWith(".example")) throw Error();
} catch {
  console.error("Set DOCS_SITE_URL to the site's exact HTTPS origin, without a trailing slash.");
  process.exit(1);
}
