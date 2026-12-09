import React from "react";
import {SlidersHorizontal} from "lucide-react";
import {useMediaQuery} from "./use-phone";
import {ToolbarPopover} from "./ToolbarPopover";

export function ToolbarFilters({active, children, compact}) {
  const narrow = useMediaQuery("(max-width: 1319px)");
  if (!(compact ?? narrow)) return children;
  return <ToolbarPopover label="Filters" icon={SlidersHorizontal} active={active}>
    <div className="filter-fields">{children}</div>
  </ToolbarPopover>;
}
