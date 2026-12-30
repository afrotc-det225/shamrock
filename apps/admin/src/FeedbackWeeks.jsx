import React, {useLayoutEffect, useRef, useState} from "react";
import {ChevronLeft, ChevronRight} from "lucide-react";

// Keep native swiping and keyboard navigation. Safari hides the scrollbar,
// so expose the visible range and a way to reach earlier and later LLABs.
export function FeedbackWeeks({className,children}) {
  const scroller=useRef(null);
  const [range,setRange]=useState(null);
  useLayoutEffect(()=>{
    const box=scroller.current,table=box.querySelector("table");
    function measure() {
      if (box.scrollWidth<=box.clientWidth+1) return setRange(null);
      const [frozen,...weeks]=table.tHead.rows[0].cells;
      const left=frozen.getBoundingClientRect().right;
      const right=box.getBoundingClientRect().left+box.clientLeft+box.clientWidth;
      const visible=weeks.filter(cell=>{
        const rect=cell.getBoundingClientRect();
        return rect.left>=left-1 && rect.right<=right+1;
      });
      const first=visible[0]?.cellIndex,last=visible.at(-1)?.cellIndex,total=weeks.length;
      if (!first) return;
      setRange(old=>old?.first===first && old.last===last && old.total===total ? old : {first,last,total});
    }
    const observer=new ResizeObserver(measure);
    observer.observe(box);
    observer.observe(table);
    box.addEventListener("scroll",measure,{passive:true});
    measure();
    return ()=>{
      observer.disconnect();
      box.removeEventListener("scroll",measure);
    };
  },[children]);

  function page(direction) {
    const box=scroller.current;
    const {cells}=box.querySelector("thead tr");
    const target=direction>0 ? cells[range.last+1] : cells[range.first-1];
    const rect=target.getBoundingClientRect();
    box.scrollLeft+=direction>0 ? rect.left-cells[0].getBoundingClientRect().right :
      rect.right-box.getBoundingClientRect().right+box.clientLeft;
  }

  return <>
    {range && <div className="fb-week-navigation">
      <button aria-label="Previous LLABs" disabled={range.first===1} onClick={()=>page(-1)}><ChevronLeft size={20}/></button>
      <span>{range.first===range.last ? "LLAB "+range.first : "LLABs "+range.first+" to "+range.last} of {range.total}</span>
      <button aria-label="Next LLABs" disabled={range.last===range.total} onClick={()=>page(1)}><ChevronRight size={20}/></button>
    </div>}
    <div className={"matrix-scroll fb-weeks "+className} ref={scroller}>{children}</div>
  </>;
}
