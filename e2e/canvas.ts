import type { Page } from "@playwright/test";

/** Takes the 3D away, or has it on a machine without a graphics card, with its frames counted as if they came on time, one each `frameMs`. */
export async function onCanvas(page: Page, webgl: "off" | "any", frameMs = 16) {
  await page.addInitScript(({ webgl, frameMs }) => {
    const original = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, kind: string, options?: object) => unknown;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, options?: object) {
      if (kind !== "webgl2") return original.call(this, kind, options);
      return webgl === "off" ? null : original.call(this, kind, { ...options, failIfMajorPerformanceCaveat: false });
    } as typeof HTMLCanvasElement.prototype.getContext;
    if (webgl === "off") return;
    const parameter = WebGL2RenderingContext.prototype.getParameter;
    WebGL2RenderingContext.prototype.getParameter = function (this: WebGL2RenderingContext, name: number) {
      const value = parameter.call(this, name);
      return typeof value === "string" ? "a graphics card" : value;
    };
    const next = window.requestAnimationFrame.bind(window);
    let now = performance.now();
    window.requestAnimationFrame = (draw) => next(() => draw((now += frameMs)));
  }, { webgl, frameMs });
}
