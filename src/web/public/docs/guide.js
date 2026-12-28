// SPDX-License-Identifier: AGPL-3.0-or-later
const search = document.querySelector("nav input");
const links = Array.from(document.querySelectorAll("nav a"));
const sections = links.map((link) => document.querySelector(link.hash));
const topics = document.querySelector(".topics");
const menu = document.querySelector("nav");
const mobile = matchMedia("(max-width: 800px)");
topics.hidden = false;
const main = document.querySelector("main");
const pager = document.querySelector(".topic-pager");
const walkthrough = document.querySelector(".walkthrough");
const video = walkthrough.querySelector("video");
main.dataset.paged = "";

function showTopic() {
  const target = document.getElementById(location.hash.slice(1));
  const section = target?.closest("main > section") ?? sections[0];
  const current = sections.indexOf(section);
  sections.forEach((item, index) => {
    item.hidden = index !== current;
    if (index === current) links[index].setAttribute("aria-current", "location");
    else links[index].removeAttribute("aria-current");
  });
  if (target === walkthrough) walkthrough.open = true;
  else if (section !== sections[0]) walkthrough.open = false;
  if (search.value) {
    search.value = "";
    filterTopics();
  }
  const link = links[current];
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
    entry.href = destination.hash;
    entry.rel = rel;
    const direction = document.createElement("small");
    direction.textContent = label;
    entry.append(direction, destination.textContent);
    pager.append(entry);
  }
  pager.hidden = false;
  // Nested links may have been hidden when the browser tried to scroll to the hash.
  if (target && target !== section) target.scrollIntoView({ block: "start" });
  else window.scrollTo(0, 0);
}
showTopic();
window.addEventListener("hashchange", showTopic);
document.querySelector('footer a[href="#walkthrough"]').addEventListener("click", () => {
  walkthrough.open = true;
  void video.play().catch(() => {
    // Native controls are still available.
  });
});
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
search.addEventListener("input", filterTopics);
function filterTopics() {
  const query = search.value.toLowerCase().trim();
  for (const [i, link] of links.entries())
    link.hidden = !`${link.textContent} ${sections[i].textContent}`.toLowerCase().includes(query);
  document.querySelector("nav small").textContent = links.every((link) => link.hidden)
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
    mobile.matches &&
    topics.getAttribute("aria-expanded") === "true"
  ) {
    expand(false);
    topics.focus();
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
