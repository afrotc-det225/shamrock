import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { schoolForEmail } from "./school-account.mjs";

const hash = text => createHash("sha256").update(text).digest("hex");
const prefix = "school-accounts:v1:";
const validEmail = email => typeof email === "string" && email === email.trim().toLowerCase() &&
  email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && schoolForEmail(email);
const fail = (code,message,status=400) => { throw Object.assign(new Error(message),{code,status}); };
export function passwordIssue(password) {
  if (typeof password !== "string" || [...password].length < 15 || [...password].length > 128 || Buffer.byteLength(password)>512)
    return "Use a password with 15–128 characters. A passphrase works well.";
  if (/^(.)\1+$/.test(password) || /^(password|123456|qwerty|letmein|shamrock|notredame)[\d\W]*$/i.test(password))
    return "Choose a less predictable password or passphrase.";
  return null;
}
export const passwordParameters = Object.freeze({N:32768,r:8,p:3,maxmem:64*1024*1024});
// OWASP's scrypt N=2^15,r=8,p=3 profile. Hashing runs in the private
// Durable Object, with one derivation at a time, outside the request Worker.
export async function derivePassword(password,salt,pepper) {
  const input=createHmac("sha256",pepper).update("SHAMROCK password\0").update(password).digest();
  return new Promise((resolve,reject)=>scrypt(input,Buffer.from(salt,"base64url"),64,passwordParameters,
    (error,key)=>error?reject(error):resolve(key.toString("base64url"))));
}

export class SchoolAccounts {
  constructor(storage,pepper,{derive=derivePassword,now=()=>Date.now()}={}) {
    this.storage=storage;this.pepper=pepper;this.derive=derive;this.now=now;this.queue=Promise.resolve();this.waiting=0;
  }
  async run(input) {
    // Independent reads and signature preferences can run while a password is being hashed.
    if(["resolve","status","version","signatureMiddleName"].includes(input?.op)) {
      try{return {ok:true,value:await this.operation(input)};}
      catch(e){return {ok:false,code:e.code||"AUTH_STORE_UNAVAILABLE",message:e.code?e.message:"Sign-in is temporarily unavailable.",status:e.status||503};}
    }
    if(this.waiting>=16)return {ok:false,code:"SIGN_IN_LIMIT",message:"Sign-in is busy. Please try again shortly.",status:429};
    this.waiting++;
    const task=this.queue.then(()=>this.operation(input));
    this.queue=task.catch(()=>{});
    try{return {ok:true,value:await task};}
    catch(e){return {ok:false,code:e.code||"AUTH_STORE_UNAVAILABLE",message:e.code?e.message:"Sign-in is temporarily unavailable.",status:e.status||503};}
    finally{this.waiting--;}
  }
  key(kind,email){return prefix+kind+":"+hash(email);}
  async resolve(email) {
    if(!validEmail(email))fail("INVALID_EMAIL","Use your school email address.");
    const row=await this.storage.get(this.key("email",email));
    return row?.canonicalEmail || email;
  }
  async limited(kind,key,max,window=600000) {
    const now=this.now(),bucket=prefix+"limit:"+String(Math.floor(now/window)*window).padStart(14,"0")+":"+kind+":"+hash(key);
    const saved=await this.storage.get(bucket);
    if((saved?.attempts||0)>=max)fail("SIGN_IN_LIMIT","Please wait a few minutes before trying again.",429);
    await this.storage.put(bucket,{attempts:(saved?.attempts||0)+1,expires:now+window});
  }
  async operation(input) {
    if(!input || typeof input!=="object")fail("INVALID_REQUEST","Invalid account request.");
    if(input.op==="cleanup") {
      for(const kind of ["limit:","proof:"]) {
        const rows=await this.storage.list({prefix:prefix+kind,limit:1000});
        const expired=[...rows].filter(([,row])=>typeof row.expires==="number" && row.expires<this.now()).map(([key])=>key);
        for(let i=0;i<expired.length;i+=128)await this.storage.delete(expired.slice(i,i+128));
      }
      return {};
    }
    const canonicalEmail=await this.resolve(input.email);
    if(input.op==="resolve")return {canonicalEmail};
    if(input.op==="signatureMiddleName") {
      const key=this.key("signature-middle-name",canonicalEmail);
      if(!Object.hasOwn(input,"middleName"))return {middleName:await this.storage.get(key) ?? ""};
      if(typeof input.middleName!=="string" || input.middleName.length>80 || /[\u0000-\u001f\u007f]/.test(input.middleName))
        fail("INVALID_REQUEST","Enter a middle name or initial of up to 80 characters.");
      const middleName=input.middleName.trim();
      if(middleName)await this.storage.put(key,middleName);
      else await this.storage.delete(key);
      return {middleName};
    }
    const credentialKey=this.key("password",canonicalEmail);
    const credential=await this.storage.get(credentialKey);
    if(input.op==="status") {
      const row=await this.storage.get(this.key("owner",canonicalEmail));
      return {canonicalEmail,emails:row?.emails||[canonicalEmail],hasPassword:!!credential,version:credential?.version||0};
    }
    if(input.op==="version")return {version:credential?.version||0};
    if(input.op==="alias") {
      if(!validEmail(input.alias))fail("INVALID_EMAIL","Use your school email address.");
      const key=this.key("email",input.alias),existing=await this.storage.get(key);
      if(existing && existing.canonicalEmail!==canonicalEmail) {
        const source=await this.storage.get(this.key("owner",input.alias));
        if(!input.mergeVerified || existing.canonicalEmail!==input.alias || (source?.emails||[input.alias]).length!==1)
          fail("EMAIL_IN_USE","That email already belongs to another account.",409);
        await this.storage.delete([this.key("password",input.alias),this.key("owner",input.alias)]);
      }
      const row=await this.storage.get(this.key("owner",canonicalEmail))||{emails:[canonicalEmail]};
      if(!row.emails.includes(input.alias) && row.emails.length>=5)fail("EMAIL_LIMIT","This account already has five sign-in emails.",409);
      const emails=[...new Set([...row.emails,input.alias])];
      await this.storage.put({[key]:{canonicalEmail},[this.key("owner",canonicalEmail)]:{emails}});
      return {canonicalEmail,emails};
    }
    if(!this.pepper || this.pepper.length<32)fail("PASSWORD_NOT_CONFIGURED","Password sign-in is temporarily unavailable.",503);
    if(input.op==="passwordLogin") {
      if(typeof input.password!=="string" || Buffer.byteLength(input.password)>512)fail("INVALID_CREDENTIALS","Email or password is incorrect.",401);
      await this.limited("password-global","all",500);
      await this.limited("password-ip",String(input.ip||"unknown"),20);
      await this.limited("password-email",canonicalEmail,10);
      const salt=credential?.salt||createHmac("sha256",this.pepper).update("dummy\0"+canonicalEmail).digest("base64url");
      const derived=await this.derive(input.password,salt,this.pepper);
      const actual=Buffer.from(derived,"base64url"),expected=credential?Buffer.from(credential.hash,"base64url"):Buffer.alloc(64);
      if(!timingSafeEqual(actual,expected)||!credential)fail("INVALID_CREDENTIALS","Email or password is incorrect.",401);
      return {canonicalEmail,version:credential.version};
    }
    if(input.op==="passwordSet") {
      const issue=passwordIssue(input.password);if(issue)fail("INVALID_PASSWORD",issue);
      if(typeof input.proofId!=="string" || !/^[a-f0-9]{64}$/.test(input.proofId))fail("REVERIFY_EMAIL","Verify your school email again.",403);
      const proofKey=prefix+"proof:"+input.proofId;
      const fingerprint=createHmac("sha256",this.pepper).update("setup\0").update(input.password).digest("hex");
      const proof=await this.storage.get(proofKey);
      if(proof) {
        if(proof.fingerprint===fingerprint && proof.email===canonicalEmail && proof.version===credential?.version)return {canonicalEmail,version:credential.version};
        fail("REVERIFY_EMAIL","Verify your school email again before changing the password.",403);
      }
      await this.limited("password-set",canonicalEmail,5,3600000);
      const salt=randomBytes(32).toString("base64url"),derived=await this.derive(input.password,salt,this.pepper);
      const version=(credential?.version||0)+1;
      const owner=await this.storage.get(this.key("owner",canonicalEmail))||{emails:[canonicalEmail]};
      await this.storage.put({[credentialKey]:{version,salt,hash:derived,kdf:"scrypt-32768-8-3",updatedAt:this.now()},
        [proofKey]:{fingerprint,email:canonicalEmail,version,expires:this.now()+600000},
        [this.key("email",canonicalEmail)]:{canonicalEmail},[this.key("owner",canonicalEmail)]:owner});
      return {canonicalEmail,version};
    }
    fail("INVALID_REQUEST","Unknown account action.");
  }
}
