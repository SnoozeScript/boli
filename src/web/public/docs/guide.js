// SPDX-License-Identifier: AGPL-3.0-or-later
const search = document.querySelector("nav input");
const links = Array.from(document.querySelectorAll("nav a"));
const sections = links.map((link) => document.querySelector(link.hash));
const topics = document.querySelector(".topics");
const menu = document.querySelector("nav");
const mobile = matchMedia("(max-width: 800px)");
topics.hidden = false;
let current = -1;
function highlight() {
  const atEnd = scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
  const active = atEnd
    ? links.length - 1
    : Math.max(
        0,
        sections.findLastIndex(
          (section) => section.getBoundingClientRect().top <= Math.max(138, innerHeight * 0.28),
        ),
      );
  if (active === current) return;
  links[current]?.removeAttribute("aria-current");
  current = active;
  const link = links[active];
  link.setAttribute("aria-current", "location");
  topics.querySelector("span").textContent = link.textContent;
  if (!mobile.matches && !link.hidden && !menu.matches(":focus-within")) {
    const top = link.getBoundingClientRect().top - menu.getBoundingClientRect().top;
    if (top < 55 || top + link.offsetHeight > menu.clientHeight)
      menu.scrollTop += top - menu.clientHeight / 2;
  }
}
highlight();
window.addEventListener("scroll", highlight, { passive: true });
window.addEventListener("resize", highlight);
function expand(open) {
  topics.setAttribute("aria-expanded", String(open));
}
topics.addEventListener("click", () => expand(topics.getAttribute("aria-expanded") !== "true"));
document.addEventListener("click", (event) => {
  if (!menu.contains(event.target)) expand(false);
});
menu.addEventListener("focusout", (event) => {
  if (event.relatedTarget && !menu.contains(event.relatedTarget)) expand(false);
});
for (const link of links)
  link.addEventListener("click", () => {
    expand(false);
    if (mobile.matches) topics.focus({ preventScroll: true });
  });
search.addEventListener("input", () => {
  const query = search.value.toLowerCase().trim();
  for (const [i, link] of links.entries())
    link.hidden = !`${link.textContent} ${sections[i].textContent}`.toLowerCase().includes(query);
  document.querySelector("nav small").textContent = links.every((link) => link.hidden)
    ? "No matching topics."
    : "";
});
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
    mobile.matches &&
    topics.getAttribute("aria-expanded") === "true"
  ) {
    expand(false);
    topics.focus();
  }
});
document.querySelector(".walkthrough").addEventListener("toggle", (event) => {
  if (!event.target.open) event.target.querySelector("video").pause();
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
