import { Play, X } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import "./hero-film.css";

export function HeroFilm({ children }: { children: ReactNode }) {
  const player = useRef<HTMLVideoElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [unavailable, setUnavailable] = useState(false);

  function watch() {
    setOpen(true);
    const video = player.current;
    if (!video) return;
    video.play().catch(() => {
      if (video.error) setUnavailable(true);
    });
  }

  const close = useCallback(() => {
    player.current?.pause();
    setOpen(false);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }, []);

  useEffect(() => {
    if (!open) return;
    const video = player.current;
    video?.focus({ preventScroll: true });
    video?.closest(".hero")?.scrollIntoView({ block: "start" });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.fullscreenElement) close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, close]);

  return (
    <section className="hero">
      {children}
      <button
        type="button"
        className="watch-film"
        hidden={open}
        ref={trigger}
        aria-label="Watch demo, 36 seconds"
        aria-controls="boli-film"
        onClick={watch}
      >
        <Play aria-hidden="true" />
        <span>Watch demo</span>
        <small>0:36</small>
      </button>
      <div className="hero-film" hidden={!open}>
        <button type="button" className="close-film" aria-label="Close demo" onClick={close}>
          <X aria-hidden="true" />
        </button>
        {unavailable ? (
          <p>
            The video couldn’t load. <a href="/demo/#title">Read the story</a>
          </p>
        ) : (
          <video
            id="boli-film"
            ref={player}
            aria-label="Digital skills for everyone, a Boli phone survey"
            src="/demo/boli-demo.mp4"
            poster="/demo/poster.webp"
            width="1920"
            height="1080"
            preload="none"
            controls
            playsInline
            onError={() => setUnavailable(true)}
          >
            <track kind="captions" src="/demo/en.vtt" srcLang="en" label="English" />
          </video>
        )}
      </div>
    </section>
  );
}
