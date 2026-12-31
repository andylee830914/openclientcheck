export const DEFAULT_TTL = 1800;
export const RATE_PROFILES = Object.freeze([
  "low",
  "standard",
  "high",
  "very_high",
  "maximum",
]);
export const legacyProfile = (rpm) =>
  rpm === 10 ? "low" : rpm === 60 ? "high" : "standard";

export function validPolicy({ ttl, mode, rate_profile, refresh }) {
  return (
    Number.isInteger(ttl) &&
    ttl >= 120 &&
    ttl <= 3600 &&
    typeof refresh === "boolean" &&
    ["enforce", "monitor"].includes(mode) &&
    RATE_PROFILES.includes(rate_profile)
  );
}
export function staticPolicy(e) {
  if (
    e.RATE_PROFILE === undefined &&
    e.EXCHANGE_RPM !== undefined &&
    ![10, 30, 60].includes(Number(e.EXCHANGE_RPM))
  )
    throw Error("Invalid legacy policy");
  const ttl = Number(e.TOKEN_TTL_SECONDS ?? DEFAULT_TTL),
    rate_profile =
      e.RATE_PROFILE ?? legacyProfile(Number(e.EXCHANGE_RPM ?? 30)),
    mode = e.CHECK_MODE ?? "enforce";
  const flag = String(e.AUTO_REFRESH ?? false);
  const refresh = flag === "true";
  if (
    !["true", "false"].includes(flag) ||
    !validPolicy({ ttl, rate_profile, mode, refresh })
  )
    throw Error("Invalid policy");
  return {
    ...e,
    TTL: ttl,
    RATE_PROFILE: rate_profile,
    MODE: mode,
    AUTO_REFRESH: refresh,
  };
}
