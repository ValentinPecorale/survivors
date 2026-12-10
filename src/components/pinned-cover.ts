/**
 * Panels marked data-pinned-panel stick under the navbar and each later one slides over the earlier ones. A panel
 * that is covered still counts as "on screen" for an IntersectionObserver, so anything animated inside it would keep
 * running unseen. This tells whether an element is entirely hidden: under a later pinned panel, or under the navbar.
 */
export function navHeight() {
  return parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--nav-h")) || 0
}

export function hiddenUnderPinned(element: HTMLElement, nav = navHeight()) {
  const panel = element.closest<HTMLElement>("[data-pinned-panel]")
  if (!panel) return false
  const box = element.getBoundingClientRect()
  let cover = window.innerHeight
  for (let next = panel.nextElementSibling; next; next = next.nextElementSibling) {
    if (next instanceof HTMLElement && next.hasAttribute("data-pinned-panel")) cover = Math.min(cover, next.getBoundingClientRect().top)
  }
  return Math.min(box.bottom, cover) <= Math.max(box.top, nav)
}
