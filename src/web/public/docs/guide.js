// SPDX-License-Identifier: AGPL-3.0-or-later
// Load the count independently of guide navigation and walkthrough setup.
void showStars();

const search = document.querySelector("header input");
search.closest("label").hidden = false;
const groups = Array.from(document.querySelectorAll(".group"));
const outline = document.querySelector(".outline");
const entries = outline.querySelector("div");
const links = Array.from(document.querySelectorAll(".guide-menu a"));
const sections = links.map((link) => document.getElementById(link.pathname.slice(6)));
const topics = document.querySelector(".topics");
const menu = document.querySelector(".guide-menu");
const mobile = matchMedia("(max-width: 800px)");
topics.hidden = false;
const main = document.querySelector("main");
const pager = document.querySelector(".topic-pager");
const walkthrough = document.querySelector(".walkthrough");
const video = walkthrough.querySelector("video");
main.dataset.paged = "";

let headings = [];

function highlightHeading() {
  if (!outline.offsetWidth) return;
  const threshold = document.querySelector("header").offsetHeight + 60;
  const current = headings.findLastIndex((item) => item.getBoundingClientRect().top <= threshold);
  for (const [index, entry] of Array.from(entries.children).entries()) {
    if (index === Math.max(0, current)) entry.setAttribute("aria-current", "location");
    else entry.removeAttribute("aria-current");
  }
}
function buildOutline(section) {
  headings = Array.from(section.querySelectorAll("h3, h4, details, #results dt"));
  entries.replaceChildren();
  for (const item of headings) {
    const entry = document.createElement("a");
    entry.href = `/docs/${item.id}`;
    if (item.matches("h4")) entry.className = "subheading";
    const summary = item.querySelector("summary");
    entry.textContent = summary?.firstChild.textContent.trim() ?? item.textContent;
    entries.append(entry);
  }
  outline.hidden = !headings.length;
}
window.addEventListener("scroll", highlightHeading);
window.addEventListener("resize", highlightHeading);
function showTopic() {
  const legacy = location.hash.slice(1);
  if (/^[\w-]+$/.test(legacy) && document.getElementById(legacy))
    history.replaceState(null, "", `/docs/${legacy}${location.search}`);
  const target = document.getElementById(location.pathname.slice(6));
  const section = target?.closest("main > section") ?? sections[0];
  const current = sections.indexOf(section);
  sections.forEach((item, index) => {
    item.hidden = index !== current;
    if (index === current) links[index].setAttribute("aria-current", "location");
    else links[index].removeAttribute("aria-current");
  });
  if (target?.matches("main details")) target.open = true;
  if (section !== sections[0]) walkthrough.open = false;
  if (search.value) {
    search.value = "";
    filterTopics();
  }
  const link = links[current];
  const group = link.closest(".group");
  group.open = true;
  buildOutline(section);
  document.title = `${link.textContent} · Boli Docs`;
  topics.querySelector("span").textContent = link.textContent;
  if (!mobile.matches && !link.hidden) {
    const top = link.getBoundingClientRect().top - menu.getBoundingClientRect().top;
    if (top < 55 || top + link.offsetHeight > menu.clientHeight)
      menu.scrollTop += top - menu.clientHeight / 2;
  }
  pager.replaceChildren();
  for (const [index, label, rel] of [
    [current - 1, "Previous", "prev"],
    [current + 1, "Next", "next"],
  ]) {
    const destination = links[index];
    if (!destination) continue;
    const entry = document.createElement("a");
    entry.href = destination.pathname;
    entry.rel = rel;
    const direction = document.createElement("small");
    direction.textContent = label;
    entry.append(direction, destination.textContent);
    pager.append(entry);
  }
  pager.hidden = false;
  if (target && target !== section) target.scrollIntoView({ block: "start" });
  else window.scrollTo(0, 0);
  highlightHeading();
}
showTopic();
window.addEventListener("popstate", showTopic);
function expand(open) {
  topics.setAttribute("aria-expanded", String(open));
}
topics.addEventListener("click", () => expand(topics.getAttribute("aria-expanded") !== "true"));
document.addEventListener("click", (event) => {
  if (!menu.contains(event.target) && event.target !== search) expand(false);
  const anchor = event.target.closest('a[href^="/docs/"]');
  if (
    !anchor ||
    anchor.target ||
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  event.preventDefault();
  if (anchor.href !== location.href) history.pushState(null, "", anchor.href);
  showTopic();
});
menu.addEventListener("focusout", (event) => {
  if (event.relatedTarget && event.relatedTarget !== search && !menu.contains(event.relatedTarget))
    expand(false);
});
for (const link of links)
  link.addEventListener("click", () => {
    expand(false);
    if (mobile.matches) topics.focus({ preventScroll: true });
  });
search.addEventListener("focus", () => expand(true));
search.addEventListener("input", () => {
  expand(true);
  filterTopics();
});
function filterTopics() {
  const query = search.value.toLowerCase().trim();
  for (const [i, link] of links.entries())
    link.hidden = !`${link.textContent} ${sections[i].textContent}`.toLowerCase().includes(query);
  for (const group of groups) {
    if (query) group.open = true;
  }
  menu.scrollTop = 0;
  document.getElementById("topic-list").scrollTop = 0;
  document.querySelector(".guide-menu small").textContent = links.every((link) => link.hidden)
    ? "No matching topics."
    : "";
}
document.addEventListener("keydown", (event) => {
  if (
    event.key === "/" &&
    event.target !== search &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.altKey
  ) {
    event.preventDefault();
    if (mobile.matches) expand(true);
    search.focus();
  } else if (event.key === "Enter" && event.target === search)
    links.find((link) => !link.hidden)?.click();
  else if (
    event.key === "Escape" &&
    (event.target === search || (mobile.matches && topics.getAttribute("aria-expanded") === "true"))
  ) {
    expand(false);
    search.value = "";
    filterTopics();
    if (mobile.matches) topics.focus();
    else search.blur();
  }
});
walkthrough.addEventListener("toggle", () => {
  if (!walkthrough.open) video.pause();
});
// Let keyboard users scroll long prompts without adding tab stops for short values.
const overflow = new ResizeObserver((entries) => {
  for (const { target } of entries) {
    if (target.scrollHeight > target.clientHeight) target.tabIndex = 0;
    else target.removeAttribute("tabindex");
  }
});
for (const code of document.querySelectorAll("pre > code")) {
  const caption = code.closest(".snippet")?.querySelector("figcaption");
  const name = caption?.textContent ?? "code";
  if (caption) overflow.observe(code.parentElement);
  const button = document.createElement("button");
  button.className = "copy";
  button.setAttribute("aria-live", "polite");
  let timer;
  function label(text) {
    button.textContent = text;
    button.setAttribute("aria-label", `${text} ${name}`);
  }
  label("Copy");
  button.addEventListener("click", async () => {
    clearTimeout(timer);
    try {
      await navigator.clipboard.writeText(code.textContent);
      label("Copied");
    } catch {
      window.getSelection()?.selectAllChildren(code);
      label("Copy manually");
    }
    timer = setTimeout(() => label("Copy"), 2500);
  });
  (caption ?? code.parentElement).append(button);
}

async function showStars() {
  const repo = document.querySelector(".actions .repo");
  const key = "boli.docs.githubStars";
  function display(stars) {
    if (!Number.isSafeInteger(stars) || stars < 0) return false;
    const label = `Boli on GitHub, ${stars.toLocaleString("en")} ${stars === 1 ? "star" : "stars"}`;
    repo.setAttribute("aria-label", label);
    repo.title = label;
    repo.querySelector("span span").textContent = new Intl.NumberFormat("en", {
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(stars);
    return true;
  }

  try {
    const cached = JSON.parse(localStorage.getItem(key));
    if (cached && Date.now() - cached.time < 86400000) display(cached.stars);
  } catch {
    // Storage may be disabled.
  }

  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 65000));
    try {
      const response = await fetch("/docs/stars.json", { signal: AbortSignal.timeout(10000) });
      if (!response.ok) continue;
      const { stars } = await response.json();
      if (!display(stars)) continue;
      try {
        localStorage.setItem(key, JSON.stringify({ stars, time: Date.now() }));
      } catch {
        // The live count still works without storage.
      }
      return;
    } catch {
      // Both icons are part of the static page even when the count is unavailable.
    }
  }
}
