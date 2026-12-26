import { type ComponentProps, useEffect, useState } from "react";
import { useTranslation } from "./Language";
import "./studio-loader.css";

type Editor = typeof import("./builder/Studio").default;
let loaded: Editor | undefined;

async function loadStudio() {
  loaded ??= (await import("./builder/Studio")).default;
  return loaded;
}

// Warm the editor on intent. Navigation handles any load error.
export function preloadStudio() {
  if (!loaded) void loadStudio().catch(() => {});
}

export function Studio(props: ComponentProps<Editor>) {
  const t = useTranslation();

  // A completed preload should paint the editor on the first frame.
  const [Editor, setEditor] = useState(() => loaded);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (Editor || failed) return;
    loadStudio().then(
      (component) => setEditor(() => component),
      () => setFailed(true),
    );
  }, [Editor, failed]);

  if (failed)
    return (
      <main className="waiting">
        <p role="alert">{t("Could not open the builder. Check your connection and try again.")}</p>
        <button type="button" onClick={() => setFailed(false)}>
          {t("Try again")}
        </button>
        <a className="return-link" href="#dashboard">
          {t("Back to dashboard")}
        </a>
      </main>
    );
  return Editor ? <Editor {...props} /> : <StudioLoader />;
}

export function StudioLoader() {
  const t = useTranslation();

  return (
    <main className="studio-loading">
      <div className="app-bar" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
      <div className="loading-panels">
        <div aria-hidden="true" />
        <div className="loading-editor">
          <div role="status">{t("Opening builder…")}</div>
        </div>
        <div aria-hidden="true" />
      </div>
    </main>
  );
}
