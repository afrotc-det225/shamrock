import { browserOrigin } from "./public-hostname.mjs";
export { schoolForEmail } from "../../../.build/v3/packages/domain/src/school-account.js";
import { EncryptJWT, jwtDecrypt } from "jose";
import { createHash } from "node:crypto";
const key = (env) =>
  createHash("sha256")
    .update("SHAMROCK cadet session\0")
    .update(env.GOOGLE_CLIENT_SECRET)
    .digest();

export function sealSchoolEmail(email, env, tokenHash, identity = {}, expires = Date.now() + 8 * 3600000) {
  return new EncryptJWT({ email, signInEmail:identity.signInEmail||email, method:identity.authMethod||null, verifiedAt:identity.verifiedAt||null, passwordVersion:identity.passwordVersion||null })
    .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
    .setAudience(browserOrigin(env))
    .setSubject(tokenHash)
    .setExpirationTime(Math.floor(expires / 1000))
    .encrypt(key(env));
}
export async function readSchoolIdentity(value, env, tokenHash) {
  if (!value || value.length > 1600) return null;
  try {
    const { payload } = await jwtDecrypt(value, key(env), {
      audience: browserOrigin(env),
      subject: tokenHash,
      keyManagementAlgorithms: ["dir"],
      contentEncryptionAlgorithms: ["A256GCM"],
    });
    return typeof payload.email === "string" ? payload : null;
  } catch {
    return null;
  }
}

export async function readSchoolEmail(value,env,tokenHash) {
  return (await readSchoolIdentity(value,env,tokenHash))?.email || null;
}
