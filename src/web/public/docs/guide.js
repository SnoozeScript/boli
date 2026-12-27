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
if (navigator.clipboard)
  for (const block of document.querySelectorAll("pre")) {
    const button = document.createElement("button");
    button.textContent = "Copy";
    button.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(block.querySelector("code").textContent);
        button.textContent = "Copied";
      } catch {
        button.textContent = "Select the text to copy";
      }
      setTimeout(() => {
        button.textContent = "Copy";
      }, 2000);
    });
    block.append(button);
  }
