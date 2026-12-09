import React from "react";
import {SlidersHorizontal} from "lucide-react";
import {usePhone} from "./use-phone";
import {ToolbarPopover} from "./ToolbarPopover";

export function ToolbarFilters({active, children, compact}) {
  const mobile = usePhone();
  if (!(compact ?? mobile)) return children;
  return <ToolbarPopover label="Filters" icon={SlidersHorizontal} active={active}>
    <div className="filter-fields">{children}</div>
  </ToolbarPopover>;
}
