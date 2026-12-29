// SPDX-License-Identifier: AGPL-3.0-or-later
import { isAppPath, legacyPath } from "../routes";

export function normalizeLocation() {
  if (location.pathname !== "/" || !location.hash) return;
  const path = legacyPath(location.hash);
  if (path) history.replaceState(history.state, "", path + location.search);
}

function canLeave() {
  return window.dispatchEvent(new Event("boli:leave", { cancelable: true }));
}

export function navigate(path: string, { replace = false } = {}) {
  if (path === location.pathname && !location.search && !location.hash) return;
  if (!canLeave()) return;
  if (replace) history.replaceState(null, "", path);
  else history.pushState(null, "", path);
  window.dispatchEvent(new Event("boli:navigate"));
}

export function listenForNavigation(onRoute: (path: string) => void) {
  let current = location.href;
  function update() {
    current = location.href;
    onRoute(location.pathname);
  }
  function backOrForward() {
    normalizeLocation();
    if (location.href === current) return;
    if (!canLeave()) {
      history.replaceState(null, "", current);
      return;
    }
    update();
  }
  function click(event: MouseEvent) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      !(event.target instanceof Element)
    )
      return;
    const link = event.target.closest<HTMLAnchorElement>("a[href]");
    if (
      !link ||
      link.target ||
      link.hasAttribute("download") ||
      link.origin !== location.origin ||
      link.search ||
      link.hash ||
      !isAppPath(link.pathname)
    )
      return;
    event.preventDefault();
    navigate(link.pathname);
  }
  document.addEventListener("click", click);
  window.addEventListener("popstate", backOrForward);
  window.addEventListener("boli:navigate", update);
  return () => {
    document.removeEventListener("click", click);
    window.removeEventListener("popstate", backOrForward);
    window.removeEventListener("boli:navigate", update);
  };
}
