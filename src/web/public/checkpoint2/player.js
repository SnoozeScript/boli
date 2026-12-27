/*
 * Boli is a platform for creating and running multilingual phone surveys.
 * Copyright (C) 2026 SnoozeScript
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

const video = document.querySelector("video");
const frameBox = document.querySelector(".screen");
const controls = document.querySelector(".controls");
const play = document.querySelector(".play");
const direct = document.querySelector(".direct");
const recordings = document.querySelectorAll("[data-clip]");
const menus = document.querySelectorAll("[data-for]");
let chapters = [];
let t = (key) => key;
document.addEventListener("boli:recordingLanguage", (event) => {
  t = event.detail;
  showState();
  volume.setAttribute("aria-label", t(video.muted ? "Unmute" : "Mute"));
});

function highlight() {
  const current = chapters.findLast((chapter) => chapter.start <= video.currentTime);
  for (const chapter of chapters) {
    if (chapter === current) chapter.link.setAttribute("aria-current", "time");
    else chapter.link.removeAttribute("aria-current");
  }
}

function selectRecording(link) {
  if (video.src !== link.href) {
    // A disabled track can retain the previous clip's cues after a src change.
    const previous = video.querySelector("track");
    const mode = previous.track.mode;
    const next = previous.cloneNode();
    next.src = link.href.replace(".mp4", ".vtt");
    previous.replaceWith(next);
    video.src = link.href;
    next.track.mode = mode;
    video.removeAttribute("poster");
  }
  direct.href = link.href;
  for (const item of recordings) {
    if (item === link) item.setAttribute("aria-current", "true");
    else item.removeAttribute("aria-current");
  }
  for (const menu of menus) {
    menu.hidden = menu.dataset.for !== link.dataset.clip;
    if (!menu.hidden) {
      video.setAttribute(
        "aria-label",
        t(
          link.dataset.clip === "boli"
            ? "Demo with English captions"
            : "Walkthrough with English captions",
        ),
      );
      chapters = Array.from(menu.querySelectorAll("a"), (item) => ({
        link: item,
        start: Number(item.hash.split("=")[1]),
      }));
    }
  }
  highlight();
}

function start(time) {
  play.hidden = true;
  if (time !== undefined) video.currentTime = time;
  const frame = frameBox.getBoundingClientRect();
  if (frame.top < 0 || frame.bottom > window.innerHeight) {
    frameBox.scrollIntoView({ block: "center" });
  }
  video.play().catch((error) => {
    if (error.name === "AbortError") return;
    // Keep native controls and the direct video link available if playback is blocked.
    video.controls = true;
    controls.hidden = true;
  });
}

function ordinaryClick(event) {
  return !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);
}

for (const link of recordings) {
  link.addEventListener("click", (event) => {
    if (!ordinaryClick(event)) return;
    event.preventDefault();
    selectRecording(link);
    start(0);
  });
}
for (const menu of menus) {
  menu.addEventListener("click", (event) => {
    const item = chapters.find((chapter) => chapter.link.contains(event.target));
    if (!item || !ordinaryClick(event)) return;
    event.preventDefault();
    start(item.start);
  });
}
const toggle = controls.querySelector(".toggle");
const volume = controls.querySelector(".volume");
const cc = controls.querySelector(".cc");
const seek = controls.querySelector("input");
const expand = controls.querySelector(".expand");
const elapsed = controls.querySelector(".elapsed");
const lengthLabel = controls.querySelector(".length");
function durationText(seconds) {
  return `0:${Math.floor(seconds).toString().padStart(2, "0")}`;
}

function refresh() {
  if (Number.isFinite(video.duration)) {
    seek.max = video.duration;
    lengthLabel.textContent = durationText(video.duration);
  }
  seek.value = video.currentTime;
  elapsed.textContent = durationText(video.currentTime);
  seek.setAttribute("aria-valuetext", elapsed.textContent);
  highlight();
}

function showState() {
  toggle.setAttribute("aria-label", t(video.paused ? "Play" : "Pause"));
  toggle
    .querySelector("path")
    .setAttribute("d", video.paused ? "M4 2 18 10 4 18Z" : "M5 3h3v14H5zM12 3h3v14h-3z");
}

function togglePlayback() {
  if (video.controls) return;
  if (video.paused) start();
  else video.pause();
}
toggle.addEventListener("click", togglePlayback);
video.addEventListener("click", togglePlayback);
play.addEventListener("click", () => start(0));
seek.addEventListener("input", () => {
  video.currentTime = seek.valueAsNumber;
});
volume.addEventListener("click", () => {
  video.muted = !video.muted;
});
video.addEventListener("volumechange", () => {
  volume.setAttribute("aria-label", t(video.muted ? "Unmute" : "Mute"));
});
cc.addEventListener("click", () => {
  const captions = video.querySelector("track").track;
  captions.mode = captions.mode === "showing" ? "disabled" : "showing";
});
video.textTracks.addEventListener("change", () => {
  cc.setAttribute("aria-pressed", String(video.querySelector("track").track.mode === "showing"));
});
expand.hidden = !video.requestFullscreen && !video.webkitEnterFullscreen;
expand.addEventListener("click", () => {
  video.controls = true;
  if (video.requestFullscreen)
    video.requestFullscreen().catch(() => {
      video.controls = false;
    });
  else video.webkitEnterFullscreen();
});
function exitFullScreen() {
  if (!document.fullscreenElement) video.controls = false;
}
document.addEventListener("fullscreenchange", exitFullScreen);
video.addEventListener("webkitendfullscreen", exitFullScreen);
for (const event of ["loadedmetadata", "timeupdate", "seeked"])
  video.addEventListener(event, refresh);
for (const event of ["play", "pause", "ended"]) video.addEventListener(event, showState);
selectRecording(recordings[0]);
refresh();
video.controls = false;
controls.hidden = false;
play.hidden = false;

// All five examples use the same recording. Load it only when a step is played.
const stepPlayer = document.createElement("video");
stepPlayer.playsInline = true;
stepPlayer.setAttribute("aria-hidden", "true");
let currentStep;
let stepEnd;

function updateStep(action) {
  if (!currentStep) return;
  currentStep.toggleAttribute("data-playing", action === "Pause");
  const number = Array.from(document.querySelectorAll(".replay")).indexOf(currentStep) + 1;
  const label = t(`${action} step ${number}`);
  currentStep.querySelector("span").textContent = label;
  currentStep.setAttribute(
    "aria-label",
    `${label} · ${currentStep.closest("article").querySelector("h2").textContent}`,
  );
}

function closeStep() {
  if (!currentStep) return;
  stepPlayer.pause();
  stepPlayer.remove();
  updateStep("Play");
  currentStep = undefined;
}

for (const link of document.querySelectorAll(".replay")) {
  link.addEventListener("click", (event) => {
    if (!ordinaryClick(event)) return;
    event.preventDefault();
    if (currentStep === link && !stepPlayer.paused) {
      stepPlayer.pause();
      return;
    }

    video.pause();
    stepPlayer.muted = video.muted;
    if (link !== currentStep) {
      closeStep();
      currentStep = link;
      const [from, to] = link.hash.slice(3).split(",").map(Number);
      stepEnd = to;
      link.prepend(stepPlayer);
      if (!stepPlayer.src) stepPlayer.src = link.href.split("#")[0];
      stepPlayer.currentTime = from;
    }
    if (
      link.getBoundingClientRect().bottom > window.innerHeight ||
      link.getBoundingClientRect().top < 0
    ) {
      link.scrollIntoView({ block: "center" });
    }
    stepPlayer.play().catch((error) => {
      if (currentStep !== link || error.name === "AbortError") return;
      closeStep();
      window.location.href = link.href;
    });
  });
}
video.addEventListener("play", closeStep);
stepPlayer.addEventListener("play", () => updateStep("Pause"));
stepPlayer.addEventListener("pause", () => updateStep("Resume"));
stepPlayer.addEventListener("timeupdate", () => {
  if (stepPlayer.currentTime >= stepEnd) closeStep();
});
stepPlayer.addEventListener("ended", closeStep);
