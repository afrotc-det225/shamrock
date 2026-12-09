import React from "react";
import {Menu} from "lucide-react";
import Brand from "./Brand";
import {PageSkeleton} from "./LoadingSkeleton";
import {pageLabel} from "./site-navigation";

// Used for the HTML response and the first React render. Only the URL shapes
// the placeholders. No user data or permissions are part of these documents.
export default function WorkspaceStartup({workspace,page}) {
  return <div className="app workspace-start">
    <aside className="sidebar"><Brand/><nav aria-label="Main navigation" aria-busy="true"><div className="nav-placeholder" aria-hidden="true"/></nav></aside>
    <header className="mobile-bar"><Brand/><div className="mobile-page"><strong>{pageLabel(page)}</strong></div>
      <button disabled aria-label="Open navigation"><Menu size={19}/> Menu</button>
    </header>
    <div className="workspace"><main>{page ? <PageSkeleton member={workspace==="cadet"} page={page}/> :
      <span role="status" className="skeleton-status">Checking access to SHAMROCK</span>}</main></div>
  </div>;
}
