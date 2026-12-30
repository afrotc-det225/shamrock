import { createRemoteJWKSet, decodeJwt, jwtVerify } from "jose";
import { schoolForEmail } from "./school-account.mjs";
import { PanelError } from "../errors.mjs";

const guid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const issuerBase = "https://login.microsoftonline.com/";
const remoteKeys = createRemoteJWKSet(new URL(issuerBase + "organizations/discovery/v2.0/keys"), {timeoutDuration:10000});

// Microsoft adds a signing-key issuer to JWKS. Check it as well as the JWT issuer;
// a tenant-specific key must never authenticate an account in another tenant.
export function microsoftKeyIssuer(keyIssuer, tenant) {
  return typeof keyIssuer === "string" &&
    keyIssuer.replace("{tenantid}", tenant) === issuerBase + tenant + "/v2.0";
}
export function microsoftSigningKeys(tenant, remote = remoteKeys) {
  return async (header, token) => {
    const key = await remote(header, token);
    const matching = remote.jwks()?.keys.filter(candidate => candidate.kid === header.kid && candidate.kty === "RSA" &&
      (!candidate.use || candidate.use === "sig") && (!candidate.alg || candidate.alg === "RS256"));
    if (!matching?.length || matching.some(candidate => !microsoftKeyIssuer(candidate.issuer, tenant)))
      throw new Error("Invalid Microsoft signing-key issuer");
    return key;
  };
}

export async function verifyMicrosoftIdentity(token, clientId, nonce, jwks) {
  // Decode only to construct an expected issuer on Microsoft's fixed host. Nothing
  // from the unverified token chooses a URL, account binding or permission.
  const tenant = decodeJwt(token).tid;
  if (typeof tenant !== "string" || !guid.test(tenant) || tenant === "9188040d-6c67-4c5b-b112-36a304b66dad")
    throw new PanelError("INVALID_IDENTITY", "Use your Microsoft school account.", 401);
  const {payload} = await jwtVerify(token, jwks || microsoftSigningKeys(tenant), {
    issuer: issuerBase + tenant + "/v2.0", audience:clientId,
    algorithms:["RS256"], clockTolerance:30, maxTokenAge:"10m",
  });
  const email = typeof payload.email === "string" ? payload.email.toLowerCase() : "";
  if (payload.tid !== tenant || typeof payload.oid !== "string" || !guid.test(payload.oid) ||
      typeof payload.sub !== "string" || !payload.sub || payload.sub.length > 255 ||
      payload.ver !== "2.0" || payload.nonce !== nonce || typeof payload.exp !== "number" ||
      payload.xms_edov !== true || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
      !schoolForEmail(email))
    throw new PanelError("INVALID_IDENTITY", "Your Microsoft school account could not be verified.", 401);
  // Persist the immutable, tenant-scoped object ID, never UPN/preferred_username.
  return {subject:`microsoft.${tenant}.${payload.oid}`, schoolEmail:email, ownedEmail:email, claimedSchoolEmail:email};
}
