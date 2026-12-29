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

import { Play, X } from "lucide-react";
import { useRef } from "react";
import { useTranslation } from "./Language";

export function ProductDemo() {
  const t = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const player = useRef<HTMLVideoElement>(null);

  function showDemo() {
    dialog.current?.showModal();
    const video = player.current;
    if (!video) return;
    video.currentTime = 0;
    // Native playback controls remain available when autoplay is blocked.
    void video.play().catch(() => {});
  }

  return (
    <>
      <button className="watch-demo" type="button" aria-haspopup="dialog" onClick={showDemo}>
        <Play aria-hidden="true" fill="currentColor" /> {t("Watch demo")}{" "}
        <time dir="ltr">0:15</time>
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="demo-name"
        className="product-demo"
        onClose={() => player.current?.pause()}
      >
        <div>
          <b id="demo-name">{t("Village Hand Pump Check · Hindi · Test run")}</b>
          <button
            type="button"
            aria-label={t("Close demo")}
            onClick={() => dialog.current?.close()}
          >
            <X />
          </button>
        </div>
        <video
          ref={player}
          src="/checkpoint2/boli.mp4"
          aria-label={t("Boli survey creation and voice demo with English captions")}
          controls
          playsInline
          preload="none"
        >
          <track kind="captions" src="/checkpoint2/boli.vtt" srcLang="hi" label="हिन्दी" />
        </video>
        <div>
          <small>
            {t("Bulbul speaks and Saaras transcribes.")} {t("Sarvam 105B interprets the replies.")}{" "}
            {t("No phone call was placed.")}
          </small>
          <a href="/checkpoint2/">{t("Step-by-step demo")}</a>
        </div>
      </dialog>
    </>
  );
}
