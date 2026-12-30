import assert from "node:assert/strict";

export function privateDrive(env) {
  const folders=[],readers=[];
  let limited=false;
  const drive={folders,readers,fail:false,exposed:false};
  const send=async(url,{method="GET",body}={})=>{
    const {pathname,searchParams}=new URL(url);
    const json=Response.json;
    if (pathname.endsWith("/token")) return json({access_token:"fixture"});
    if (pathname.endsWith("/about")) return json({user:{emailAddress:env.OGV_DRIVE_ACCOUNT}});
    if (pathname.endsWith("/files")) {
      if (method==="POST") {
        const item={...JSON.parse(body),ownedByMe:true,id:"folder-"+folders.length};
        folders.push(item);
        return json(item);
      }
      return json({files:folders.filter(f=>searchParams.get("q").includes(f.appProperties.shamrock))});
    }
    if (pathname.endsWith("/permissions")) {
      const target=pathname.includes("folder-1/");
      if (method==="POST") {
        assert.ok(target && limited);
        assert.equal(searchParams.get("sendNotificationEmail"),"false");
        const perm=JSON.parse(body);
        assert.equal(perm.role,"reader");
        if (readers.length===1 && drive.fail) throw Error("Offline");
        readers.push(perm);
        return json(perm);
      }
      return json({permissions:[{type:"user",role:"owner",emailAddress:env.OGV_DRIVE_ACCOUNT},
        ...(target?readers:[]),...(target && drive.exposed?[{type:"anyone",role:"reader"}]:[])]});
    }
    if (method==="PATCH") limited=JSON.parse(body).inheritedPermissionsDisabled;
    return json({...folders[1],inheritedPermissionsDisabled:limited,capabilities:{canAddChildren:true}});
  };
  return Object.assign(drive,{send});
}
