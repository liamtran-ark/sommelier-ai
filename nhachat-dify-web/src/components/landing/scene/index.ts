import * as THREE from "three";
import { createBottle } from "./bottle";
import { BOWL, createGlass } from "./glass";
import { createStage } from "./stage";
import { createStream } from "./stream";
import { createTable } from "./table";
import { clamp, createPointer, createScroller, ease, easeInOut, lerp, seg } from "./util";

/** Wine level in the glass, cm from the table: before and after the pour. */
const EMPTY = 10;
const POURED = 12.75;
/** Where the bottle is put down after pouring; further right on small phones. */
const BOTTLE_X = 10.4;
const BOTTLE_Z = -13;

/**
 * Plays the film behind the landing page.
 * Time drives the pour (`clock`), scroll drives the rest (`p`, 0..1): look at the colour, swirl, look through the glass.
 * State goes to the page as data attributes on `film` and its [data-act] sections; landing.module.css styles them.
 * Resolves once the first frames are on screen. Aborting `signal` stops it.
 */
export async function play(film: HTMLElement, canvas: HTMLCanvasElement, signal: AbortSignal) {
  if (signal.aborted) return;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const st = await createStage(canvas);
  const [spots, bottle] = await Promise.all([createTable(st), createBottle()]);
  if (signal.aborted) return st.r.dispose();

  const wine = createGlass(st);
  const glass = wine.group;
  const streamColor = new THREE.Vector3(1.5, 8.5, 6.5);
  const stream = createStream(st, streamColor);
  wine.uniforms.uJs.value.copy(streamColor);
  const arm = new THREE.Group();
  arm.add(bottle.group);
  st.scene.add(arm);

  const scroll = createScroller(film.parentElement!.lastElementChild as HTMLElement, 0.4, still);
  const pointer = createPointer(signal);
  const [opening, tasting, closing] = film.querySelectorAll<HTMLElement>("[data-act]");
  const notes = tasting.querySelectorAll<HTMLElement>("li");
  const headline = opening.querySelector("h1")!;
  const lead = opening.querySelector("p")!;

  /* phones: the words are above and below the glass, so the camera measures them. Screen heights go from 0 (top) to 1 */
  const below = (e: HTMLElement) => (e.offsetTop + e.offsetHeight) / st.h + 0.01;
  const view = 2 * Math.tan((st.cam.fov * Math.PI) / 360);
  /** Where the rim is when the camera looks at height y. */
  const rim = (distance: number, pitch: number, y: number) =>
    0.5 - ((BOWL.yt - y) * Math.cos(pitch) + BOWL.rt * Math.sin(pitch)) / (view * distance);

  /* dragging a finger across the glass rocks the wine */
  let dragX: number | null = null;
  window.addEventListener(
    "touchmove",
    (e) => {
      const x = e.touches[0].clientX;
      if (dragX !== null) wine.kick((x - dragX) * 0.05, 0);
      dragX = x;
    },
    { passive: true, signal },
  );
  window.addEventListener("touchend", () => (dragX = null), { signal });

  const start = performance.now();
  let last = start;
  let clock = 0;
  let spin = 0;
  let tilt = 0;
  let frames = 0;
  const eye = new THREE.Vector3();
  const target = new THREE.Vector3();

  const show = (act: HTMLElement, opacity: number, shift: number) => {
    act.style.opacity = String(opacity);
    act.style.transform = `translateY(${shift}px)`;
    act.toggleAttribute("data-on", opacity > 0);
    act.toggleAttribute("data-live", opacity > 0.6);
  };

  function draw(now: number) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    const t = (now - start) / 1000;
    const p = scroll(dt);
    pointer.step(dt);
    st.size();
    const tall = st.tall;

    /* phones: the whole glass, 23 cm on screen, fits between the headline and the text; the bottle stands clear of the headline */
    const fit = tall ? Math.max(118, 23 / view / Math.max(0.2, lead.offsetTop / st.h - 0.02 - below(headline))) : 0;
    const headlineEnd = (headline.offsetLeft + headline.offsetWidth - st.w / 2) / st.h;
    const bottleX = tall ? Math.max(BOTTLE_X, headlineEnd * view * (fit - BOTTLE_Z) + 2.6) : BOTTLE_X;

    /* the pour; plays fast once the visitor scrolls on, and is over at once on a page opened further down or without motion */
    if (still || (frames < 3 && p > 0.06)) clock = 9;
    else clock += dt * (p > 0.06 ? 6 : 1);
    const streamStart = seg(clock, 0.45, 0.72);
    const streamEnd = seg(clock, 2.55, 2.95);
    const filled = ease(seg(clock, 0.75, 2.85));
    const level = lerp(EMPTY, POURED, filled);
    wine.level = level;
    wine.wine = filled > 0.004;
    if (clock > 1.75) film.dataset.said = "";

    const tip = easeInOut(seg(clock, 0, 0.55));
    const lipX = tall ? 2.3 : 2.9;
    const lipY = tall ? 24.9 : 26.2;
    const pourAngle = tall ? 1.74 : 1.98;
    const raise = easeInOut(seg(clock, 2.55, 3.5));
    const putDown = easeInOut(seg(clock, 2.95, 4.4));
    arm.visible = clock > 0;
    if (clock < 2.55) {
      arm.position.set(lipX + (1 - tip) * 9, lipY + (1 - tip) * 8, 0);
      arm.rotation.z = lerp(1.15, pourAngle, tip);
    } else {
      arm.position.set(
        lerp(lipX + raise * 5, bottleX, putDown),
        lerp(lipY + raise * 7, bottle.lip, putDown),
        BOTTLE_Z * putDown,
      );
      arm.rotation.z = pourAngle * (1 - raise);
    }
    const landsAt = stream.set(lipX + 0.12, lipY - 0.5, -9, level, streamEnd, streamStart, t);
    const pouring = streamStart > 0.9 && streamEnd < 0.2;
    wine.hit += (Number(pouring) - wine.hit) * Math.min(1, dt * (pouring ? 9 : 2.4));
    wine.hx = landsAt - glass.position.x;
    wine.uniforms.uJet.value.copy(stream.inGlass);
    if (pouring) wine.kick((Math.random() - 0.5) * 16 * dt, (Math.random() - 0.5) * 12 * dt);

    /* the glass: tilt to look at the colour, then swirl, but not before the pour is over; it also leans a little after the mouse */
    const swirl = putDown * seg(p, 0.16, 0.3) * (1 - seg(p, 0.42, 0.6));
    spin += (swirl - spin) * Math.min(1, dt * 3);
    wine.spin = spin * 1.1;
    const turn = t * 7.2;
    const look = putDown * seg(p, 0.04, 0.16) * (1 - seg(p, 0.2, 0.32));
    tilt += (clamp(pointer.x * 0.1, -0.12, 0.12) * putDown * (1 - seg(p, 0.6, 0.7)) - tilt) * Math.min(1, dt * 5);
    const tiltZ = -tilt - look * 0.36 + Math.cos(turn) * 0.07 * spin;
    const tiltX = Math.sin(turn) * 0.07 * spin + clamp(pointer.y * 0.04, -0.05, 0.05);
    const lift = look * 1.6 + spin * 0.7 + Math.abs(Math.sin(tiltZ)) * 3.9;
    glass.position.set(Math.cos(turn + 1.57) * 0.55 * spin, lift, Math.sin(turn + 1.57) * 0.55 * spin);
    glass.rotation.set(tiltX, 0, tiltZ);
    wine.kick(clamp(-pointer.vx * 0.55, -3, 3) * dt * 4, clamp(-pointer.vy * 0.35, -2, 2) * dt * 4);
    wine.kick(
      (Math.tan(-tiltZ) + Math.cos(turn + 0.5) * 0.3 * spin) * 46 * dt,
      (Math.tan(tiltX) + Math.sin(turn + 0.5) * 0.3 * spin) * 46 * dt,
    );
    spots[0].set(glass.position.x, glass.position.z, 4.1 + lift * 0.3, 0.55 / (1 + lift * 0.45));
    spots[1].set(bottleX, BOTTLE_Z, 4.4, 0.6 * putDown);

    /* the camera: across the table, then close, then through the wine into the room */
    const near = ease(seg(p, 0, 0.5));
    const through = easeInOut(seg(p, 0.55, 0.92));
    const along = (a: number, b: number, c: number) => lerp(lerp(a, b, near), c, through);
    const distance = along(tall ? fit : 74, tall ? 66 : 48, tall ? 42 : 38);
    const pitch = along(tall ? 0.15 : 0.095, tall ? 0.19 : 0.06, 0.035) + pointer.y * 0.012;
    const yaw = along(-0.04, 0, -0.12) + (tall ? 0.06 : 0) + pointer.x * 0.05;
    target.set(0, along(tall ? 9.8 : 10.8, 13.2, 13.4), 0);
    eye.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    st.cam.position.copy(eye.multiplyScalar(distance).add(target));
    st.cam.lookAt(target);
    st.focus = distance;
    /* slide the glass aside for the text, and darken the side the text is on */
    const shade = st.fin.uniforms.uLeft.value;
    if (tall) {
      const nearShift = Math.max(0.09, below(notes[2]) - rim(66, 0.19, 13.2));
      st.view(0, along(below(headline) - rim(fit, 0.15, 9.8), nearShift, -0.16));
      shade.set(lerp(0.14, 0.2, near), lerp(0.46, 0.36, near), 1, 1.12 * (1 - through));
    } else {
      st.view(along(0.2, 0.19, 0.17), 0);
      shade.set(0.06, along(0.66, 0.6, 0.58), 0, along(0.95, 1.15, 1));
    }
    wine.step(dt);
    st.render(t, dt);

    /* the words */
    const first = 1 - seg(p, 0.02, 0.13);
    show(opening, first, (first - 1) * (tall ? 12 : 40));
    tasting.toggleAttribute("data-on", p > 0.1 && p < 0.7);
    notes.forEach((note, i) => {
      const from = 0.13 + i * 0.12;
      const to = 0.55 + i * 0.02;
      const visible = ease(seg(p, from, from + 0.08)) * (1 - ease(seg(p, to, to + 0.08)));
      note.style.opacity = String(visible);
      note.style.transform = `translateY(${(1 - visible) * (p > 0.5 ? -26 : 26)}px)`;
    });
    const end = ease(seg(p, 0.84, 0.95));
    show(closing, end, (1 - end) * 30);
    film.toggleAttribute("data-middle", p > 0.12 && p < 0.84);
  }

  return new Promise<void>((resolve) => {
    function frame(now: number) {
      if (signal.aborted) {
        st.r.dispose();
        return resolve();
      }
      draw(now);
      /* the first two frames compile the shaders; start the pour after them */
      if (++frames === 2) {
        film.dataset.ready = "";
        clock = -0.2;
        resolve();
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  });
}
