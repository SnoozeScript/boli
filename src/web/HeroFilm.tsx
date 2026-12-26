import { Pause, Play, X } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import poster from "./film-intro.webp";
import "./hero-film.css";

export function HeroFilm({ children }: { children: ReactNode }) {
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
            aria-label="Watch demo, 36 seconds"
            aria-controls="boli-film"
            onClick={() => watch(true)}
          >
            <Play aria-hidden="true" />
            <span>Watch demo</span>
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
            Boli in <em>action</em>
          </h2>
          <p>
            A village is planning a digital skills workshop. See how local trainers use a phone
            survey to decide what to teach.
          </p>
          <div className="film-action">
            {unavailable ? (
              <a className="cta" href="/demo/#title">
                Read the story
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
                {playing ? "Pause video" : "Play video"}
              </button>
            )}
            {!unavailable && <small>0:36</small>}
          </div>
        </div>
        <div className="film-frame" ref={frame}>
          {unavailable && (
            <p aria-live="polite">The video couldn’t load. You can still read the story.</p>
          )}
          {!unavailable && !open && (
            <button
              className="film-poster"
              type="button"
              aria-label="Play Digital skills for everyone"
              aria-controls="boli-film"
              onClick={() => watch()}
            >
              <img src={poster} alt="" width="1280" height="720" loading="lazy" />
              <Play aria-hidden="true" />
            </button>
          )}
          {!unavailable && (
            <div className="hero-film" hidden={!open}>
              <button type="button" className="close-film" aria-label="Close demo" onClick={close}>
                <X aria-hidden="true" />
              </button>
              <video
                id="boli-film"
                ref={player}
                aria-label="Digital skills for everyone, a Boli phone survey"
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
              </video>
            </div>
          )}
        </div>
      </section>
    </section>
  );
}
