// Only server configuration can choose the credential header. Never infer it
// from a client request or accept multiple alternative headers implicitly.
export function appCheckHeader(name = "X-App-Check") {
  if (typeof name !== "string" || !/^[-a-zA-Z0-9!#$%&'*+.^_`|~]+$/.test(name))
    throw Error("Invalid App Check header name");
  return name;
}
