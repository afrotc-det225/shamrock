// Horizontal overflow makes the week strip sticky to the grid instead of the
// page. Move the real header so its buttons, focus and column widths stay in sync.
export function pinWeekHeader(table) {
  const head=table.tHead;
  const shell=table.closest(".app");
  function position() {
    const top=shell?.querySelector(".mobile-bar")?.getBoundingClientRect().bottom || 0;
    const rect=table.getBoundingClientRect();
    const offset=Math.min(top-rect.top,rect.height-head.offsetHeight);
    head.style.transform=offset>0 ? "translateY("+offset+"px)" : "";
  }
  const observer=new ResizeObserver(position);
  observer.observe(table);
  if (shell) observer.observe(shell);
  window.addEventListener("scroll",position,{passive:true});
  window.addEventListener("resize",position);
  position();
  return ()=>{
    observer.disconnect();
    window.removeEventListener("scroll",position);
    window.removeEventListener("resize",position);
  };
}

// One tab stop per grid. Arrow keys move between adjacent LLAB cells.
export function move(e) {
  const step = {ArrowLeft:[0,-1], ArrowRight:[0,1], ArrowUp:[-1,0], ArrowDown:[1,0]}[e.key];
  const cell = e.target.closest("td");
  if (!cell || !step) return;
  e.preventDefault();
  const row = cell.parentElement.sectionRowIndex + step[0];
  const next=e.currentTarget.rows[row]?.cells[cell.cellIndex+step[1]]?.querySelector("button");
  if (!next) return;
  next.focus({preventScroll:true});
  next.scrollIntoView({block:"nearest",inline:"nearest",behavior:"instant"});
}
