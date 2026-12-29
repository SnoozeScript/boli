// SPDX-License-Identifier: AGPL-3.0-or-later

// Shared by the browser and the production server so deep links survive reloads.
export function isAppPath(path: string) {
  return (
    path === "/" ||
    /^\/(?:signin|signup|dashboard|account|models|voice|surveys|trash|(?:studio|calls)(?:\/[\w-]+)?|responses(?:\/tests|\/(?:call|tests|campaign)\/[\w-]+)?)$/.test(
      path,
    )
  );
}

export function legacyPath(hash: string) {
  const path = hash.replace(/^#\/?/, "/");
  if (path === "/home") return "/";
  return isAppPath(path) ? path : undefined;
}
