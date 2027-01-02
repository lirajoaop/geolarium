import { PEAKS, type PeakId } from "@/engine/peaks";
import { SUMMIT_M, type Band, type Prompt } from "@/engine/prompts";
import { flagOf, planClimb, SCENE_RHYTHM, viewOf, type Climbing } from "./flight";
import { closeGfx, createGfx, type Target, type Uniforms } from "./gl";
import { createGlobeView, type Area } from "./globe-view";
import { clamp, dot, IDENTITY, invert, lerp, lookAt, mix, MIRROR, multiply, normalize, perspective, project, sub, type Mat4, type Vec3 } from "./matrix";
import { balloonMesh, flagsMesh, gridMesh } from "./models";
import { createPace } from "./pace";
import { directionOf, placeByNumeric, placeOf, PLACES, RAD, type Place } from "./places";
import { angleAt, EVEREST, landing, MOUNTAINS, mountainUniform, placeAt, signPlace, towardsPeak } from "./route";
import { arrivalShot, endShot, type Reach } from "./shots";
import { loadWorldMap, type Bands, type WorldMap } from "./world-map";

/**
 * The climb in 3D: a balloon going up a spiral around Everest, and the globe
 * that shows the right answers after each question. It knows nothing of the
 * rules: the page says what to show (`show`) and hears when a flight ends.
 */

/** What the page wants on screen. */
export type SceneState = {
  /** Height the balloon belongs at, in metres. */
  altitude: number;
  /** Going there now, or shaken by a wrong answer; null to simply be there. */
  flight: "climb" | "gust" | null;
  /** The whole mountain in view, with the way up drawn. */
  over: boolean;
  /** The question on screen, whose map is prepared while the player thinks. */
  prompt: Prompt | null;
  /** The country answered, while the globe shows the result. */
  guess: string | null;
  /** The band lit on the globe. */
  band: Band;
  /** A country to turn the globe to; a new object turns again. */
  look: { id: string } | null;
};

export type SceneParts = {
  canvas: HTMLCanvasElement;
  /** The part of the screen left free for the scene, which takes the fingers and the keys that turn the globe. */
  stage: HTMLElement;
  /** Signs over the mountains, in the order of `PEAKS`. */
  signs: readonly HTMLElement[];
  /** The name over the country in focus on the globe. */
  tip: HTMLElement;
};

export type SceneEvents = {
  /** What the tip says of a country; the band is null when it was not right. */
  tipFor: (id: string, band: Band | null) => string;
  onAltitude: (metres: number) => void;
  onPeak: (id: PeakId) => void;
  /** The flight asked for is over. */
  onArrive: () => void;
  /** The scene can't go on, and is closed. */
  onFail: () => void;
};

export type Scene = {
  show: (state: SceneState) => void;
  zoomBy: (factor: number) => void;
  dispose: () => void;
};

const GUST_MS = 2000;
const SUN = normalize([-0.75, 0.44, 0.65]);
/** Half the side of the ground, as in the shaders. */
const HALF = 160;
const EMBERS = 640;
/** Specks of snow blown from a peak as its flag goes up. */
const PUFF = 110;
/** A peak reached longer ago than this was reached out of sight: nothing blows there. */
const FRESH_MS = 400;
/** How long a sign takes to swell and settle as its peak is reached. */
const SWELL_MS = 500;
const TRAIL = 110;
/** Lets the page settle on a new question before its map is painted. */
const PREPARE_MS = 350;
/** After a wrong answer, how long the globe stays on it before turning to the nearest right one. */
const TURN_AWAY_MS = 2600;
/** How much each band rises from the globe, in radii. */
const BAND_RISE = 0.0124;
/** Room a sign takes on the screen, in CSS pixels: of two closer than this, only the highest peak shows its own. */
const SIGN = { width: 96, height: 44 };
/** A country this far from the middle of the globe is out of view (cosine). */
const IN_VIEW = 0.75;

/** The places of `PEAKS`, and of their signs, from the highest down. */
const FROM_THE_TOP = PEAKS.map((_, i) => EVEREST - i);
/** Place, speed and life left of an ember or of a speck of snow. */
type Speck = [number, number, number, number, number, number, number];
/** A peak the view is given to: its place in `PEAKS`, how much of the view it has and the time since its flag went up. */
type View = { i: number; part: number; since: number };

const sunColor = (climbed: number): Vec3 =>
  mix(mix([4.4, 3.9, 3.2], [3.6, 2.75, 2.0], clamp(climbed * 1.7)), [2.7, 1.65, 1.5], clamp(climbed * 2 - 1));
const directionTo = (place: Place) => directionOf(place.lat, place.lng);

/** Opens the scene, or throws where the browser can't draw it. */
export async function createScene(parts: SceneParts, events: SceneEvents, isClosed: () => boolean): Promise<Scene> {
  const { canvas, stage, signs, tip } = parts;
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const phone = Math.min(window.innerWidth, window.innerHeight) < 600;
  const quality = phone ? { bake: 512, grid: 260, steps: 14, snow: 500, scale: 1.25, map: 2048 } : { bake: 1024, grid: 420, steps: 22, snow: 1100, scale: 1.4, map: 4096 };

  const gfx = await createGfx(canvas, isClosed);
  const { gl, shared } = gfx;
  gl.disable(gl.DITHER);

  const ground = bake();
  const land = gridMesh(gfx, quality.grid);
  const landInWater = gridMesh(gfx, 130);
  const balloon = balloonMesh(gfx);
  const flags = flagsMesh(gfx, ground);
  const emberData = new Float32Array(EMBERS * 8);
  const embers = gfx.attributes(emberData, [4, 4], gl.DYNAMIC_DRAW);
  const snow = gfx.attributes(
    new Float32Array(quality.snow * 8).map((_, i) => (i % 8 < 4 ? Math.random() : 1)),
    [4, 4],
    gl.STATIC_DRAW,
  );
  const skyLight = gfx.target(512, 256, { mipmaps: true, repeat: "x" });
  shared.env = skyLight.color;

  // --- Size of the picture.
  let scale = Math.min(window.devicePixelRatio || 1, quality.scale);
  const pace = createPace(scale);
  let width = 0;
  let height = 0;
  let resized = true;
  let screen: { smooth: Target; scene: Target; mirror: Target; air: Target; glow: Target } | null = null;
  /** Cameras of the last full frame: the globe is drawn over that one, still. */
  let still: { iv: Mat4; pv: Mat4 } | null = null;
  let lastView: Mat4 | null = null;

  function resize() {
    resized = false;
    if (screen) Object.values(screen).forEach(gfx.free);
    width = Math.max(2, Math.round(canvas.clientWidth * scale));
    height = Math.max(2, Math.round(canvas.clientHeight * scale));
    canvas.width = width;
    canvas.height = height;
    screen = {
      smooth: gfx.smoothTarget(width, height),
      scene: gfx.target(width, height, { depth: true }),
      mirror: gfx.target(width >> 1, height >> 1, { depth: true }),
      air: gfx.target(Math.max(1, Math.round(width * 0.4)), Math.max(1, Math.round(height * 0.4))),
      glow: gfx.target(width >> 1, height >> 1, { mipmaps: true }),
    };
    still = lastView = null;
  }

  /** Draws once what never changes, and returns the height of the ground at a place. */
  function bake(): (x: number, z: number) => number {
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    Object.assign(shared, { L: SUN, T: 0, A: 0, cam: [0, 0, 0], Bp: [0, -999, 0], SC: [1, 1, 1], burn: 0, P: mountainUniform() } satisfies Uniforms);
    const side = quality.bake;
    const bumps = gfx.target(512, 512, { repeat: "both", mipmaps: true });
    gfx.into(bumps);
    gfx.fill("tile");
    gfx.mipmaps(bumps.color);
    shared.dt = bumps.color;
    const heights = gfx.target(side, side);
    gfx.into(heights);
    gfx.fill("height");
    shared.hm = heights.color;
    const read = new Float32Array(side * side * 4);
    gl.readPixels(0, 0, side, side, gl.RGBA, gl.FLOAT, read);
    const shadows = gfx.target(side, side);
    gfx.into(shadows);
    gfx.fill("occ");
    shared.sm = shadows.color;
    return (x, z) => {
      const i = Math.floor((x / (2 * HALF) + 0.5) * side);
      const j = Math.floor((z / (2 * HALF) + 0.5) * side);
      return i < 0 || j < 0 || i >= side || j >= side ? -9 : read[(j * side + i) * 4];
    };
  }

  // --- The balloon.
  let state: SceneState | null = null;
  let altitude = 0;
  let startedAt = 0;
  /** The last climb, which goes on counting after its end, and how many of its peaks were told. */
  let climb: Climbing | null = null;
  let told = 0;
  /** How high each flag is, in the order of `PEAKS`. */
  const hoisted = new Float32Array(PEAKS.length);
  let views: View[] = [];
  /** Heights gone through, for the trail at the end. */
  let trail: number[] = [0];
  let burn = 0;
  let gust = 0;
  let kick = 0;
  let zoomedOut = 0;
  let orbit = 0;
  let sparks: Speck[] = [];
  let puffs: Speck[] = [];
  let frames = 0;
  let last = performance.now();
  let frameRequest = 0;
  let closed = false;
  /** The free part of the screen, which moves smoothly as the panels change. */
  let free: Area | null = null;

  /** Time since the climb began; without motion, it is over at once. */
  const sinceStart = (now: number) => (calm ? Infinity : now - startedAt);

  function moveBalloon(now: number, dt: number, seconds: number) {
    if (state?.flight && climb) {
      const ms = sinceStart(now);
      const before = altitude;
      altitude = climb.heightAt(ms);
      trail.push(altitude);
      events.onAltitude(altitude);
      for (; told < climb.arrivals.length && ms >= climb.arrivals[told].at; told++) {
        const { i, at } = climb.arrivals[told];
        if (ms - at < FRESH_MS) blowSnow(i);
        events.onPeak(PEAKS[i].id);
      }
      burn += ((climb.burnsAt(ms) ? 0.85 + 0.15 * Math.sin(seconds * 31) : 0) - burn) * 0.12;
      if (ms >= climb.ms) arrive();
      return (altitude - before) / Math.max(dt, 0.001);
    }
    burn *= 0.93;
    if (state?.flight && now - startedAt > (calm ? 0 : GUST_MS)) arrive();
    return 0;
  }

  /** Brings the flags and the views to this moment of the climb. */
  function greetPeaks(now: number) {
    const ms = sinceStart(now);
    PEAKS.forEach(({ height }, i) => {
      const arrival = climb?.arrivals.find((a) => a.i === i);
      hoisted[i] = arrival ? flagOf(arrival, ms) : Number(altitude >= height);
    });
    views = calm || !climb ? [] : climb.arrivals.map((a) => ({ i: a.i, part: viewOf(a, ms), since: ms - a.at })).filter(({ part }) => part > 0);
  }

  function blowSnow(i: number) {
    const [x, z, top] = MOUNTAINS[i];
    for (let k = 0; k < PUFF; k++) {
      const angle = Math.random() * 2 * Math.PI;
      const speed = 1 + Math.random() * 8;
      puffs.push([x, top - 1 + Math.random(), z, Math.cos(angle) * speed, 1 + Math.random() * 4, Math.sin(angle) * speed, 1]);
    }
  }

  function arrive() {
    if (!state?.flight) return;
    state = { ...state, flight: null };
    events.onArrive();
  }

  function freeArea(dt: number): Area {
    const rect = stage.getBoundingClientRect();
    // The panel leaves during a flight, so the scene has the room down to the bottom.
    const bottom = state?.flight ? canvas.clientHeight : rect.bottom;
    const target = { left: rect.left, right: rect.right, top: rect.top, bottom };
    if (!free) return target;
    const k = calm ? 1 : 1 - Math.exp(-dt * 5);
    return {
      left: lerp(free.left, target.left, k),
      right: lerp(free.right, target.right, k),
      top: lerp(free.top, target.top, k),
      bottom: lerp(free.bottom, target.bottom, k),
    };
  }

  function drawLand(view: Mat4, inWater: boolean) {
    const clip = Number(inWater);
    gl.enable(gl.DEPTH_TEST);
    gfx.select("terr", { vp: view, clip });
    gfx.drawMesh(inWater ? landInWater : land);
    gfx.select("obj", { vp: view, clip, mo: shared.mo });
    gfx.drawMesh(balloon);
    gfx.select("obj", { vp: view, clip, mo: IDENTITY, up: hoisted });
    gfx.drawMesh(flags);
  }

  function draw(now: number) {
    const elapsed = now - last;
    const dt = Math.min(0.05, elapsed / 1000);
    last = now;
    const change = document.hidden ? null : pace.frame(elapsed);
    if (change === "give-up") return fail();
    if (change) scale = change.scale;
    // In the same frame that draws it again: a canvas that changes size goes blank.
    if (change || resized) resize();
    if (!screen) return;
    const seconds = (now / 1000) % 3600;
    free = freeArea(dt);
    const [w, h] = [canvas.clientWidth, canvas.clientHeight];
    globe.tick(dt, free, h);

    // The globe covers the scene, which then stays as it was.
    if (globe.isOpen && globe.show > 0.985 && still) {
      shared.T = seconds;
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gfx.into(null);
      finish(screen, { ...still, mb: 0 });
      drawGlobe();
      return;
    }

    const speed = moveBalloon(now, dt, seconds);
    greetPeaks(now);
    kick += (clamp(speed / 900) - kick) * 0.05;
    gust *= 0.975;
    const climbed = altitude / SUMMIT_M;
    const landed = climb ? climb.landedAt(sinceStart(now)) : Number(altitude >= SUMMIT_M);
    let path = placeAt(altitude);
    const ahead = placeAt(altitude + 30);
    const onward = normalize([ahead[0] - path[0], 0, ahead[2] - path[2]]);
    const outward = normalize([path[0], 0, path[2]]);
    for (const { i, part } of views) if (i !== EVEREST) path = towardsPeak(path, i, part);
    path = landing(path, landed);
    const bob = calm ? 0 : Math.sin(seconds * 0.9) * 0.16 * (1 - landed);
    const shake = Math.sin(seconds * 5) * gust * 1.6;
    const at: Vec3 = [
      path[0] + onward[0] * shake + outward[0] * gust * 3.2,
      path[1] + bob + Math.sin(seconds * 7) * gust * 0.7,
      path[2] + onward[2] * shake + outward[2] * gust * 3.2,
    ];

    // The camera follows from behind and steps back at the end, to show as much of the mountain as fits.
    zoomedOut += (Number(state?.over ?? false) - zoomedOut) * (calm ? 1 : 1 - Math.exp(-dt * 1.1));
    if (state?.over && !calm) orbit += dt * 0.03 * zoomedOut;
    const aspect = w / h;
    const narrow = aspect < 0.8;
    const away = zoomedOut * zoomedOut * (3 - 2 * zoomedOut);
    const back = (narrow ? 27 : 23) + kick * 5;
    const aside = 5 + Math.sin(seconds * 0.13) * 1.2;
    const near: Vec3 = [
      at[0] - onward[0] * back + outward[0] * aside,
      at[1] - 1.2 + Math.sin(seconds * 0.17) * 0.8 - kick * 3,
      at[2] - onward[2] * back + outward[2] * aside,
    ];
    const farAngle = angleAt(climbed) - 0.35 + orbit;
    const farAway = narrow ? 330 : 205;
    const fov = (narrow ? 0.98 : 0.86) + kick * 0.12;
    const reach: Reach = { x: (Math.tan(fov / 2) * aspect * (free.right - free.left)) / w, y: (Math.tan(fov / 2) * (free.bottom - free.top)) / h };
    let camera = near;
    let target: Vec3 = [at[0] + onward[0] * 5 - outward[0] * 1.5, at[1] - 0.6 + kick * 1.5, at[2] + onward[2] * 5 - outward[2] * 1.5];
    for (const { i, part } of views) {
      const shot = arrivalShot(i, at, reach);
      camera = mix(camera, shot.camera, part);
      // The eye stays with the balloon while it is far from the peak.
      target = mix(target, shot.target, part * part);
    }
    const end = endShot(farAngle, farAway, reach, (2 * Math.tan(fov / 2) * SIGN.height) / h);
    camera = mix(camera, end.camera, away);
    camera[1] = Math.max(camera[1], ground(camera[0], camera[2]) + 2.2, 1.3);
    target = mix(target, end.target, away);
    const centre: [number, number] = [(free.left + free.right) / w - 1, 1 - (free.top + free.bottom) / h];
    const eye = lookAt(camera, target);
    const view = multiply(perspective(fov, aspect, 0.5, 3500, centre), eye);
    const iv = invert(view);

    const swing = calm ? 0 : Math.sin(seconds * 1.1) * 0.035 * (1 - landed) + Math.sin(seconds * 9) * gust * 0.22;
    const [c, s, cy, sy] = [Math.cos(swing), Math.sin(swing), Math.cos(seconds * 0.05), Math.sin(seconds * 0.05)];
    const model = multiply(
      new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, ...at, 1]),
      new Float32Array([cy, 0, -sy, 0, 0, 1, 0, 0, sy, 0, cy, 0, 0, 0, 0, 1]),
    );
    const sun = sunColor(climbed);
    Object.assign(shared, { T: seconds, A: climbed, cam: camera, Bp: at, burn, mo: model, SC: sun } satisfies Uniforms);

    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    if (frames++ % 4 === 0) {
      gfx.into(skyLight);
      gfx.fill("env");
      gfx.mipmaps(skyLight.color);
    }
    // Above this height the sea is too far to tell its reflection.
    if (camera[1] < 72) {
      const mirrored = multiply(view, MIRROR);
      gfx.into(screen.mirror);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST);
      gfx.fill("sky", { iv: invert(mirrored), cam: [camera[0], -camera[1], camera[2]] });
      drawLand(mirrored, true);
    }
    gfx.into(screen.smooth);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gfx.fill("sky", { iv });
    drawLand(view, false);
    gfx.select("water", { vp: view, refl: screen.mirror.color, res: [width, height] });
    gfx.drawFlat();
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    drawPoints(view, at, camera[1], dt, seconds);

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, screen.smooth.frame);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, screen.scene.frame);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    gfx.into(screen.air);
    gfx.fill("vol", { dep: screen.scene.depth, iv, N: quality.steps });
    gfx.into(screen.glow);
    gfx.fill("copy", { sc: screen.scene.color });
    gfx.mipmaps(screen.glow.color!);
    gfx.into(null);
    finish(screen, { iv, pv: lastView ?? view, mb: calm || elapsed > 120 ? 0 : clamp(16 / elapsed, 0.3, 1.2) * 0.7 });
    lastView = view;
    still = { iv, pv: view };
    placeSigns(view, camera, free, w, h);
    drawGlobe();
  }

  /** The final image, on the screen. */
  function finish(targets: NonNullable<typeof screen>, own: Uniforms) {
    gfx.fill("post", { ...own, sc: targets.scene.color, vo: targets.air.color, dep: targets.scene.depth, bl: targets.glow.color, res: [width, height] });
  }

  function drawPoints(view: Mat4, at: Vec3, cameraHeight: number, dt: number, seconds: number) {
    const around = (size: number) => (Math.random() - 0.5) * size;
    // Beside a peak the burner is off.
    if (state?.flight === "climb" && !calm && (burn > 0.4 || !climb?.arrivals.length)) {
      for (let i = 0; i < 3; i++) sparks.push([at[0] + around(0.7), at[1] - 3.2, at[2] + around(0.7), around(1.6), -1.5 - Math.random() * 3, around(1.6), 1]);
    }
    let count = 0;
    // The snow goes first: more embers than fit would leave it out.
    puffs = puffs.filter((p) => {
      for (let i = 0; i < 3; i++) {
        p[i] += p[i + 3] * dt;
        p[i + 3] *= 1 - dt * 1.6;
      }
      p[4] -= dt * 2.2;
      p[6] -= dt * 0.75;
      if (p[6] <= 0 || count >= EMBERS) return false;
      emberData.set([p[0], p[1], p[2], 0.16 + 0.5 * (1 - p[6]), 0.6, 0.7, 0.85, p[6] * 0.8], count++ * 8);
      return true;
    });
    sparks = sparks.filter((p) => {
      for (let i = 0; i < 3; i++) p[i] += p[i + 3] * dt;
      p[3] += Math.sin(seconds * 6 + p[1]) * dt * 3;
      p[6] -= dt * 0.55;
      if (p[6] <= 0 || count >= EMBERS) return false;
      emberData.set([p[0], p[1], p[2], 0.13 * p[6] + 0.04, 7 * p[6], 2.6 * p[6], 0.5, p[6]], count++ * 8);
      return true;
    });
    if (state?.over) {
      const step = Math.max(1, Math.floor(trail.length / TRAIL));
      for (let i = 0; i < trail.length && count < EMBERS; i += step) emberData.set([...placeAt(trail[i]), 1.5, 5, 3, 0.7, zoomedOut], count++ * 8);
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.depthMask(false);
    const px = (height / Math.tan(0.45)) * 0.9;
    if (count) {
      gfx.select("pts", { vp: view, mode: 0, px });
      gl.bindVertexArray(embers.array);
      gl.bindBuffer(gl.ARRAY_BUFFER, embers.buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, emberData.subarray(0, count * 8));
      gl.drawArrays(gl.POINTS, 0, count);
    }
    if (cameraHeight > 34 && !calm) {
      gfx.select("pts", { vp: view, mode: 1, px });
      gl.bindVertexArray(snow.array);
      gl.drawArrays(gl.POINTS, 0, quality.snow);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
  }

  /** Puts each sign over its mountain, unless the ground or another sign hides it or it is out of the free part. */
  function placeSigns(view: Mat4, camera: Vec3, area: Area, w: number, h: number) {
    const placed: [number, number][] = [];
    // The peak being reached goes first, then the highest.
    const first = views.filter(({ part }) => part > 0.5).map(({ i }) => i);
    for (const i of [...first, ...FROM_THE_TOP.filter((i) => !first.includes(i))]) {
      const spot = signPlace(i);
      const on = project(view, spot);
      const [px, py] = [(on.x * 0.5 + 0.5) * w, (0.5 - on.y * 0.5) * h];
      let visible =
        on.ahead > 0 &&
        globe.show <= 0.15 &&
        (Boolean(state?.over) || Math.hypot(...sub(spot, camera)) < 95) &&
        px > area.left + 34 &&
        px < area.right - 34 &&
        py > area.top + 24 &&
        py < area.bottom - 4 &&
        !placed.some(([ox, oy]) => Math.abs(ox - px) < SIGN.width && Math.abs(oy - py) < SIGN.height);
      for (let j = 1; visible && j < 24; j++) {
        const [sx, sy, sz] = mix(camera, spot, j / 24);
        if (ground(sx, sz) > sy + 0.5) visible = false;
      }
      const sign = signs[i];
      sign.style.opacity = visible ? "1" : "0";
      if (visible) {
        placed.push([px, py]);
        const swelling = views.find((v) => v.i === i)?.since ?? 0;
        sign.style.transform = `translate(${px}px,${py}px) translate(-50%,-100%) scale(${1 + 0.25 * Math.sin(Math.PI * clamp(swelling / SWELL_MS))})`;
      }
      sign.toggleAttribute("data-passed", hoisted[i] > 0);
    }
  }

  // --- The globe.
  let map: WorldMap | null = null;
  const mapTextures = { colors: mapTexture(), mask: mapTexture() };
  let bands: Bands = new Map();
  /** What the sheets of the map hold now, so nothing is painted twice. */
  let painted: string | null = null;
  let focused: Place | null = null;
  let timer = 0;
  const globe = createGlobeView(stage, { calm, onTap: tap });

  function mapTexture(): WebGLTexture {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, Math.log2(quality.map) + 1, gl.RGBA8, quality.map, quality.map / 2);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  function upload(texture: WebGLTexture, sheet: HTMLCanvasElement) {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, sheet);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  const bandsOf = (prompt: Prompt): Bands => new Map(prompt.answers.map((a) => [placeOf(a.id).numeric, a.band]));

  function paint(prompt: Prompt) {
    if (painted === prompt.id || !map) return;
    bands = bandsOf(prompt);
    map.paint(bands);
    painted = prompt.id;
  }

  function lightBand(band: Band) {
    if (!map) return;
    map.raise(bands, band);
    upload(mapTextures.mask, map.mask);
  }

  function reveal({ prompt, guess, band }: SceneState) {
    if (!prompt || !guess || !map) return;
    const place = placeOf(guess);
    const right = prompt.answers.some((a) => a.id === guess);
    paint(prompt);
    map.mark(place, right);
    upload(mapTextures.colors, map.colors);
    // The sheet now has this answer on it.
    painted = null;
    lightBand(band);
    focused = place;
    globe.open(place);
    if (right) return;
    timer = window.setTimeout(() => {
      if (!globe.isOpen || globe.steered || focused !== place) return;
      const nearest = closest([...bands.keys()].flatMap((numeric) => placeByNumeric(numeric) ?? []), directionTo(place));
      if (nearest && dot(directionTo(nearest), directionTo(place)) < IN_VIEW) look(nearest, 1);
    }, TURN_AWAY_MS);
  }

  function closest(places: readonly Place[], to: Vec3): Place | null {
    return places.reduce<Place | null>((best, p) => (!best || dot(directionTo(p), to) > dot(directionTo(best), to) ? p : best), null);
  }

  function look(place: Place, zoom = Math.max(globe.zoomTo, place.zoom)) {
    focused = place;
    globe.goTo(place, zoom);
  }

  /** Lights a band and, when none of its countries is in view, turns to the nearest. */
  function pick(band: Band) {
    lightBand(band);
    const facing = globe.facing();
    const nearest = closest(PLACES.filter((p) => bands.get(p.numeric) === band), facing);
    if (!nearest) return;
    if (dot(directionTo(nearest), facing) < IN_VIEW) look(nearest, globe.zoomTo);
    else focused = nearest;
  }

  function tap(x: number, y: number) {
    const spot = globe.spotAt(x, y);
    if (!spot || !map) return;
    // A small country takes a tap beside it, as wide as a finger.
    const reach = Math.cos(Math.max(1.6 * RAD, 14 / globe.radius));
    const column = closest(PLACES.filter((p) => p.small && dot(directionTo(p), directionOf(spot.lat, spot.lng)) > reach), directionOf(spot.lat, spot.lng));
    focused = column ?? map.at(spot.lat, spot.lng) ?? focused;
  }

  function drawGlobe() {
    if (globe.show === 0) {
      tip.style.opacity = "0";
      return;
    }
    const ratio = width / canvas.clientWidth;
    const [x, y] = globe.centre;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gfx.fill("globe", {
      rot: globe.rotation(),
      ctr: [x * ratio, (canvas.clientHeight - y) * ratio],
      rad: globe.radius * ratio,
      show: globe.show,
      gw: globe.grown,
      texW: quality.map,
      col: mapTextures.colors,
      msk: mapTextures.mask,
    });
    gl.disable(gl.BLEND);
    drawTip();
  }

  function drawTip() {
    if (!focused || globe.show <= 0.8) {
      tip.style.opacity = "0";
      return;
    }
    const band = bands.get(focused.numeric) ?? null;
    const text = events.tipFor(focused.id, band);
    if (tip.textContent !== text) tip.textContent = text;
    const spot = globe.locate(focused, (band ?? 0) * BAND_RISE * Math.min(1, globe.grown));
    const margin = tip.offsetWidth / 2 + 8;
    tip.style.transform = `translate(${clamp(spot.x, margin, canvas.clientWidth - margin)}px,${spot.y - 8}px) translate(-50%,-100%)`;
    tip.style.opacity = spot.facing > 0.12 ? "1" : "0";
  }

  // --- Opening and closing.
  function fail() {
    dispose();
    events.onFail();
  }

  function onLost(e: Event) {
    e.preventDefault();
    fail();
  }

  function dispose() {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(frameRequest);
    window.clearTimeout(timer);
    sizes.disconnect();
    globe.dispose();
    canvas.removeEventListener("webglcontextlost", onLost);
    closeGfx(canvas);
  }

  function loop(now: number) {
    frameRequest = requestAnimationFrame(loop);
    draw(now);
  }

  canvas.addEventListener("webglcontextlost", onLost);
  const sizes = new ResizeObserver(() => {
    resized = true;
  });
  sizes.observe(canvas);

  // Without the map (offline), the result stays in the panel alone.
  loadWorldMap(quality.map)
    .then((loaded) => {
      if (closed) return;
      map = loaded;
      if (state?.guess) reveal(state);
      else if (state?.prompt) paint(state.prompt);
    })
    .catch(() => {});

  frameRequest = requestAnimationFrame(loop);

  return {
    show(next) {
      if (closed) return;
      const before = state;
      state = next;
      if (next.flight && next.flight !== before?.flight) {
        // It counts from the last frame. Opened in the middle of a flight, that one is over and its peaks are no news.
        startedAt = before ? last : -Infinity;
        climb = before && next.flight === "climb" ? planClimb(altitude, next.altitude, SCENE_RHYTHM) : null;
        told = 0;
        if (next.flight === "gust" && !calm) gust = 1;
      }
      // Put there at once: on opening, in another round, or as a flight is called off.
      const moved = altitude !== next.altitude || Boolean(before?.flight);
      if ((!next.flight || !before) && moved) {
        altitude = next.altitude;
        climb = null;
        trail = Array.from({ length: TRAIL }, (_, i) => (altitude * i) / (TRAIL - 1));
      }
      if (!before || (!next.flight && before.altitude !== next.altitude)) events.onAltitude(altitude);
      if (!next.over) orbit = 0;

      if (next.guess && next.guess !== before?.guess) reveal(next);
      else if (next.guess && next.band !== before?.band) pick(next.band);
      else if (next.guess && next.look && next.look !== before?.look) look(placeOf(next.look.id));
      if (!next.guess && globe.isOpen) globe.close();
      if (next.prompt && !next.guess && next.prompt.id !== painted) {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => state?.prompt && !state.guess && paint(state.prompt), PREPARE_MS);
      }
    },
    zoomBy: globe.zoomBy,
    dispose,
  };
}
