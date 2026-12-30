import React, {useState} from "react";
import {ArrowRight, ArrowUpRight, ChevronDown, CreditCard, Pencil, Plus, Signature} from "lucide-react";
import {PageLink} from "./WorkspaceShell";
import "./resources.css";

const portal = "https://www.my.af.mil/";
const idCards = "https://idco.dmdc.osd.mil/idco/";
const downloads = "https://dl.dod.cyber.mil/wp-content/uploads/pki-pke/";
const publications = "https://static.e-publishing.af.mil/production/1/";
const references = [
  {title:"WINGS", note:"Holm Center cadet portal", url:"https://wings.holmcenter.stratus.mil/"},
  {title:"Air Force e-Publishing", note:"Find publications and forms", url:"https://www.e-publishing.af.mil/Product-Index/"},
  {title:"DAFI 36-2903", note:"Dress and personal appearance", url:publications+"af_a1/publication/dafi36-2903/dafi36-2903.pdf"},
  {title:"DAFPAM 34-1203", note:"Drill and ceremonies", url:publications+"af_a1/publication/dafpam34-1203/dafpam34-1203.pdf"},
  {title:"AFI 1-1", note:"Air Force standards", url:publications+"af_cc/publication/afi1-1/afi1-1.pdf"},
  {title:"The Tongue and Quill", note:"Writing and briefing guidance", url:publications+"saf_cn/publication/dafh33-337/dafh33-337.pdf"},
  {title:"Fitness scoring charts", note:"Air Force fitness assessment", url:"https://www.afpc.af.mil/Portals/70/documents/FITNESS/PFRA%20Scoring%20Charts.pdf"},
];

function ExternalLink({href, children}) {
  return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
}

const devices = {
  Windows: {
    browser:"Edge or Chrome",
    help:"https://militarycac.com/windows11.htm",
    steps:[
      ["Connect the reader", <>Plug it in and wait a few seconds. Right-click <strong>Start</strong>, open <strong>Device Manager</strong> and expand <strong>Smart card readers</strong>. If your reader appears, it’s ready.</>],
      ["Install the DoD certificates", <>Download <ExternalLink href={downloads+"msi/InstallRoot_5.6x64.msi"}>InstallRoot for Windows (64-bit)</ExternalLink> or the <ExternalLink href={downloads+"msi/InstallRoot_5.6x64_NonAdmin.msi"}>non-admin version</ExternalLink>. Run the installer, open InstallRoot and select <strong>Install Certificates</strong> with DoD checked. Quit and reopen your browser.</>],
    ],
  },
  Mac: {
    browser:"Safari",
    help:"https://militarycac.com/macnotesVenturaUp.htm",
    steps:[
      ["Connect the reader", <>Plug it in and allow the accessory if asked. Hold <strong>Option</strong>, open the Apple menu and choose <strong>System Information</strong>. Look for your reader under <strong>USB</strong>.</>],
      ["Add the DoD certificates", <>Open the <ExternalLink href={downloads+"zip/unclass-certificates_pkcs7_DoD.zip"}>DoD certificate bundle (ZIP)</ExternalLink>. In the extracted folder, double-click the file ending in <strong>_DoD.der.p7b</strong>. Choose the <strong>login</strong> keychain and click <strong>Add</strong>.</>],
      ["Check the certificates", <>Open <strong>Keychain Access</strong> and search for <strong>DoD Root CA</strong>. Look for numbers 3, 4, 5 and 6. If any of these from the DoD bundle have a red X, double-click each one. Under <strong>Trust</strong>, set <strong>Secure Sockets Layer (SSL)</strong> to <strong>Always Trust</strong>. Close the window, enter your Mac password and reopen Safari.</>],
    ],
  },
  "iPhone or iPad": {
    browser:"Safari",
    help:"https://militarycac.com/mobile.htm",
    steps:[
      ["Connect the reader", <>Unlock your iPhone (iOS 16 or later) or iPad (iPadOS 16.1 or later). Plug in your USB reader. Try Safari first. If your reader requires <ExternalLink href="https://apps.apple.com/us/app/smart-card-utility/id1444710309">Smart Card Utility</ExternalLink>, you’ll need iOS or iPadOS 17 or later. Open the app and follow its prompts. Some features cost extra.</>],
      ["Get the DoD certificates", <>If you can already sign in, skip to the last step. Otherwise, open <ExternalLink href="https://twocanoes.com/dod-profile">Twocanoes’ DoD certificate profile</ExternalLink> in Safari and tap <strong>Allow</strong>. If the download doesn’t start, use the button on <ExternalLink href="https://twocanoes.com/knowledge-base/using-us-government-and-department-of-defense-dod-certificates-in-smart-card-utility/">the provider’s setup page</ExternalLink>.</>],
      ["Install the profile", <>Within eight minutes, open <strong>Settings → Profile Downloaded</strong>. Check that <strong>Certs for DoD PIV Cards</strong> is verified, signed by Twocanoes Software and contains only certificates. If any check fails, stop. Tap <strong>Install</strong>, enter your device passcode and confirm.</>],
      ["Trust the DoD roots", <>Go to <strong>Settings → General → About → Certificate Trust Settings</strong>. Follow <ExternalLink href="https://support.apple.com/en-us/102390">Apple’s instructions</ExternalLink> to enable trust only for <strong>DoD Root CA 3, 4, 5 and 6</strong> from that profile.</>],
    ],
  },
};

function initialDevice() {
  if (/iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) return "iPhone or iPad";
  return /Macintosh/.test(navigator.userAgent) ? "Mac" : "Windows";
}

function Help({title, children}) {
  return <details>
    <summary>{title}<ChevronDown size={17} aria-hidden="true"/></summary>
    <p>{children}</p>
  </details>;
}

function ReaderGuide() {
  const [device,setDevice] = useState(initialDevice);
  const {steps,browser,help} = devices[device];
  return <article aria-labelledby="cac-setup" className="reader-guide">
    <div>
      <p>You’ll need your Common Access Card (CAC), PIN and a reader. Check that your unit allows access from your personal device.</p>
      <div className="tabs" role="group" aria-label="Device">
        {Object.keys(devices).map(name=><button type="button" key={name} aria-pressed={device===name}
          onClick={()=>setDevice(name)}>{name}</button>)}
      </div>
      <ol aria-label={device+" setup"}>
        {steps.map(([title,body])=><li key={title}><h3>{title}</h3><p>{body}</p></li>)}
        <li>
          <h3>Try signing in</h3>
          <p>Insert your CAC chip end first, following the diagram on the reader. {device==="Mac" && "Dismiss any prompt to pair the card with your Mac. "}
            In {browser}, open the <ExternalLink href={portal}>Air Force Portal</ExternalLink> or a military site you use. Choose CAC sign-in.</p>
          <p>Select <strong>Authentication</strong> or <strong>PIV</strong>. {device==="Windows" && "If you only see names, look for Smart Card Logon in the certificate details. "}
            Enter your PIN only in the device’s smart card prompt. Once your account opens, you’re set. Sign out and remove your CAC when finished.</p>
        </li>
      </ol>
    </div>
    <section>
      <h3>Troubleshooting</h3>
      <Help title="My reader doesn’t show up">
        Try another port or adapter. If you see a power warning, try a powered USB hub. Check your model in MilitaryCAC’s <ExternalLink href="https://militarycac.com/usbreaders.htm">USB-A</ExternalLink> or <ExternalLink href="https://militarycac.com/usbcreaders.htm">USB-C</ExternalLink> reader list.
      </Help>
      <Help title="I don’t see a certificate to select">
        Quit the browser completely. Reinsert your CAC, then reopen {browser} and try again. See <ExternalLink href={help}>MilitaryCAC’s {device} guide</ExternalLink> for pictures and device-specific help.
      </Help>
      <Help title="I see a security warning">
        Stop and check the site address. Don’t bypass the warning. Check the DoD certificates above. If the warning continues, contact your IT team.
      </Help>
      <Help title="I forgot my PIN or my CAC is locked">
        Don’t keep trying PINs. Use <ExternalLink href={idCards}>ID Card Office Online</ExternalLink> to find a nearby office for an in-person PIN reset.
      </Help>
    </section>
  </article>;
}

function ResourceList({items,onEdit}) {
  return <ul>{items.map((item,index)=><li key={item.id ?? index}>
    <div className="resource-entry">
      {item.url ? <ExternalLink href={item.url}>
        <span>{item.title}<small>{item.note || new URL(item.url).hostname}</small></span>
        <ArrowUpRight size={18} aria-hidden="true"/>
      </ExternalLink> : <strong>{item.title}</strong>}
      {onEdit && <button type="button" className="toolbar-tool" aria-label={"Edit "+item.title} onClick={()=>onEdit(item)}>
        <Pencil size={16} aria-hidden="true"/>
      </button>}
    </div>
    {!item.url && <p>{item.note}</p>}
  </li>)}</ul>;
}

export default function Resources({items=[],onEdit,children,navigate}) {
  const [open,setOpen]=useState(false);
  return <div className="resources">
    <div className="resource-tools">
      {navigate && <PageLink workspace="cadet" title="Signature Block" navigate={navigate} aria-label="Signature Block">
        <Signature aria-hidden="true"/>
        <span>Signature Block<small>Copy a signature for email, memos or papers</small></span>
        <ArrowRight size={19} aria-hidden="true"/>
      </PageLink>}
      <button type="button" aria-expanded={open} aria-controls="reader-setup" onClick={()=>setOpen(!open)}>
        <CreditCard aria-hidden="true"/>
        <span><span id="cac-setup">Set up a CAC reader</span><small>Windows, Mac, iPhone or iPad</small></span>
        <ChevronDown size={19} aria-hidden="true"/>
      </button>
    </div>
    <div id="reader-setup" hidden={!open}>{open && <ReaderGuide/>}</div>
    <div className="resource-groups">
      {(onEdit || items.length>0 || children) && <section className="wing-resources">
        <header>
          <h2>From the Wing</h2>
          {onEdit && <button type="button" onClick={()=>onEdit({})}><Plus size={16} aria-hidden="true"/>Add resource</button>}
        </header>
        {children}
        <ResourceList items={items} onEdit={onEdit}/>
      </section>}
      <section>
        <h2>Air Force resources</h2>
        <ResourceList items={references}/>
      </section>
    </div>
  </div>;
}
