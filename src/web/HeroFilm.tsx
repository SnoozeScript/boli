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
import { type ReactNode, useRef, useState } from "react";
import { nativeName } from "../language";
import { localizeCaptions } from "./catalog";
import poster from "./film-intro.webp";
import { useInterfaceLanguage, useInterfaceLocale, useTranslation } from "./Language";
import "./hero-film.css";

export function HeroFilm({ children }: { children: ReactNode }) {
  const t = useTranslation();
  const language = useInterfaceLanguage();
  const locale = useInterfaceLocale();

  const frame = useRef<HTMLDivElement>(null);
  const player = useRef<HTMLVideoElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [unavailable, setUnavailable] = useState(false);

  // Playback belongs in the permanent 16:9 frame below the illustration.
  // Only the hero shortcut should scroll there. Local controls keep the page still.
  function watch(fromHero = false) {
    const video = player.current;
    if (!video) return;
    if (fromHero) frame.current?.scrollIntoView({ block: "center" });
    setOpen(true);
    video.play().catch(() => {
      if (video.error) setUnavailable(true);
    });
    if (fromHero || document.activeElement !== trigger.current) {
      requestAnimationFrame(() => video.focus({ preventScroll: true }));
    }
  }

  function close() {
    player.current?.pause();
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  return (
    <section className="hero">
      <div className="hero-scene">
        {children}
        {!unavailable && (
          <button
            type="button"
            className="watch-film"
            aria-label={t("Watch demo, 36 seconds")}
            aria-controls="boli-film"
            onClick={() => watch(true)}
          >
            <Play aria-hidden="true" />
            <span>{t("Watch demo")}</span>
            <small>0:36</small>
          </button>
        )}
      </div>

      <section
        className="film"
        aria-labelledby="film-title"
        onKeyDown={(event) => {
          if (event.key === "Escape" && open && !unavailable && !document.fullscreenElement)
            close();
        }}
      >
        <div className="film-intro">
          <h2 id="film-title">
            {t("Boli in")} <em>{t("action")}</em>
          </h2>
          <p>
            {t(
              "A village is planning a digital skills workshop. See how local trainers use a phone survey to decide what to teach.",
            )}
          </p>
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
            {!unavailable && <small>0:36</small>}
          </div>
        </div>
        <div className="film-frame" ref={frame}>
          {unavailable && (
            <p aria-live="polite">{t("The video couldn’t load. You can still read the story.")}</p>
          )}
          {!unavailable && !open && (
            <button
              className="film-poster"
              type="button"
              aria-label={t("Play Digital skills for everyone")}
              aria-controls="boli-film"
              onClick={() => watch()}
            >
              <img src={poster} alt="" width="1280" height="720" loading="lazy" />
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
                aria-label={t("Digital skills for everyone, a Boli phone survey")}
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
                <track
                  key={locale}
                  kind="captions"
                  src="/demo/en.vtt"
                  srcLang={locale}
                  label={nativeName(language)}
                  onLoad={(event) => localizeCaptions(event.currentTarget, t)}
                />
              </video>
            </div>
          )}
        </div>
      </section>
    </section>
  );
}
