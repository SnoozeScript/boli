// SPDX-License-Identifier: AGPL-3.0-or-later
const search = document.querySelector("nav input");
const links = Array.from(document.querySelectorAll("nav a"));
const sections = links.map((link) => document.querySelector(link.hash));
function highlight() {
  const active = sections.findLastIndex(
    (section) => section.getBoundingClientRect().top < innerHeight * 0.35,
  );
  for (const [i, link] of links.entries()) {
    if (i === Math.max(0, active)) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  }
}
highlight();
window.addEventListener("scroll", highlight, { passive: true });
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
    search.offsetWidth
  ) {
    event.preventDefault();
    search.focus();
  } else if (event.key === "Enter" && event.target === search)
    links.find((link) => !link.hidden)?.click();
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
