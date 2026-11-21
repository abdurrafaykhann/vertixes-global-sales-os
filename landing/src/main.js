import "./style.css";
import Lenis from "lenis";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { STAGES, GROUPS, PAGES, HIGHLIGHTS, GATE_RULES, SAMPLE_NUMBERS, SOFTWARE_FACTS, HONEST, STACK, DEMO_URL } from "./content.js";

gsap.registerPlugin(ScrollTrigger);

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches || new URLSearchParams(location.search).has("reduced");
const coarse = matchMedia("(hover: none), (pointer: coarse)").matches;
const mobile = innerWidth < 820 || (coarse && innerWidth < 1024);
const shot = (slug) => `/shots/${slug}.webp`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

if (reduced) document.documentElement.classList.add("reduced");

/* ───────────── 3D scene (falls back to a plain dark page without WebGL) ───────────── */
// Three.js is loaded lazily so the page text paints first.
let scene = null;
import("./scene.js").then(({ createScene }) => {
  try {
    scene = createScene($("#gl"), { mobile, reduced });
    if (reduced) scene.setProgress(0.18);
    if (!coarse) addEventListener("pointermove", (e) => scene.setPointer((e.clientX / innerWidth - 0.5) * 2, -(e.clientY / innerHeight - 0.5) * 2), { passive: true });
    ScrollTrigger.refresh();
  } catch (e) {
    document.body.classList.add("no-webgl");
    console.warn("WebGL unavailable, continuing without the 3D scene.", e);
  }
});

/* ───────────── build the DOM from the content ───────────── */
// pipeline rail + stacked screenshots (+ a static list used only with reduced motion)
const rail = $("#rail");
const frame = $("#stFrame");
STAGES.forEach((s, i) => {
  rail.insertAdjacentHTML("beforeend", `<li data-i="${i}"><i>${i + 1}</i><span>${esc(s.label)}</span></li>`);
  frame.insertAdjacentHTML("beforeend", `<img src="${shot(s.shot)}" alt="${esc(s.title)}: ${esc(s.page)} screen (sample data)" decoding="async" ${i < 2 ? "" : 'loading="lazy"'} data-i="${i}" />`);
});
$("#stagesStatic").innerHTML = STAGES.map((s, i) => `
  <article class="stage-static"><div><p class="kicker">${String(i + 1).padStart(2, "0")} / ${STAGES.length} · ${esc(s.page)}</p><h3 class="h3">${esc(s.title)}</h3><p class="body" style="margin-top:14px">${esc(s.text)}</p>
  <ul class="ticks">${s.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul></div><img src="${shot(s.shot)}" loading="lazy" alt="${esc(s.title)} screen (sample data)" /></article>`).join("");
$("#stTotal").textContent = String(STAGES.length);

// highlights
$("#track").innerHTML = HIGHLIGHTS.map((h) => `
  <article class="slide"><div class="frame"><img src="${shot(h.slug)}" decoding="async" alt="${esc(h.title)} (sample data)" /></div>
  <div class="slide-meta"><span class="k">${esc(h.kicker)}</span><h3>${esc(h.title)}</h3><p>${esc(h.text)}</p></div></article>`).join("");

// atlas
$("#tabs").innerHTML = [{ id: "all", label: "All" }, ...GROUPS].map((g, i) => `<button type="button" class="chip" role="tab" aria-selected="${i === 0}" aria-pressed="${i === 0}" data-group="${g.id}">${esc(g.label)}</button>`).join("");
$("#grid").innerHTML = PAGES.map((p) => `
  <button type="button" class="card" data-slug="${p.slug}" data-group="${p.group}" aria-label="${esc(p.title)}: open larger">
    <span class="thumb"><img src="${shot(p.slug)}" loading="lazy" decoding="async" alt="" /></span>
    <span class="meta"><span class="route">${esc(p.route)}</span><h3>${esc(p.title)}</h3><p>${esc(p.text)}</p></span></button>`).join("");
$("#atlas-h").textContent = `All ${PAGES.length} views, in plain language.`;

// numbers
$("#sampleNums").innerHTML = SAMPLE_NUMBERS.map((n) => `<li data-reveal><b data-n="${n.n}">0</b><span>${esc(n.label)}</span><small>${esc(n.note)}</small></li>`).join("");
$("#factNums").innerHTML = SOFTWARE_FACTS.map((f) => `<li data-reveal><b ${/^\d+$/.test(f.big) && f.big !== "0" ? `data-n="${f.big}"` : ""}>${/^\d+$/.test(f.big) && f.big !== "0" ? "0" : esc(f.big)}</b><span>${esc(f.label)}</span><small>${esc(f.note)}</small></li>`).join("");
$("#honGrid").innerHTML = HONEST.map((h) => `<article class="hon" data-reveal><h3>${esc(h.title)}</h3><p>${esc(h.text)}</p></article>`).join("");
$("#stackGrid").innerHTML = STACK.map((s) => `<li data-reveal><b>${esc(s.k)}</b><span>${esc(s.v)}</span></li>`).join("");

document.documentElement.classList.add("js-ready");

/* ───────────── preloader ───────────── */
const pre = $("#preloader");
const preNum = $("#preNum");
const preBar = $("#preBar");
const counter = { v: 0 };
let realProgress = 0;
function loadImage(src) {
  return new Promise((res) => { const im = new Image(); im.onload = im.onerror = () => res(); im.src = src; });
}
async function preload() {
  const tasks = [document.fonts ? document.fonts.ready : Promise.resolve(), loadImage(shot("overview")), loadImage(shot(STAGES[0].shot)), loadImage(shot(STAGES[1].shot))];
  let done = 0;
  await Promise.all(tasks.map((t) => Promise.resolve(t).then(() => { done++; realProgress = done / tasks.length; })));
  realProgress = 1;
}
const minTime = new Promise((r) => setTimeout(r, reduced ? 200 : 1500));
gsap.ticker.add(() => {
  counter.v += (realProgress * 100 - counter.v) * 0.08;
  const shown = Math.min(100, Math.round(counter.v));
  preNum.textContent = String(shown).padStart(3, "0");
  preBar.style.width = shown + "%";
});

/* ───────────── smooth scrolling ───────────── */
let lenis = null;
if (!reduced) {
  lenis = new Lenis({ lerp: 0.085, smoothWheel: true });
  lenis.on("scroll", ScrollTrigger.update);
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
  lenis.stop();
}
$$('a[href^="#"]').forEach((a) =>
  a.addEventListener("click", (e) => {
    const t = $(a.getAttribute("href"));
    if (!t) return;
    e.preventDefault();
    if (lenis) lenis.scrollTo(t, { duration: 1.6, easing: (x) => 1 - Math.pow(1 - x, 4) });
    else t.scrollIntoView({ behavior: "auto" });
  })
);

/* ───────────── intro ───────────── */
function intro() {
  if (reduced) {
    pre.style.display = "none";
    $$(".line > span").forEach((s) => (s.style.transform = "none"));
    return;
  }
  gsap.set(".line > span", { yPercent: 108 });
  const tl = gsap.timeline({ defaults: { ease: "expo.out" } });
  tl.to(pre, { clipPath: "circle(0% at 50% 50%)", duration: 1.15, ease: "power4.inOut", onComplete: () => (pre.style.display = "none") })
    .to(".line > span", { yPercent: 0, duration: 1.4, stagger: 0.12 }, "-=0.55")
    .to(".reveal-up", { opacity: 1, y: 0, duration: 1.1, stagger: 0.1 }, "-=1.0")
    .from(".nav", { autoAlpha: 0, y: -24, duration: 1.1 }, "-=1.0")
    .add(() => lenis && lenis.start(), "-=0.9");
}
Promise.all([preload(), minTime]).then(() => {
  counter.v = 100;
  preNum.textContent = "100";
  preBar.style.width = "100%";
  setTimeout(intro, 120);
});

/* ───────────── pipeline: fly through the tunnel, swap the stage ───────────── */
const N = STAGES.length;
const GATES = 11; // matches the number of gate rings in scene.js
const stageProgress = (f) => clamp((f + 0.6) / (GATES + 0.2) / 0.93, 0, 1);
let current = -1;
const copyEls = [$("#stNum"), $("#stPage"), $("#stTitle"), $("#stText"), $("#stBullets")];
function setStage(i, instant = false) {
  if (i === current) return;
  const first = current === -1;
  current = i;
  const s = STAGES[i];
  $$("li", rail).forEach((li, k) => { li.classList.toggle("on", k === i); li.classList.toggle("done", k < i); });
  $$("img", frame).forEach((im) => im.classList.toggle("on", Number(im.dataset.i) === i));
  $("#stCaption").textContent = `${s.page} screen`;
  const fill = () => {
    $("#stNum").textContent = String(i + 1).padStart(2, "0");
    $("#stPage").textContent = s.page;
    $("#stTitle").textContent = s.title;
    $("#stText").textContent = s.text;
    $("#stBullets").innerHTML = s.bullets.map((b) => `<li>${esc(b)}</li>`).join("");
  };
  if (instant || first || reduced) return fill();
  gsap.killTweensOf(".stage-copy > *");
  gsap.to(".stage-copy > *", { opacity: 0, y: -12, duration: 0.18, stagger: 0.02, ease: "power2.in", onComplete: () => { fill(); gsap.fromTo(".stage-copy > *", { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.7, stagger: 0.06, ease: "expo.out" }); } });
}
setStage(0, true);

if (!reduced) {
  ScrollTrigger.create({
    trigger: "#top", start: "top top", end: "bottom top", scrub: true,
    onUpdate: (self) => scene && scene.setProgress(self.progress * 0.03),
  });
  ScrollTrigger.create({
    trigger: "#run", start: "top top", end: "bottom bottom", scrub: true,
    onUpdate: (self) => {
      const s = self.progress * N;
      const idx = clamp(Math.floor(s), 0, N - 1);
      setStage(idx);
      if (scene) {
        scene.setProgress(Math.max(0.03, stageProgress(clamp(s - 0.8, 0, N - 1))));
        scene.setDim(self.progress > 0.992 ? 0.3 : 1);
      }
    },
    onLeave: () => scene && scene.setDim(0.3),
    onEnterBack: () => scene && scene.setDim(1),
  });
  ScrollTrigger.create({ trigger: "#safeguards", start: "top bottom", onEnterBack: () => scene && scene.setDim(0.3) });
  ScrollTrigger.create({ trigger: "#top", start: "top top", end: "bottom top", onLeaveBack: () => scene && scene.setDim(1) });
}

// gentle 3D tilt on the stage screenshot
if (!coarse && !reduced) {
  const shotEl = $("#stageShot");
  const rx = gsap.quickTo(frame, "rotationX", { duration: 0.6, ease: "power3.out" });
  const ry = gsap.quickTo(frame, "rotationY", { duration: 0.6, ease: "power3.out" });
  shotEl.addEventListener("pointermove", (e) => {
    const r = shotEl.getBoundingClientRect();
    ry(((e.clientX - r.left) / r.width - 0.5) * 7);
    rx(-((e.clientY - r.top) / r.height - 0.5) * 5);
  });
  shotEl.addEventListener("pointerleave", () => { rx(0); ry(0); });
}

/* ───────────── SendGate model ───────────── */
const facts = Object.fromEntries(GATE_RULES.map((r) => [r.key, true]));
const rulesEl = $("#rules");
rulesEl.innerHTML = GATE_RULES.map((r, i) => `<li class="rule" data-k="${r.key}"><span class="n">${String(i + 1).padStart(2, "0")}</span><span class="t">${esc(r.label)}</span><button type="button" class="sw" role="switch" aria-checked="true" aria-label="${esc(r.label)}"></button></li>`).join("");
function renderGate() {
  const failing = GATE_RULES.findIndex((r) => !facts[r.key]);
  $$(".rule", rulesEl).forEach((li, i) => {
    const k = GATE_RULES[i].key;
    li.classList.toggle("fail", i === failing);
    li.classList.toggle("skipped", failing !== -1 && i > failing);
    $(".sw", li).setAttribute("aria-checked", String(facts[k]));
  });
  const stamp = $("#stamp");
  stamp.classList.toggle("blocked", failing !== -1);
  $("#stampMain").textContent = failing === -1 ? "SENT" : "BLOCKED";
  $("#stampWhy").textContent = failing === -1 ? `All ${GATE_RULES.length} checks passed.` : `Rule ${failing + 1}: ${GATE_RULES[failing].block}`;
}
rulesEl.addEventListener("click", (e) => {
  const li = e.target.closest(".rule");
  if (!li) return;
  facts[li.dataset.k] = !facts[li.dataset.k];
  renderGate();
});
const PRESETS = { ok: [], noapproval: ["approved"], unsub: ["unsub"], kill: ["kill"], demo: ["demo"] };
$$("[data-preset]").forEach((b) => b.addEventListener("click", () => {
  GATE_RULES.forEach((r) => (facts[r.key] = !PRESETS[b.dataset.preset].includes(r.key)));
  $$("[data-preset]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  renderGate();
}));
renderGate();

/* ───────────── highlights (horizontal scroll) ───────────── */
if (!reduced) {
  const track = $("#track");
  const dist = () => Math.max(0, track.scrollWidth - innerWidth + parseFloat(getComputedStyle(track).paddingRight || 0));
  ScrollTrigger.create({
    trigger: "#showcase", start: "top top", end: "bottom bottom", scrub: true, invalidateOnRefresh: true,
    onUpdate: (self) => gsap.set(track, { x: -dist() * self.progress }),
  });
}

/* ───────────── atlas: filter + lightbox ───────────── */
const cards = $$(".card");
$("#tabs").addEventListener("click", (e) => {
  const b = e.target.closest("[data-group]");
  if (!b) return;
  $$("#tabs .chip").forEach((x) => { x.setAttribute("aria-selected", String(x === b)); x.setAttribute("aria-pressed", String(x === b)); });
  const g = b.dataset.group;
  cards.forEach((c) => c.classList.toggle("hidden", g !== "all" && c.dataset.group !== g));
  if (!reduced) gsap.fromTo(cards.filter((c) => !c.classList.contains("hidden")), { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.6, stagger: 0.03, ease: "expo.out" });
  setTimeout(() => ScrollTrigger.refresh(), 80);
});

const lb = $("#lightbox");
let lastFocus = null;
const bySlug = Object.fromEntries(PAGES.map((p) => [p.slug, p]));
function openLightbox(slug) {
  const p = bySlug[slug];
  if (!p) return;
  lastFocus = document.activeElement;
  $("#lbImg").src = shot(slug);
  $("#lbImg").alt = `${p.title} screen (sample data)`;
  $("#lbRoute").textContent = p.route;
  $("#lbTitle").textContent = p.title;
  $("#lbText").textContent = p.text;
  lb.hidden = false;
  lenis && lenis.stop();
  document.body.style.overflow = "hidden";
  $("#lbClose").focus();
}
function closeLightbox() {
  lb.hidden = true;
  lenis && lenis.start();
  document.body.style.overflow = "";
  lastFocus && lastFocus.focus();
}
cards.forEach((c) => c.addEventListener("click", () => openLightbox(c.dataset.slug)));
$("#lbClose").addEventListener("click", closeLightbox);
lb.addEventListener("click", (e) => { if (e.target === lb) closeLightbox(); });
addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !lb.hidden) closeLightbox();
  if (e.key === "Tab" && !lb.hidden) {
    const f = $$("button, a[href]", lb);
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
});

/* ───────────── reveals + counters ───────────── */
if (!reduced) {
  $$("[data-reveal]").forEach((el) => {
    gsap.to(el, { opacity: 1, y: 0, duration: 1.1, ease: "expo.out", scrollTrigger: { trigger: el, start: "top 90%", once: true } });
  });
}
$$("[data-n]").forEach((el) => {
  const target = Number(el.dataset.n);
  const fmt = (v) => Math.round(v).toLocaleString("en-GB");
  if (reduced) return (el.textContent = fmt(target));
  const o = { v: 0 };
  ScrollTrigger.create({ trigger: el, start: "top 92%", once: true, onEnter: () => gsap.to(o, { v: target, duration: 1.9, ease: "power3.out", onUpdate: () => (el.textContent = fmt(o.v)) }) });
});

/* ───────────── nav, progress, cursor, magnetic, copy ───────────── */
const nav = $("#nav");
const bar = $("#progress i");
let lastY = 0;
function onScroll(y) {
  const max = document.documentElement.scrollHeight - innerHeight;
  bar.style.transform = `scaleX(${max > 0 ? clamp(y / max, 0, 1) : 0})`;
  nav.classList.toggle("hide", y > lastY && y > 240);
  lastY = y;
}
if (lenis) lenis.on("scroll", ({ scroll }) => onScroll(scroll));
else addEventListener("scroll", () => onScroll(scrollY), { passive: true });

if (!coarse) {
  const cur = $("#cursor");
  const cx = gsap.quickTo(cur, "x", { duration: 0.28, ease: "power3.out" });
  const cy = gsap.quickTo(cur, "y", { duration: 0.28, ease: "power3.out" });
  addEventListener("pointermove", (e) => { cur.classList.add("on"); cx(e.clientX); cy(e.clientY); }, { passive: true });
  document.addEventListener("pointerover", (e) => cur.classList.toggle("big", !!e.target.closest("a, button, .card")));
  document.documentElement.addEventListener("pointerleave", () => cur.classList.remove("on"));
}
if (!coarse && !reduced) {
  $$(".magnetic").forEach((m) => {
    const x = gsap.quickTo(m, "x", { duration: 0.5, ease: "power3.out" });
    const y = gsap.quickTo(m, "y", { duration: 0.5, ease: "power3.out" });
    m.addEventListener("pointermove", (e) => { const r = m.getBoundingClientRect(); x((e.clientX - (r.left + r.width / 2)) * 0.22); y((e.clientY - (r.top + r.height / 2)) * 0.32); });
    m.addEventListener("pointerleave", () => { x(0); y(0); });
  });
}
$$(".copy").forEach((b) => b.addEventListener("click", async () => {
  const txt = $("#" + b.dataset.copy).textContent;
  try { await navigator.clipboard.writeText(txt); b.textContent = "Copied"; } catch { b.textContent = "Select and copy"; }
  setTimeout(() => (b.textContent = "Copy"), 1600);
}));

// links to the demo all come from one place
$$('a[href^="https://vertixes-global-demo"]').forEach((a) => (a.href = DEMO_URL));

addEventListener("load", () => ScrollTrigger.refresh());
