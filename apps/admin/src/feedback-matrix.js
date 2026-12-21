// One tab stop per grid. Arrow keys move between adjacent LLAB cells.
export function move(e) {
  const step = {ArrowLeft:[0,-1], ArrowRight:[0,1], ArrowUp:[-1,0], ArrowDown:[1,0]}[e.key];
  const cell = e.target.closest("td");
  if (!cell || !step) return;
  e.preventDefault();
  const row = cell.parentElement.sectionRowIndex + step[0];
  e.currentTarget.rows[row]?.cells[cell.cellIndex+step[1]]?.querySelector("button")?.focus();
}
