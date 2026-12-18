// 跟着鼠标的悬停提示：挂在 body 上（不放进带 backdrop-filter 的玻璃面板里——那样 position:fixed 会变成相对面板定位，
// 提示就跑到另一边去了）。用 clientX / clientY 偏移 14px；靠右边或下边放不下时翻到鼠标另一侧。
export const TIP_GAP = 14;

export function placeTip(tip: HTMLElement, clientX: number, clientY: number, text?: string): void {
  if (text !== undefined) tip.textContent = text;
  tip.hidden = false;
  const w = tip.offsetWidth;
  const h = tip.offsetHeight;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let left = clientX + TIP_GAP;
  let top = clientY + TIP_GAP;
  if (left + w > vw - 4) left = clientX - TIP_GAP - w;
  if (top + h > vh - 4) top = clientY - TIP_GAP - h;
  tip.style.left = `${Math.max(4, left)}px`;
  tip.style.top = `${Math.max(4, top)}px`;
}

export function hideTip(tip: HTMLElement | null): void {
  if (tip) tip.hidden = true;
}
