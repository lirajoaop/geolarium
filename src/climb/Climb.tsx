"use client";

import { useEffect, useEffectEvent, useImperativeHandle, useRef, useState, type Ref, type RefObject } from "react";
import { PEAKS, type PeakId } from "@/engine/peaks";
import type { Band } from "@/engine/prompts";
import type { Scene, SceneState } from "./scene";

export type ClimbHandle = { zoomBy: (factor: number) => void };

type Props = {
  ref?: Ref<ClimbHandle>;
  state: SceneState;
  stage: RefObject<HTMLElement | null>;
  /** Where the height is written as the balloon flies. */
  meter: RefObject<HTMLElement | null>;
  metres: (m: number) => string;
  /** Name and height of each peak, for the signs over them. */
  sign: (id: PeakId) => { name: string; height: string };
  tipFor: (id: string, band: Band | null) => string;
  onPeak: (id: PeakId) => void;
  onArrive: () => void;
  /** This device can't draw the scene. */
  onFail: () => void;
};

const SIGN =
  "absolute top-0 left-0 rounded-xl bg-ink/85 px-2.5 py-1 text-center text-[0.8125rem] leading-tight font-semibold whitespace-nowrap text-paper opacity-0 origin-bottom transition-[opacity,background-color,color] duration-300 data-passed:bg-verdete data-passed:text-on-verdete";
const TIP = "absolute top-0 left-0 rounded-full bg-ink px-3 py-1.5 text-[0.9375rem] font-bold whitespace-nowrap text-paper opacity-0 transition-opacity duration-200";

/** The climb in 3D behind the page. The game goes on without it while it opens. */
export function Climb({ ref, state, stage, meter, metres, sign, tipFor, onPeak, onArrive, onFail }: Props) {
  const layer = useRef<HTMLDivElement>(null);
  const signs = useRef<(HTMLDivElement | null)[]>([]);
  const tip = useRef<HTMLDivElement>(null);
  const scene = useRef<Scene | null>(null);
  const [ready, setReady] = useState(false);
  const events = useEffectEvent(() => ({ tipFor, onPeak, onArrive, onFail, metres }));
  const current = useEffectEvent(() => state);

  useImperativeHandle(ref, () => ({ zoomBy: (factor) => scene.current?.zoomBy(factor) }), []);

  useEffect(() => {
    // Made here, not by React: a canvas that lost its context can't get another.
    const canvas = document.createElement("canvas");
    canvas.className = "absolute inset-0 size-full";
    layer.current!.prepend(canvas);
    // Taken now: React lets go of its own before the scene stops drawing.
    const parts = { canvas, stage: stage.current!, signs: [...signs.current] as HTMLDivElement[], tip: tip.current! };
    let closed = false;
    const fail = () => {
      if (!closed) events().onFail();
    };
    import("./scene")
      .then(({ createScene }) =>
        createScene(
          parts,
          {
            tipFor: (id, band) => events().tipFor(id, band),
            onAltitude: (m) => {
              if (meter.current) meter.current.textContent = events().metres(m);
            },
            onPeak: (id) => events().onPeak(id),
            onArrive: () => events().onArrive(),
            onFail: fail,
          },
          () => closed,
        ),
      )
      .then((opened) => {
        if (closed) return opened.dispose();
        scene.current = opened;
        opened.show(current());
        setReady(true);
      })
      .catch(fail);
    return () => {
      closed = true;
      scene.current?.dispose();
      scene.current = null;
      canvas.remove();
      setReady(false);
    };
  }, [stage, meter]);

  useEffect(() => {
    if (scene.current) scene.current.show(state);
    // Nothing to watch yet: the balloon is already there.
    else if (state.flight) events().onArrive();
  }, [state]);

  return (
    <div ref={layer} aria-hidden="true" data-ready={ready || undefined} className="pointer-events-none fixed inset-0 -z-10 overflow-hidden opacity-0 transition-opacity duration-700 data-ready:opacity-100">
      {PEAKS.map(({ id }, i) => {
        const { name, height } = sign(id);
        return (
          <div
            key={id}
            ref={(el) => {
              signs.current[i] = el;
            }}
            className={SIGN}
          >
            {name}
            <span className="block font-normal tabular-nums">{height}</span>
          </div>
        );
      })}
      <div ref={tip} className={TIP} />
    </div>
  );
}
