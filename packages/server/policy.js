export function validPolicy({ ttl, mode, rpm, refresh }) {
  return (
    Number.isInteger(ttl) &&
    ttl >= 120 &&
    ttl <= 3600 &&
    typeof refresh === "boolean" &&
    ["enforce", "monitor"].includes(mode) &&
    [10, 30, 60].includes(rpm)
  );
}
export function staticPolicy(e) {
  const ttl = Number(e.TOKEN_TTL_SECONDS ?? 600),
    rpm = Number(e.EXCHANGE_RPM ?? 30),
    mode = e.CHECK_MODE ?? "enforce";
  const flag = String(e.AUTO_REFRESH ?? false);
  const refresh = flag === "true";
  if (
    !["true", "false"].includes(flag) ||
    !validPolicy({ ttl, rpm, mode, refresh })
  )
    throw Error("Invalid policy");
  return { ...e, TTL: ttl, RPM: rpm, MODE: mode, AUTO_REFRESH: refresh };
}
