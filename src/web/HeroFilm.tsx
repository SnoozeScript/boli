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

import { Pause, Play, X } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "./Language";
import "./hero-film.css";

const poster = "/demo/poster.webp";

export function HeroFilm() {
  const t = useTranslation();

  const player = useRef<HTMLVideoElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [unavailable, setUnavailable] = useState(false);

  function watch() {
    const video = player.current;
    if (!video) return;
    setOpen(true);
    video.play().catch(() => {
      if (video.error) setUnavailable(true);
    });
    if (document.activeElement !== trigger.current) {
      requestAnimationFrame(() => video.focus({ preventScroll: true }));
    }
  }

  function close() {
    player.current?.pause();
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  return (
    <section
      className="film"
      aria-labelledby="film-title"
      onKeyDown={(event) => {
        if (event.key === "Escape" && open && !unavailable && !document.fullscreenElement) close();
      }}
    >
      <div className="film-intro">
        <h2 id="film-title">
          {t("Boli in")} <em>{t("action")}</em>
        </h2>
        <p>{t("Run phone surveys in the language people speak at home.")}</p>
        <div className="film-action">
          {unavailable ? (
            <a className="cta" href="/demo/#title">
              {t("Read the story")}
            </a>
          ) : (
            <button
              type="button"
              className="cta"
              ref={trigger}
              aria-controls="boli-film"
              onClick={() => (playing ? player.current?.pause() : watch())}
            >
              {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
              {playing ? t("Pause video") : t("Play video")}
            </button>
          )}
          {!unavailable && <small>1:04</small>}
        </div>
      </div>
      <div className="film-frame">
        {unavailable && (
          <p aria-live="polite">{t("The video couldn’t load. You can still read the story.")}</p>
        )}
        {!unavailable && !open && (
          <button
            className="film-poster"
            type="button"
            aria-label={t("Watch the Boli demo")}
            aria-controls="boli-film"
            onClick={watch}
          >
            <img src={poster} alt="" width="1920" height="1080" loading="lazy" />
            <Play aria-hidden="true" />
          </button>
        )}
        {!unavailable && (
          <div className="hero-film" hidden={!open}>
            <button
              type="button"
              className="close-film"
              aria-label={t("Close demo")}
              onClick={close}
            >
              <X aria-hidden="true" />
            </button>
            <video
              id="boli-film"
              ref={player}
              aria-label={t("Run phone surveys in the language people speak at home.")}
              src="/demo/boli-demo.mp4"
              poster={poster}
              width="1920"
              height="1080"
              preload="none"
              controls
              playsInline
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onEnded={() => setPlaying(false)}
              onError={() => setUnavailable(true)}
            >
              <track kind="captions" src="/demo/en.vtt" srcLang="en" label="English" />
              <track kind="captions" src="/demo/hi.vtt" srcLang="hi" label="हिन्दी" />
            </video>
          </div>
        )}
      </div>
    </section>
  );
}
