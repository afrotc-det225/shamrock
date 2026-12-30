import React, {useContext, useEffect, useLayoutEffect, useRef, useState} from "react";
import {BookOpen, LogOut, Menu, Shield, UserRound, X} from "lucide-react";
import Brand from "./Brand";
import {usePhone} from "./use-phone";
import {EditorSuspended} from "./components";

import {api,switchAdministratorView} from "./api";
import {retryWorkspaceRequest} from "./workspace-retry";
import {leadershipPages, navigationGroups, pageLabel, personalHome, personalPages} from "./site-navigation";
import GettingStarted from "./GettingStarted";
import {pageHref,writePageUrl} from "./page-url";
import {FlightAssignments,useFlightAccess} from "./CurrentSemester";

let firstView=true, pendingLink=null;
function usePageView(enabled,workspace,page) {
  const last=useRef(null);
  useEffect(()=>{
    if(!enabled || !page) return;
    const shownAt=performance.now();
    const record=()=>{
      if(document.visibilityState!=="visible" || last.current===workspace+"/"+page) return;
      last.current=workspace+"/"+page;
      const view={workspace,page};
      if(firstView) {
        firstView=false;
        const navigation=performance.getEntriesByType("navigation")[0];
        if(navigation?.responseStart>0) view.ttfb=Math.round(navigation.responseStart);
        const paint=performance.getEntriesByName("first-contentful-paint")[0];
        if(paint) view.paint=Math.round(paint.startTime);
      }
      if(pendingLink?.workspace===workspace && pendingLink.page===page)
        view.switchMs=Math.round(shownAt-pendingLink.at);
      pendingLink=null;
      api("/analytics/view",view,{keepalive:true}).catch(()=>{});
    };
    record();
    document.addEventListener("visibilitychange",record);
    return ()=>document.removeEventListener("visibilitychange",record);
  },[enabled,workspace,page]);
}

export function PageLink({workspace, title, navigate, children, className="", ...props}) {
  return <a {...props} className={`workspace-page-link ${className}`} href={pageHref(workspace,title)} onClick={event => {
    if (!navigate || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    pendingLink={workspace,page:title,at:performance.now()};
    navigate(title);
  }}>{children}</a>;
}

export default function WorkspaceShell({ workspace="leadership", pages, navigationPending=false, page, fullWing, tabTitle=pageLabel(page), navigate, account, accountActions, children, drawer, session, preview, guides, onExitView, exitingView, onSignOut }) {
  useLayoutEffect(() => {
    document.title = tabTitle ? tabTitle + " | SHAMROCK" : "SHAMROCK";
    return () => { document.title = "SHAMROCK"; };
  }, [tabTitle]);
  const mobile = usePhone();
  const [shell, setShell] = useState(null);
  const menu = useRef(null);
  const content = useRef(null);
  useLayoutEffect(() => {
    const reset = () => {
      window.scrollTo({top:0, behavior:"instant"});
      content.current?.scrollTo({top:0, behavior:"instant"});
    };
    reset();
    const frame = requestAnimationFrame(reset);
    return () => cancelAnimationFrame(frame);
  }, [workspace,page]);
  const [open, setOpen] = useState(false);
  const flightAccess=useFlightAccess(session?.hosted,preview);
  const menuPending=navigationPending || flightAccess===undefined;
  usePageView(!!session?.analytics && !preview && !navigationPending && pages.length>0,workspace,page);
  const [guideOpenFor, setGuideOpenFor] = useState(null);
  const guideIdentity = guides?.account || guides?.legacyAccount;
  const guideTrigger = useRef(null);
  const mobileTrigger = useRef(null);
  const suspended = useContext(EditorSuspended);
  useEffect(() => {
    if (!mobile) setOpen(false);
    if (suspended && menu.current?.open) menu.current.close();
  }, [mobile, suspended]);
  const include = workspace === "cadet" ? "leadership" : "personal";
  const dual = session && !session.schoolLogin && (preview ? preview.status === "ready" && session.hosted : (session.cadetWorkspace || workspace === "cadet" && session.hosted));
  const key = dual ? include + "/" + (preview?.entryAuditId || "self") : null;
  const [navigation, setNavigation] = useState(null);
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    let loading = false, failed = false;
    const load = async () => {
      if (loading) return;
      loading = true;
      try {
        const value = await retryWorkspaceRequest(
          () => api("/navigation?include="+include, undefined, {signal:controller.signal}), controller.signal);
        failed = false;
        if (!controller.signal.aborted) setNavigation({key,value});
      } catch {
        failed = true;
      } finally {
        loading = false;
      }
    };
    const retryOnFocus = () => { if (failed) load(); };
    load();
    window.addEventListener("online",load);
    window.addEventListener("focus",retryOnFocus);
    return () => {
      controller.abort();
      window.removeEventListener("online",load);
      window.removeEventListener("focus",retryOnFocus);
    };
  }, [key,include]);
  const other = key && navigation?.key === key ? navigation.value : null;
  const showWingSwitch = workspace === "cadet" && (other ? other.leadership?.full : !preview && session?.schoolWingAccess);
  const personal = workspace === "cadet" ? pages : fullWing !== false ? [] : other?.personal?.registration
    ? [["My profile",UserRound]] : personalPages(other?.personal);
  const leadership = workspace === "leadership" ? pages : other?.leadership && !showWingSwitch ? leadershipPages(false,preview) : [];
  const openPage = (source,title) => {
    writePageUrl(source,title);
    window.dispatchEvent(new PopStateEvent("popstate"));
  };
  const home = pages[0]?.[0];
  const brand = <Brand href={home ? pageHref(workspace,home) : "/"} onNavigate={home && (() => {
    if (menu.current?.open) menu.current.close();
    if (page !== home) navigate(home);
    else {
      window.scrollTo(0,0);
      content.current?.scrollTo(0,0);
    }
  })}/>;
  const member = other?.personal;
  const returnToPersonal = member?.registration ? "My profile" : personalHome;
  const [switching,setSwitching]=useState(false);
  const [switchError,setSwitchError]=useState("");
  const switchView=async active=>{
    setSwitching(true);
    setSwitchError("");
    try {
      await switchAdministratorView(active);
      location.replace(active ? "/overview" : pageHref("cadet",returnToPersonal));
    } catch(error) {
      setSwitchError(error.message);
      setSwitching(false);
    }
  };
  const wingSwitch = showWingSwitch && (preview
    ? <PageLink workspace="leadership" title="Overview" navigate={name=>openPage("leadership",name)}>
        <Shield size={18} aria-hidden="true"/>View as administrator
      </PageLink>
    : <button type="button" className="workspace-page-link" disabled={switching} onClick={()=>switchView(true)}>
        <Shield size={18} aria-hidden="true"/>View as administrator
      </button>);
  const personalSwitch = !preview && fullWing && (member || session?.administratorView) && (
    <button type="button" className="workspace-page-link" disabled={switching} onClick={()=>switchView(false)}>
      <UserRound size={18} aria-hidden="true"/>Exit view
    </button>);
  const signOut = onSignOut && <button type="button" className="workspace-page-link" onClick={()=>{
    menu.current?.close();
    onSignOut();
  }}><LogOut size={18} aria-hidden="true"/>Sign out</button>;
  const selectedPage = page === "Signature Block" ? "Resources" : page;
  const links = <>
    <nav aria-label="Main navigation" aria-busy={menuPending || undefined}>
      {menuPending ? <div className="nav-placeholder" aria-hidden="true"/> :
        navigationGroups(workspace, fullWing, leadership, personal, flightAccess && pages.length>0).map(([group, links]) =>
        <div className="nav-group" role="group" aria-label={group} key={group}>
          <div className="nav-group-label" aria-hidden="true">{group}</div>
          {links.map(([title, Icon, source]) => (
            <PageLink workspace={source} title={title} navigate={source===workspace ? navigate : name=>openPage(source,name)}
              key={title} data-guide-page={source === workspace ? title : undefined} className={selectedPage === title && source === workspace ? "selected" : ""}
              aria-current={selectedPage === title && source === workspace ? "page" : undefined}>
              <Icon size={19} aria-hidden="true"/>
              {pageLabel(title)}
            </PageLink>
          ))}
        </div>
      )}
    </nav>
    <div className="sidebar-bottom">
      {guides && !suspended && <button className="workspace-page-link" ref={guideTrigger} data-guide-target="guides" type="button"
        onClick={() => setGuideOpenFor(guideIdentity)}><BookOpen size={18} aria-hidden="true"/>Getting started</button>}
      {wingSwitch || personalSwitch}
      {switchError && <p role="alert">{switchError}</p>}
      {preview && <button type="button" className="workspace-page-link" disabled={exitingView} onClick={onExitView}>
        <UserRound size={18} aria-hidden="true"/>Exit view
      </button>}
      {accountActions}
      {!mobile && signOut}
      {account}
    </div>
  </>;
  return (
    <div className="app" ref={setShell}>
      {mobile ? <>
        <header className="mobile-bar">
          {brand}<div className="mobile-page"><strong>{pageLabel(page)}</strong></div>
          <button ref={mobileTrigger} data-guide-target="menu" aria-label="Open navigation" aria-expanded={open} aria-controls="mobile-navigation"
            onClick={() => {menu.current.showModal(); setOpen(true);}}><Menu size={19}/> Menu</button>
        </header>
        <dialog ref={menu} id="mobile-navigation" className="sidebar mobile-menu" aria-label="Navigation"
          onClose={() => setOpen(false)}
          onClick={e => {
            if (e.target !== menu.current) return;
            const rect = menu.current.getBoundingClientRect();
            if (e.clientX > rect.right || e.clientX < rect.left) menu.current.close();
          }}>
          <div className="mobile-menu-screen">
          <header>{brand}<button aria-label="Close navigation" onClick={() => menu.current.close()}><X size={20}/></button></header>
          <div className="menu-links" onClickCapture={e => {
            if (menu.current.contains(e.target) && e.target.closest("button,a") && !e.target.closest("[data-keep-menu-open]") &&
                !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) menu.current.close();
          }}>{links}</div>
          {signOut && <div className="mobile-sign-out">{signOut}</div>}
          </div>
        </dialog>
      </> : <aside className="sidebar">{brand}{links}</aside>}
      <div className="workspace" ref={content}><main>
        {page==="Flight assignments" && session?.hosted && (!preview || preview.status==="ready")
          ? <FlightAssignments key={preview?.entryAuditId || "self"} preview={preview}/>
          : children}
      </main></div>
      {drawer}
      {guides && !suspended && shell && <GettingStarted key={guideIdentity} {...guides} page={page} navigate={navigate} assign={!!flightAccess}
        root={shell} menuHost={mobile && open ? menu.current : null} mobile={mobile}
        open={guideOpenFor === guideIdentity}
        onOpen={() => setGuideOpenFor(guideIdentity)}
        onClose={() => {
          menu.current?.close();
          setGuideOpenFor(null);
          (mobile ? mobileTrigger : guideTrigger).current?.focus({preventScroll:true});
        }}/>}
    </div>
  );
}
