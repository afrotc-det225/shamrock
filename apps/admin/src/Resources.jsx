import React, {useState} from "react";
import {ArrowDown, ArrowUpRight, ChevronDown, Pencil, Plus} from "lucide-react";
import "./resources.css";

const portal = "https://www.my.af.mil/";
const idCards = "https://idco.dmdc.osd.mil/idco/";
const downloads = "https://dl.dod.cyber.mil/wp-content/uploads/pki-pke/";
const links = [
  {title:"Air Force Portal", url:portal},
  {title:"ID Card Office Online", url:idCards},
  {title:"DoD certificate downloads", url:"https://www.cyber.mil/pki-pke/tools-configuration-files"},
  {title:"MilitaryCAC", url:"https://militarycac.com/"},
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
      ["Check your device", <>In <strong>Settings → General → About</strong>, check for iOS 16.1 or later or iPadOS 16 or later. Use a compatible USB smart card reader and an adapter if needed.</>],
      ["Connect the reader", <>Unlock your device and plug in the reader. If you see a power warning, use a powered USB hub. If your unit requires a certificate profile, get it from your IT team.</>],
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
    <header>
      <h2 id="cac-setup">Set up a CAC reader</h2>
      <a href="#wing-links" aria-label="Jump to links and notes">Links <ArrowDown aria-hidden="true" size={15}/></a>
    </header>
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
    <h3>Troubleshooting</h3>
    <Help title="My reader doesn’t show up">
      Try another port or adapter. Check your model in MilitaryCAC’s <ExternalLink href="https://militarycac.com/usbreaders.htm">USB-A</ExternalLink> or <ExternalLink href="https://militarycac.com/usbcreaders.htm">USB-C</ExternalLink> reader list.
    </Help>
    <Help title="I don’t see a certificate to select">
      Quit the browser completely. Reinsert your CAC, then reopen {browser} and try again. See <ExternalLink href={help}>MilitaryCAC’s {device} guide</ExternalLink> for pictures and device-specific help.
    </Help>
    <Help title="I see a security warning">
      Stop and check the site address. Don’t bypass the warning. {device!=="iPhone or iPad" && "Check the DoD certificates above. "}If the warning continues, contact your IT team.
    </Help>
    <Help title="I forgot my PIN or my CAC is locked">
      Don’t keep trying PINs. Use <ExternalLink href={idCards}>ID Card Office Online</ExternalLink> to find a nearby office for an in-person PIN reset.
    </Help>
  </article>;
}

function ResourceList({items,onEdit}) {
  return <ul>{items.map((item,index)=><li key={item.id ?? index}>
    <div className="resource-entry">
      {item.url ? <ExternalLink href={item.url}>
        <span>{item.title}<small>{new URL(item.url).hostname}</small></span>
        <ArrowUpRight size={18} aria-hidden="true"/>
      </ExternalLink> : <strong>{item.title}</strong>}
      {onEdit && <button type="button" className="toolbar-tool" aria-label={"Edit "+item.title} onClick={()=>onEdit(item)}>
        <Pencil size={16} aria-hidden="true"/>
      </button>}
    </div>
    {item.note && <p>{item.note}</p>}
  </li>)}</ul>;
}

export default function Resources({items=[],onEdit,children}) {
  return <div className="resources">
    <ReaderGuide/>
    <aside id="wing-links" tabIndex={-1} aria-label="Links and notes">
      {(onEdit || items.length>0) && <section className="wing-resources">
        <header>
          <h2>From the Wing</h2>
          {onEdit && <button type="button" onClick={()=>onEdit({})}><Plus size={16} aria-hidden="true"/>Add resource</button>}
        </header>
        <ResourceList items={items} onEdit={onEdit}/>
      </section>}
      {children}
      <h2>Useful links</h2>
      <ResourceList items={links}/>
    </aside>
  </div>;
}
