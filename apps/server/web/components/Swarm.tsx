import { useEffect, useRef, type RefObject } from "react";
import { drawStill, SHAPE_FONTS, startSwarm, type Tone } from "../lib/swarm.ts";

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const grainCount = () => (window.innerWidth < 720 ? 6500 : 16000);

/**
 * The landing's swarm. With motion, one fixed canvas whose grains travel between the `[data-swarm]`
 * anchors under `root`. With reduced motion, each anchor gets its own still drawing instead.
 */
export function Swarm({ root }: { root: RefObject<HTMLElement | null> }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let live = true;
    let stop = () => {};
    const ready = Promise.all(SHAPE_FONTS.map((f) => document.fonts.load(f))).catch(() => []);

    if (!reducedMotion() && canvas.current) {
      const c = canvas.current;
      void ready.then(() => {
        if (live) stop = startSwarm(c, el, grainCount()).stop;
      });
    } else {
      // Still: draw each anchor once, again when its shape changes or the page resizes.
      const paint = (a: HTMLElement) => {
        let cv = a.querySelector<HTMLCanvasElement>(":scope > canvas");
        if (!cv) {
          cv = document.createElement("canvas");
          cv.setAttribute("aria-hidden", "true");
          a.append(cv);
        }
        drawStill(cv, a.dataset.swarm ?? "", (a.dataset.swarmTone as Tone) ?? "light", Math.round(grainCount() * 0.8));
      };
      const all = () => el.querySelectorAll<HTMLElement>("[data-swarm]").forEach(paint);
      const watch = new MutationObserver((ms) => ms.forEach((m) => paint(m.target as HTMLElement)));
      void ready.then(() => {
        if (!live) return;
        all();
        el.querySelectorAll("[data-swarm]").forEach((a) => watch.observe(a, { attributes: true, attributeFilter: ["data-swarm"] }));
      });
      window.addEventListener("resize", all);
      stop = () => {
        watch.disconnect();
        window.removeEventListener("resize", all);
      };
    }
    return () => {
      live = false;
      stop();
    };
  }, [root]);

  return <canvas ref={canvas} className="swarm" aria-hidden="true" />;
}
