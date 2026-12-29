// SPDX-License-Identifier: AGPL-3.0-or-later
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { agentPrompts } from "../agent-prompts";
import { GitHubMark, SiteFooter } from "./SiteFooter";

// Keep the public guide static and readable without a login, JavaScript or an API call.
export function renderGuide(template: string) {
  const values = agentPrompts();
  const pending = new Map(Object.entries(values));
  const html = template.replace(/%%BOLI_(\w+)%%/g, (_, name) => {
    const value = pending.get(name);
    if (!value) throw new Error(`Unknown or repeated guide prompt: ${name}`);
    pending.delete(name);
    return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  });
  if (pending.size) throw new Error(`Missing guide prompts: ${[...pending.keys()].join(", ")}`);
  return html
    .replace("<!-- github mark -->GitHub", renderToStaticMarkup(createElement(GitHubMark)))
    .replace(
      "<!-- site footer -->",
      renderToStaticMarkup(createElement(SiteFooter, { docs: true })),
    );
}
