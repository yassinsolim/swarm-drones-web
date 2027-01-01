export function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`#${id} is missing`);
  return found as T;
}

/** Writes only what changed, so that the page is not laid out on every frame. */
export function put(id: string, text: string): void {
  const node = el(id);
  if (node.textContent !== text) node.textContent = text;
}

let hide = 0;
export function toast(text: string): void {
  put('toast', text);
  el('toast').classList.add('on');
  clearTimeout(hide);
  hide = window.setTimeout(() => el('toast').classList.remove('on'), 2600);
}

export const clock = (s: number): string => {
  const hundredths = Math.round(s * 100);
  return `${Math.floor(hundredths / 6000)}:${String(Math.floor((hundredths % 6000) / 100)).padStart(2, '0')}.${String(hundredths % 100).padStart(2, '0')}`;
};
