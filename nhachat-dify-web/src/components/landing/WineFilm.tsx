"use client";

import { useEffect, useRef } from "react";
import styles from "./landing.module.css";

const LOAD_LIMIT_MS = 20_000;

/**
 * Canvas behind the landing page. The 3D code loads after the page is readable.
 * If it cannot run (no WebGL2, blocked file, too slow), [data-plain] turns the page into normal text and buttons.
 */
export function WineFilm() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const film = canvas.closest<HTMLElement>("[data-film]")!;
    const stop = new AbortController();
    const plain = () => {
      if (stop.signal.aborted) return;
      stop.abort();
      film.dataset.plain = "";
    };

    if (!document.createElement("canvas").getContext("webgl2")) return plain();

    const timer = setTimeout(plain, LOAD_LIMIT_MS);
    canvas.addEventListener("webglcontextlost", plain, { signal: stop.signal });
    import("./scene")
      .then((scene) => scene.play(film, canvas, stop.signal))
      .then(() => clearTimeout(timer))
      .catch((error) => {
        console.error("Landing scene failed:", error);
        plain();
      });

    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, []);

  return <canvas ref={ref} className={styles.canvas} aria-hidden="true" />;
}
