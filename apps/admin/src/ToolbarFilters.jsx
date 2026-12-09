import React from "react";
import {SlidersHorizontal} from "lucide-react";
import {useMediaQuery} from "./use-phone";
import {ToolbarPopover} from "./ToolbarPopover";

export function useCompactFilters(maxWidth = 1319) {
  return useMediaQuery(`(max-width: ${maxWidth}px)`);
}

export function ToolbarFilters({active, children, compact, collapseAt}) {
  const narrow = useCompactFilters(collapseAt);
  if (!(compact ?? narrow)) return children;
  return <ToolbarPopover label="Filters" icon={SlidersHorizontal} active={active}>
    <div className="filter-fields">{children}</div>
  </ToolbarPopover>;
}
