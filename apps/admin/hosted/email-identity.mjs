import { createRemoteJWKSet, jwtVerify } from "jose";
import { schoolForEmail } from "./school-account.mjs";

const keySets = new Map();
export function emailAccessReady(env) {
  return typeof env.EMAIL_ACCESS_ISSUER === "string" &&
    /^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(env.EMAIL_ACCESS_ISSUER) &&
    typeof env.EMAIL_ACCESS_AUD === "string" && /^[a-f0-9]{64}$/.test(env.EMAIL_ACCESS_AUD);
}

// Only the configured OTP-only Access application can attest mailbox ownership.
// Never choose an issuer or signing-key URL from an unverified token.
export async function verifyEmailIdentity(token, env, jwks) {
  if (!emailAccessReady(env) || typeof token !== "string" || token.length > 16384)
    throw new Error("Invalid email identity");
  if (!jwks) {
    if (!keySets.has(env.EMAIL_ACCESS_ISSUER)) {
      if (keySets.size >= 4) keySets.clear();
      keySets.set(env.EMAIL_ACCESS_ISSUER, createRemoteJWKSet(
        new URL(env.EMAIL_ACCESS_ISSUER + "/cdn-cgi/access/certs"), {timeoutDuration:10000}));
    }
    jwks = keySets.get(env.EMAIL_ACCESS_ISSUER);
  }
  const {payload} = await jwtVerify(token, jwks, {
    issuer:env.EMAIL_ACCESS_ISSUER, audience:env.EMAIL_ACCESS_AUD,
    algorithms:["RS256"], clockTolerance:30, maxTokenAge:"15m",
  });
  const email = typeof payload.email === "string" ? payload.email.toLowerCase() : "";
  if (payload.type !== "app" || typeof payload.sub !== "string" || !payload.sub || payload.sub.length > 255 ||
      typeof payload.exp !== "number" || email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !schoolForEmail(email))
    throw new Error("Invalid school mailbox");
  return {schoolEmail:email};
}
