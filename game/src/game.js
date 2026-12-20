"use strict";
/* Skyline Rings — an original, fully offline arcade flight game.
   Chase view over a procedural valley: take off, thread 8 rings, land.
   No network, no assets: everything is drawn on one canvas. */

const canvas = document.getElementById("view");
const ctx = canvas.getContext("2d");
const overlay = document.getElementById("overlay");
const endOverlay = document.getElementById("endOverlay");
const toast = document.getElementById("toast");

let W = 1280, H = 800;
function resize() {
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = W; canvas.height = H;
}
window.addEventListener("resize", resize);
resize();

/* ---------------- world layout ---------------- */
// Heading 0 = north (+z), east = +x, altitude = +y. Units are metres.
const START_RUNWAY = { x: 0, z0: -500, z1: 900, half: 26 };
const END_RUNWAY = { x: 0, z0: 9300, z1: 10700, half: 26 };
const RINGS = [
  { x: 0,    y: 150, z: 1900, r: 58 },
  { x: 420,  y: 210, z: 3000, r: 58 },
  { x: 820,  y: 270, z: 4100, r: 58 },
  { x: 620,  y: 330, z: 5200, r: 58 },
  { x: 120,  y: 300, z: 6200, r: 58 },
  { x: -380, y: 250, z: 7100, r: 58 },
  { x: -420, y: 190, z: 8000, r: 58 },
  { x: -60,  y: 140, z: 8750, r: 58 },
];
// Course polyline used to carve a flyable valley through the hills.
const COURSE = [
  { x: 0, z: -500 }, { x: 0, z: 900 },
  ...RINGS.map((r) => ({ x: r.x, z: r.z })),
  { x: 0, z: 9300 }, { x: 0, z: 10700 },
];
for (let i = 0; i < RINGS.length; i++) {
  const a = COURSE[i + 1], b = COURSE[i + 3] || COURSE[i + 2];
  const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 1;
  RINGS[i].nx = dx / len; RINGS[i].nz = dz / len; // ring plane normal
}
const TIME_LIMIT = 300;

function distToCourse(x, z) {
  let best = 1e9;
  for (let i = 0; i < COURSE.length - 1; i++) {
    const a = COURSE[i], b = COURSE[i + 1];
    const abx = b.x - a.x, abz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / (abx * abx + abz * abz)));
    const d = Math.hypot(x - (a.x + abx * t), z - (a.z + abz * t));
    if (d < best) best = d;
  }
  return best;
}

const heightCache = new Map();
function terrainHeight(x, z) {
  const key = Math.round(x / 60) + ":" + Math.round(z / 60);
  const hit = heightCache.get(key);
  if (hit !== undefined) return hit;
  let h = 70
    + 52 * Math.sin(x / 720) * Math.cos(z / 940)
    + 34 * Math.sin((x + z) / 460)
    + 22 * Math.cos((x - z * 0.6) / 310);
  const side = Math.max(0, Math.abs(x - 150) - 1950) / 1050;
  h += side * side * 210;                       // mountain walls east & west
  const far = Math.max(0, Math.abs(z - 5200) - 7100) / 1150;
  h += far * far * 170;
  const d = distToCourse(x, z);
  const flat = Math.max(0, Math.min(1, (d - 260) / 900)); // 0 in the valley
  h = 16 + (h - 16) * (flat * flat * (3 - 2 * flat));
  if (h < 6) h = 6;
  heightCache.set(key, h);
  return h;
}
function onRunway(x, z, rw) {
  return Math.abs(x - rw.x) <= rw.half && z >= rw.z0 && z <= rw.z1;
}
function groundHeight(x, z) {
  if (onRunway(x, z, START_RUNWAY) || onRunway(x, z, END_RUNWAY)) return 16;
  return terrainHeight(x, z);
}

/* ---------------- game state ---------------- */
const S = {};
function reset(mode) {
  S.mode = mode;                    // title | flying | paused | won | lost
  S.x = 0; S.y = 18; S.z = -320;
  S.heading = 0; S.pitch = 0; S.roll = 0;
  S.speed = 0; S.throttle = 0; S.vy = 0;
  S.onGround = true; S.airborneOnce = false;
  S.ring = 0; S.score = 0; S.ringScore = 0;
  S.timeLeft = TIME_LIMIT; S.elapsed = 0;
  S.message = ""; S.endReason = ""; S.landingBonus = 0;
  S.propAngle = 0; S.shake = 0;
}
reset("title");

const keys = new Set();
let mouse = { x: 0.5, y: 0.5, active: false, stamp: 0 };
window.addEventListener("keydown", (e) => {
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(e.key)) e.preventDefault();
  keys.add(e.key.toLowerCase());
  if (e.key === "Enter" && S.mode === "title") startFlight();
  if ((e.key.toLowerCase() === "r") && S.mode !== "title") startFlight();
  if (e.key.toLowerCase() === "p" || e.key === "Escape") togglePause();
});
window.addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener("mousemove", (e) => {
  mouse.x = e.clientX / Math.max(1, W);
  mouse.y = e.clientY / Math.max(1, H);
  mouse.active = true; mouse.stamp = performance.now();
});
document.getElementById("startBtn").addEventListener("click", startFlight);
document.getElementById("againBtn").addEventListener("click", startFlight);

function startFlight() {
  reset("flying");
  overlay.classList.add("hidden");
  endOverlay.classList.add("hidden");
  showToast("Throttle up with W — rotate at 30 m/s");
}
function togglePause() {
  if (S.mode === "flying") { S.mode = "paused"; showToast("Paused — P to resume"); }
  else if (S.mode === "paused") { S.mode = "flying"; hideToast(); }
}
let toastTimer = 0;
function showToast(text) {
  toast.textContent = text;
  toast.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 3200);
}
function hideToast() { toast.classList.add("hidden"); }

function endFlight(won, reason) {
  S.mode = won ? "won" : "lost";
  S.endReason = reason;
  if (won) S.score += S.landingBonus + Math.round(S.timeLeft) * 5;
  document.getElementById("endEyebrow").textContent = won ? "FLIGHT COMPLETE" : "FLIGHT OVER";
  document.getElementById("endTitle").textContent = won ? "You landed it!" : "Down in the valley";
  document.getElementById("endText").textContent = reason;
  document.getElementById("scoreGrid").innerHTML =
    `<div><b>${S.score}</b><span>Score</span></div>` +
    `<div><b>${S.ring}/8</b><span>Rings</span></div>` +
    `<div><b>${formatTime(S.elapsed)}</b><span>Flight time</span></div>` +
    `<div><b>${won ? S.landingBonus : 0}</b><span>Landing bonus</span></div>`;
  endOverlay.classList.remove("hidden");
}
function formatTime(sec) {
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return m + ":" + String(s).padStart(2, "0");
}

/* ---------------- simulation ---------------- */
function update(dt) {
  S.propAngle += dt * (6 + S.throttle * 55);
  if (S.mode !== "flying") return;
  S.elapsed += dt;
  S.timeLeft -= dt;
  if (S.timeLeft <= 0) { endFlight(false, "The clock ran out over the valley. The rings will still be there tomorrow — fly again."); return; }

  if (keys.has("w")) S.throttle = Math.min(1, S.throttle + dt * 0.55);
  if (keys.has("s")) S.throttle = Math.max(0, S.throttle - dt * 0.55);

  const mouseFresh = mouse.active && performance.now() - mouse.stamp < 4000;
  let rollTarget = 0, pitchTarget = 0;
  if (keys.has("a") || keys.has("arrowleft")) rollTarget = -0.95;
  if (keys.has("d") || keys.has("arrowright")) rollTarget = 0.95;
  if (keys.has("arrowup")) pitchTarget = 0.42;
  if (keys.has("arrowdown")) pitchTarget = -0.38;
  if (mouseFresh && !keys.size) {
    rollTarget = Math.max(-1, Math.min(1, (mouse.x - 0.5) * 2.4)) * 0.95;
    pitchTarget = Math.max(-0.4, Math.min(0.45, (0.5 - mouse.y) * 1.1));
  }
  S.roll += (rollTarget - S.roll) * Math.min(1, dt * 3.2);

  if (S.onGround) {
    S.pitch += ((pitchTarget > 0 ? pitchTarget * 0.35 : 0) - S.pitch) * Math.min(1, dt * 3);
    const accel = S.throttle * 15 - S.speed * 0.055 - (S.throttle < 0.05 ? 2.2 : 0);
    S.speed = Math.max(0, S.speed + accel * dt);
    S.heading += S.roll * dt * Math.min(1, S.speed / 40) * 0.35; // gentle steering
    if (S.speed > 30 && pitchTarget > 0.1) {
      S.onGround = false; S.airborneOnce = true;
      S.pitch = 0.18;
      showToast(S.ring >= 8 ? "Airborne again — line up the far runway" : "Airborne! Chase the gold ring");
    }
  } else {
    const stall = S.speed < 27;
    const want = stall ? -0.28 : pitchTarget;
    S.pitch += (want - S.pitch) * Math.min(1, dt * 2.4);
    const turn = Math.tan(S.roll) * 9.81 / Math.max(28, S.speed);
    S.heading += Math.max(-0.85, Math.min(0.85, turn)) * dt;
    const target = 18 + S.throttle * 78;
    S.speed += ((target - S.speed) * 0.22 - Math.sin(S.pitch) * 17) * dt;
    S.speed = Math.max(12, Math.min(112, S.speed));
    if (stall && S.elapsed % 1 < dt) showToast("Stall warning — nose down, add throttle");
  }

  const prev = { x: S.x, y: S.y, z: S.z };
  const horiz = Math.cos(S.pitch) * S.speed;
  S.x += Math.sin(S.heading) * horiz * dt;
  S.z += Math.cos(S.heading) * horiz * dt;
  if (S.onGround) {
    S.y = groundHeight(S.x, S.z) + 2;
    S.vy = 0;
    if (!onRunway(S.x, S.z, START_RUNWAY) && !onRunway(S.x, S.z, END_RUNWAY) && S.speed > 24) {
      endFlight(false, "You ran off the runway into rough ground and bent the gear. Stay on the strip until rotation speed.");
      return;
    }
    if (S.airborneOnce && S.ring >= 8 && onRunway(S.x, S.z, END_RUNWAY) && S.speed < 4) {
      endFlight(true, "All 8 rings threaded and a clean stop on the destination runway. Textbook dawn patrol.");
      return;
    }
  } else {
    S.vy = Math.sin(S.pitch) * S.speed - (S.speed < 27 ? 9 : 0);
    S.y += S.vy * dt;
    if (S.y > 950) { S.y = 950; S.pitch = Math.min(S.pitch, 0); }
    checkRing(prev);
    const ground = groundHeight(S.x, S.z);
    if (S.y <= ground + 2) {
      S.y = ground + 2;
      const onEnd = onRunway(S.x, S.z, END_RUNWAY);
      const onStart = onRunway(S.x, S.z, START_RUNWAY);
      const aligned = Math.abs(Math.sin(S.heading)) < 0.35;
      const gentle = S.vy > -7 && Math.abs(S.roll) < 0.35;
      if ((onEnd || onStart) && aligned && gentle && S.speed < 58) {
        S.onGround = true; S.pitch = 0; S.roll = 0;
        if (onEnd && S.ring >= 8) {
          S.landingBonus = S.speed < 38 ? 1500 : 900;
          showToast("Touchdown! Roll to a stop");
        } else if (onEnd) {
          showToast(`Down safely — but ${8 - S.ring} ring(s) still missing. Take off again!`);
        } else {
          showToast("Back on the home strip. Throttle up and go again.");
        }
      } else {
        S.shake = 14;
        endFlight(false, onEnd || onStart
          ? "That arrival was too fast, steep or sideways for the gear. Aim for under 45 m/s, wings level, sink gentle."
          : "You met the valley floor the hard way. Keep altitude over the hills and land only on a runway.");
        return;
      }
    }
  }
  if (Math.abs(S.x) > 5200 || S.z < -2200 || S.z > 13200) {
    showToast("You are leaving the valley — turn back toward the rings");
  }
}

function checkRing(prev) {
  if (S.ring >= RINGS.length) return;
  const ring = RINGS[S.ring];
  const dPrev = (prev.x - ring.x) * ring.nx + (prev.z - ring.z) * ring.nz;
  const dNow = (S.x - ring.x) * ring.nx + (S.z - ring.z) * ring.nz;
  if (dPrev < 0 && dNow >= 0) {
    const t = dPrev / (dPrev - dNow);
    const cx = prev.x + (S.x - prev.x) * t;
    const cy = prev.y + (S.y - prev.y) * t;
    const cz = prev.z + (S.z - prev.z) * t;
    const off = Math.hypot(cx - ring.x, cy - ring.y, cz - ring.z);
    if (off <= ring.r) {
      const bonus = Math.round(1000 + Math.max(0, ring.r - off) * 12);
      S.ring += 1; S.ringScore += bonus; S.score += bonus;
      showToast(S.ring >= 8
        ? `Final ring! +${bonus} — now land on the far runway`
        : `Ring ${S.ring}/8  +${bonus}`);
    } else if (off <= ring.r * 2.1) {
      showToast("So close — you clipped past the ring. Circle back!");
    }
  }
}

/* ---------------- rendering ---------------- */
function camera() {
  const back = 20, up = 7.5;
  return {
    x: S.x - Math.sin(S.heading) * back,
    y: S.y + up,
    z: S.z - Math.cos(S.heading) * back,
    heading: S.heading,
    pitch: S.pitch * 0.55,
    roll: S.roll * 0.55,
  };
}
let cam = camera();
function project(x, y, z) {
  const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
  const sh = Math.sin(cam.heading), ch = Math.cos(cam.heading);
  const fwd = dx * sh + dz * ch;
  const right = dx * ch - dz * sh;
  if (fwd < 4) return null;
  const focal = H * 0.92;
  let sx = (right / fwd) * focal;
  let sy = -((dy - fwd * Math.tan(cam.pitch)) / fwd) * focal;
  const cr = Math.cos(cam.roll), sr = Math.sin(cam.roll);
  const rx = sx * cr - sy * sr, ry = sx * sr + sy * cr;
  return { x: W / 2 + rx, y: H * 0.46 + ry, fwd, scale: focal / fwd };
}
function poly(points, fill) {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}
function mix(a, b, t) {
  return [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t));
}
function rgb(c, alpha) {
  return alpha === undefined
    ? `rgb(${c[0]},${c[1]},${c[2]})`
    : `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;
}

function drawSky() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, "#2b6cb8");
  g.addColorStop(0.42, "#7db9e8");
  g.addColorStop(0.58, "#f6cf8f");
  g.addColorStop(0.66, "#f2a56b");
  g.addColorStop(1, "#7a5a44");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const horizonY = H * 0.46 + Math.tan(cam.pitch) * H * 0.92;
  const ground = ctx.createLinearGradient(0, horizonY, 0, H);
  ground.addColorStop(0, "#7fae62");
  ground.addColorStop(0.35, "#5d9a52");
  ground.addColorStop(1, "#3f7a3c");
  ctx.fillStyle = ground;
  ctx.fillRect(0, Math.max(0, horizonY), W, H);
  // Low dawn sun ahead-right, fixed in world space.
  const sun = project(cam.x + 2600, cam.y + 620, cam.z + 5200);
  if (sun) {
    const r = Math.max(30, H * 0.075);
    const glow = ctx.createRadialGradient(sun.x, sun.y, 0, sun.x, sun.y, r * 4.2);
    glow.addColorStop(0, "rgba(255,244,196,0.95)");
    glow.addColorStop(0.25, "rgba(255,205,110,0.55)");
    glow.addColorStop(1, "rgba(255,180,90,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(sun.x - r * 4.2, sun.y - r * 4.2, r * 8.4, r * 8.4);
    ctx.beginPath(); ctx.arc(sun.x, sun.y, r, 0, Math.PI * 2);
    ctx.fillStyle = "#fff3c4"; ctx.fill();
  }
  drawClouds();
}
function hash2(a, b) {
  let n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return n - Math.floor(n);
}
function drawClouds() {
  ctx.fillStyle = "rgba(255,255,255,0.82)";
  const step = 1500;
  const gx = Math.floor(cam.x / step), gz = Math.floor(cam.z / step);
  for (let i = -3; i <= 3; i++) for (let j = -1; j <= 5; j++) {
    const cx = (gx + i) * step + hash2(gx + i, gz + j) * 800;
    const cz = (gz + j) * step + hash2(gz + j, gx + i) * 800;
    const cy = 620 + hash2(i + gx, j + gz) * 220;
    const p = project(cx, cy, cz);
    if (!p || p.fwd > 9000) continue;
    const w = 340 * p.scale, h = 46 * p.scale;
    if (w < 6) continue;
    for (const [ox, oy, s] of [[0, 0, 1], [-0.45, 0.18, 0.7], [0.45, 0.15, 0.75], [0.1, -0.3, 0.62]]) {
      ctx.beginPath();
      ctx.ellipse(p.x + ox * w, p.y + oy * h, w * 0.5 * s, h * s, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function terrainColor(h, checker, dist) {
  let c;
  if (h < 24) c = [104, 168, 92];
  else if (h < 90) c = [82, 150, 84];
  else if (h < 190) c = [70, 128, 78];
  else if (h < 320) c = [110, 118, 92];
  else if (h < 540) c = [138, 128, 118];
  else c = [224, 232, 240];
  if (checker) c = c.map((v) => Math.round(v * 0.92));
  const fog = Math.min(0.86, Math.max(0, (dist - 650) / 3600));
  return rgb(mix(c, [168, 198, 226], fog));
}
function drawTerrain() {
  const step = 130, radius = 3900;
  const x0 = Math.floor((cam.x - radius) / step) * step;
  const z0 = Math.floor((cam.z - 500) / step) * step;
  const cells = [];
  for (let x = x0; x < cam.x + radius; x += step) {
    for (let z = z0; z < cam.z + radius + 900; z += step) {
      const cx = x + step / 2, cz = z + step / 2;
      const d = Math.hypot(cx - cam.x, cz - cam.z);
      if (d > radius + 700) continue;
      cells.push({ x, z, d });
    }
  }
  cells.sort((a, b) => b.d - a.d);
  for (const cell of cells) {
    const { x, z } = cell;
    const pts = [
      project(x, terrainHeight(x, z), z),
      project(x + step, terrainHeight(x + step, z), z),
      project(x + step, terrainHeight(x + step, z + step), z + step),
      project(x, terrainHeight(x, z + step), z + step),
    ];
    if (pts.some((p) => !p)) continue;
    if (pts.every((p) => p.x < -80 || p.x > W + 80 || p.y < -80 || p.y > H + 80)) continue;
    const h = terrainHeight(x + step / 2, z + step / 2);
    const checker = ((x / step + z / step) & 1) === 0;
    poly(pts, terrainColor(h, checker, cell.d));
  }
  drawRiver();
  drawTrees();
}
function drawRiver() {
  // A bright river ribbon winding down the west side of the valley.
  ctx.lineCap = "round";
  for (let z = Math.floor((cam.z - 400) / 200) * 200; z < cam.z + 4600; z += 200) {
    const x1 = -1250 + Math.sin(z / 1500) * 320;
    const x2 = -1250 + Math.sin((z + 200) / 1500) * 320;
    const h1 = terrainHeight(x1, z), h2 = terrainHeight(x2, z + 200);
    if (h1 > 130 || h2 > 130) continue;
    const a = project(x1, Math.min(h1 + 2, 58), z);
    const b = project(x2, Math.min(h2 + 2, 58), z + 200);
    if (!a || !b) continue;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
    ctx.strokeStyle = "rgba(64,156,214,0.85)";
    ctx.lineWidth = Math.min(30, Math.max(1, 80 * a.scale));
    ctx.stroke();
  }
}
function drawTrees() {
  const step = 190;
  const gx = Math.floor(cam.x / step), gz = Math.floor(cam.z / step);
  const items = [];
  for (let i = -9; i <= 9; i++) for (let j = -2; j <= 11; j++) {
    const cx = (gx + i) * step + hash2(gx + i, gz + j) * 120;
    const cz = (gz + j) * step + hash2(gz + j, gx + i) * 120;
    if (distToCourse(cx, cz) < 150) continue;
    const d = Math.hypot(cx - cam.x, cz - cam.z);
    if (d > 2100 || d < 60) continue;
    items.push({ cx, cz, d, s: 0.8 + hash2(i, j) * 0.7 });
  }
  items.sort((a, b) => b.d - a.d);
  for (const t of items) {
    const base = terrainHeight(t.cx, t.cz);
    const p = project(t.cx, base, t.cz);
    if (!p) continue;
    const h = 26 * t.s * p.scale, w = 13 * t.s * p.scale;
    if (h < 2) continue;
    ctx.fillStyle = "#5b4128";
    ctx.fillRect(p.x - w * 0.08, p.y - h * 0.25, w * 0.16, h * 0.25);
    ctx.fillStyle = "#245c33";
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - h); ctx.lineTo(p.x - w / 2, p.y - h * 0.18);
    ctx.lineTo(p.x + w / 2, p.y - h * 0.18); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#2f7340";
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - h * 0.82); ctx.lineTo(p.x - w * 0.36, p.y - h * 0.3);
    ctx.lineTo(p.x + w * 0.36, p.y - h * 0.3); ctx.closePath(); ctx.fill();
  }
}

function drawRunway(rw, label) {
  const seg = 100;
  for (let z = rw.z1; z > rw.z0; z -= seg) {
    const pts = [
      project(rw.x - rw.half, 16.4, z - seg), project(rw.x + rw.half, 16.4, z - seg),
      project(rw.x + rw.half, 16.4, z), project(rw.x - rw.half, 16.4, z),
    ];
    if (pts.some((p) => !p)) continue;
    poly(pts, ((z / seg) & 1) ? "#3c4652" : "#434e5a");
  }
  // Centreline dashes, threshold bars and glowing edge lights.
  for (const side of [-1, 1]) {
    const ex = rw.x + side * (rw.half - 2.2);
    for (let z = rw.z1; z > rw.z0; z -= seg) {
      const pts = [
        project(ex - 0.9, 16.7, z - seg), project(ex + 0.9, 16.7, z - seg),
        project(ex + 0.9, 16.7, z), project(ex - 0.9, 16.7, z),
      ];
      if (pts.every((p) => p)) poly(pts, "rgba(245,247,250,0.85)");
    }
  }
  for (let z = rw.z0 + 40; z < rw.z1 - 40; z += 90) {
    const a = project(rw.x - 2.4, 16.8, z), b = project(rw.x + 2.4, 16.8, z);
    const c = project(rw.x + 2.4, 16.8, z + 42), d = project(rw.x - 2.4, 16.8, z + 42);
    if (a && b && c && d) poly([a, b, c, d], "#f5f7fa");
  }
  for (const zEdge of [rw.z0 + 26, rw.z1 - 26]) {
    for (let i = -3; i <= 3; i++) {
      if (i === 0) continue;
      const x = rw.x + i * 6.4;
      const a = project(x - 1.7, 16.8, zEdge - 20), b = project(x + 1.7, 16.8, zEdge - 20);
      const c = project(x + 1.7, 16.8, zEdge + 20), d = project(x - 1.7, 16.8, zEdge + 20);
      if (a && b && c && d) poly([a, b, c, d], "#ffffff");
    }
  }
  for (let z = rw.z0; z <= rw.z1; z += 110) {
    for (const side of [-1, 1]) {
      const p = project(rw.x + side * (rw.half + 3), 18.5, z);
      if (!p || p.fwd > 4200) continue;
      const r = Math.min(6.5, Math.max(1.4, 2.4 * p.scale));
      ctx.beginPath(); ctx.arc(p.x, p.y, r * 2.1, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255,214,110,0.28)"; ctx.fill();
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = "#ffe28a"; ctx.fill();
    }
  }
  const tag = project(rw.x + 110, 34, rw.z0 + 160);
  if (tag && tag.fwd < 2600) {
    ctx.font = `800 ${Math.max(12, 15 * tag.scale)}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.fillText(label, tag.x, tag.y);
  }
}
function drawAirport() {
  // Hangars and a tower beside the home strip.
  const boxes = [
    { x: -150, z: 60, w: 90, d: 60, h: 26, c: "#8a5a44" },
    { x: -160, z: 230, w: 80, d: 55, h: 22, c: "#6d7f92" },
    { x: 140, z: 150, w: 70, d: 50, h: 20, c: "#97755a" },
    { x: 120, z: -80, w: 22, d: 22, h: 64, c: "#cfd8e2" },
  ];
  for (const b of boxes) {
    const base = 16;
    const corners = [
      [b.x - b.w / 2, b.z - b.d / 2], [b.x + b.w / 2, b.z - b.d / 2],
      [b.x + b.w / 2, b.z + b.d / 2], [b.x - b.w / 2, b.z + b.d / 2],
    ];
    const top = corners.map(([x, z]) => project(x, base + b.h, z));
    const bot = corners.map(([x, z]) => project(x, base, z));
    if (top.some((p) => !p) || bot.some((p) => !p)) continue;
    poly([bot[3], bot[2], top[2], top[3]], b.c);
    poly([bot[1], bot[2], top[2], top[1]], shade(b.c, 0.78));
    poly(top, shade(b.c, 1.22));
    // Lit windows.
    const win = project(b.x, base + b.h * 0.62, b.z + b.d / 2 + 0.5);
    if (win && win.fwd < 1800) {
      ctx.fillStyle = "#ffd977";
      const s = Math.max(2, 5 * win.scale);
      for (let i = -2; i <= 2; i++) ctx.fillRect(win.x + i * s * 2.2 - s / 2, win.y - s / 2, s, s);
    }
  }
}
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) =>
    Math.max(0, Math.min(255, Math.round(v * f))));
  return rgb(c);
}

function drawRings(now) {
  const order = RINGS.map((r, i) => ({ r, i, d: Math.hypot(r.x - cam.x, r.z - cam.z) }))
    .sort((a, b) => b.d - a.d);
  for (const { r, i } of order) {
    const isNext = i === S.ring;
    const done = i < S.ring;
    const pulse = isNext ? 1 + Math.sin(now / 260) * 0.035 : 1;
    // Ring lies in the plane perpendicular to the course direction.
    const rx = r.nz, rz = -r.nx; // horizontal ring axis
    const pts = [];
    for (let k = 0; k <= 44; k++) {
      const a = (k / 44) * Math.PI * 2;
      const px = r.x + Math.cos(a) * r.r * pulse * rx;
      const pz = r.z + Math.cos(a) * r.r * pulse * rz;
      const py = r.y + Math.sin(a) * r.r * pulse;
      pts.push(project(px, py, pz));
    }
    if (pts.some((p) => !p)) continue;
    const centre = project(r.x, r.y, r.z);
    if (!centre || centre.fwd < 80) continue;
    const width = Math.min(15, Math.max(2, 7 * centre.scale));
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (const p of pts) ctx.lineTo(p.x, p.y);
    ctx.closePath();
    ctx.strokeStyle = done ? "rgba(74,222,128,0.55)"
      : isNext ? "#ffd23e" : "rgba(94,209,255,0.75)";
    ctx.lineWidth = width;
    ctx.shadowColor = isNext ? "#ffb52e" : "rgba(94,209,255,0.8)";
    ctx.shadowBlur = isNext ? 26 : 10;
    ctx.stroke();
    ctx.shadowBlur = 0;
    // Beacon lights around the rim + number.
    for (let k = 0; k < 8; k++) {
      const p = pts[Math.floor(k * 44 / 8)];
      ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(1.6, width * 0.55), 0, Math.PI * 2);
      ctx.fillStyle = isNext ? "#fff3c4" : "#dff6ff"; ctx.fill();
    }
    if (centre && centre.fwd < 3400) {
      ctx.font = `900 ${Math.max(13, 30 * centre.scale)}px system-ui, sans-serif`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillStyle = isNext ? "#fff7d6" : "rgba(230,248,255,0.9)";
      ctx.fillText(String(i + 1), centre.x, centre.y - r.r * centre.scale - 16);
      ctx.textBaseline = "alphabetic";
    }
  }
}

/* The player's aircraft, drawn in chase view, banking with the roll. */
function drawPlane() {
  const cx = W / 2;
  const cy = H * 0.665 - S.pitch * H * 0.1;
  const s = Math.min(W, H) / 780;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-S.roll * 0.82);
  ctx.scale(s, s);
  // Soft shadow blob is skipped in chase view; wings first.
  const wing = (dir) => {
    ctx.beginPath();
    ctx.moveTo(dir * 26, 6);
    ctx.lineTo(dir * 252, 58);
    ctx.quadraticCurveTo(dir * 268, 66, dir * 258, 82);
    ctx.lineTo(dir * 40, 58);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, 0, dir * 260, 80);
    g.addColorStop(0, "#e8eef4"); g.addColorStop(1, "#9fb4c6");
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = "rgba(30,50,70,0.35)"; ctx.lineWidth = 2; ctx.stroke();
    // Red tip + lit navigation light.
    ctx.beginPath();
    ctx.moveTo(dir * 216, 49); ctx.lineTo(dir * 252, 58);
    ctx.quadraticCurveTo(dir * 268, 66, dir * 258, 82); ctx.lineTo(dir * 220, 74);
    ctx.closePath(); ctx.fillStyle = "#d93b3b"; ctx.fill();
    ctx.beginPath(); ctx.arc(dir * 256, 70, 7, 0, Math.PI * 2);
    ctx.fillStyle = dir < 0 ? "#ff4444" : "#39e07a";
    ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 18; ctx.fill(); ctx.shadowBlur = 0;
    // Aileron line.
    ctx.beginPath(); ctx.moveTo(dir * 120, 32); ctx.lineTo(dir * 228, 66);
    ctx.strokeStyle = "rgba(30,50,70,0.4)"; ctx.lineWidth = 2.5; ctx.stroke();
  };
  wing(-1); wing(1);
  // Tailplane + fin.
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(dir * 12, 118); ctx.lineTo(dir * 104, 142);
    ctx.lineTo(dir * 100, 158); ctx.lineTo(dir * 14, 142);
    ctx.closePath(); ctx.fillStyle = "#c7d4e0"; ctx.fill();
    ctx.strokeStyle = "rgba(30,50,70,0.35)"; ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(-7, 96); ctx.lineTo(0, 34); ctx.lineTo(9, 96); ctx.lineTo(6, 150); ctx.lineTo(-6, 150);
  ctx.closePath(); ctx.fillStyle = "#d93b3b"; ctx.fill();
  ctx.beginPath(); ctx.arc(0, 150, 5, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff"; ctx.shadowColor = "#fff"; ctx.shadowBlur = 14; ctx.fill(); ctx.shadowBlur = 0;
  // Fuselage.
  const body = ctx.createLinearGradient(-40, 0, 40, 0);
  body.addColorStop(0, "#aebfd0"); body.addColorStop(0.5, "#f4f8fb"); body.addColorStop(1, "#93a9bd");
  ctx.beginPath();
  ctx.moveTo(0, -118);
  ctx.quadraticCurveTo(38, -88, 40, -20);
  ctx.quadraticCurveTo(40, 66, 20, 132);
  ctx.quadraticCurveTo(8, 158, 0, 158);
  ctx.quadraticCurveTo(-8, 158, -20, 132);
  ctx.quadraticCurveTo(-40, 66, -40, -20);
  ctx.quadraticCurveTo(-38, -88, 0, -118);
  ctx.fillStyle = body; ctx.fill();
  ctx.strokeStyle = "rgba(30,50,70,0.4)"; ctx.lineWidth = 2; ctx.stroke();
  // Racing stripe.
  ctx.beginPath(); ctx.moveTo(-39, 26); ctx.quadraticCurveTo(0, 44, 39, 26);
  ctx.lineTo(38, 48); ctx.quadraticCurveTo(0, 66, -38, 48); ctx.closePath();
  ctx.fillStyle = "#1f6fb4"; ctx.fill();
  // Canopy with a lit instrument glow inside.
  const canopy = ctx.createLinearGradient(0, -96, 0, 6);
  canopy.addColorStop(0, "#bfe6ff"); canopy.addColorStop(0.55, "#2c6ea8"); canopy.addColorStop(1, "#173d5e");
  ctx.beginPath();
  ctx.moveTo(0, -98);
  ctx.quadraticCurveTo(27, -78, 27, -34);
  ctx.quadraticCurveTo(27, 4, 0, 12);
  ctx.quadraticCurveTo(-27, 4, -27, -34);
  ctx.quadraticCurveTo(-27, -78, 0, -98);
  ctx.fillStyle = canopy; ctx.fill();
  ctx.strokeStyle = "rgba(10,30,50,0.6)"; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.beginPath(); ctx.ellipse(-9, -62, 8, 26, 0.25, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255,255,255,0.55)"; ctx.fill();
  ctx.beginPath(); ctx.arc(0, -16, 9, 0, Math.PI * 2);
  ctx.fillStyle = "#ffd977"; ctx.shadowColor = "#ffb52e"; ctx.shadowBlur = 16; ctx.fill(); ctx.shadowBlur = 0;
  // Propeller blur disc at the nose.
  ctx.save();
  ctx.translate(0, -116);
  ctx.beginPath(); ctx.ellipse(0, 0, 74, 15, 0, 0, Math.PI * 2);
  ctx.fillStyle = `rgba(220,232,242,${0.10 + S.throttle * 0.16})`; ctx.fill();
  ctx.rotate(S.propAngle);
  for (const dir of [-1, 1]) {
    ctx.beginPath(); ctx.ellipse(dir * 36, 0, 34, 5.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(40,52,66,0.55)"; ctx.fill();
  }
  ctx.restore();
  ctx.beginPath(); ctx.arc(0, -116, 10, 0, Math.PI * 2);
  ctx.fillStyle = "#d93b3b"; ctx.fill();
  ctx.restore();
}

/* Lit instrument panel along the bottom edge. */
function gauge(cx, cy, r, label, value, min, max, unit, dangerFrom) {
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = "#0d1b2c"; ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = "#3d6a94"; ctx.stroke();
  const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
  for (let i = 0; i <= 10; i++) {
    const a = a0 + (a1 - a0) * i / 10;
    const inner = r * (i % 5 === 0 ? 0.72 : 0.82);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    ctx.lineTo(cx + Math.cos(a) * r * 0.92, cy + Math.sin(a) * r * 0.92);
    ctx.strokeStyle = "#bfe3ff"; ctx.lineWidth = i % 5 === 0 ? 3 : 1.6; ctx.stroke();
  }
  if (dangerFrom !== undefined) {
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.87, a0 + (a1 - a0) * (dangerFrom - min) / (max - min), a1);
    ctx.strokeStyle = "#ff5a4e"; ctx.lineWidth = 5; ctx.stroke();
  }
  const t = Math.max(0, Math.min(1, (value - min) / (max - min)));
  const a = a0 + (a1 - a0) * t;
  ctx.beginPath(); ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(a) * r * 0.8, cy + Math.sin(a) * r * 0.8);
  ctx.strokeStyle = "#ffd23e"; ctx.lineWidth = 4; ctx.lineCap = "round"; ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, 5, 0, Math.PI * 2); ctx.fillStyle = "#ffd23e"; ctx.fill();
  ctx.fillStyle = "#9fc6e8"; ctx.font = "700 10px system-ui, sans-serif"; ctx.textAlign = "center";
  ctx.fillText(label, cx, cy + r * 0.52);
  ctx.fillStyle = "#eaf6ff"; ctx.font = "800 13px system-ui, sans-serif";
  ctx.fillText(`${Math.round(value)}${unit}`, cx, cy + r * 0.78);
}
function drawPanel() {
  const ph = Math.max(104, H * 0.155);
  const y0 = H - ph;
  const g = ctx.createLinearGradient(0, y0, 0, H);
  g.addColorStop(0, "#16283e"); g.addColorStop(1, "#0a1626");
  ctx.fillStyle = g; ctx.fillRect(0, y0, W, ph);
  ctx.fillStyle = "#3d6a94"; ctx.fillRect(0, y0, W, 3);
  const cy = y0 + ph / 2, r = ph * 0.4;
  const headingDeg = ((S.heading * 180 / Math.PI) % 360 + 360) % 360;
  const alt = Math.max(0, S.y - 16);
  // Left cluster.
  gauge(W * 0.085, cy, r, "AIRSPEED", S.speed, 0, 120, " m/s", 100);
  gauge(W * 0.185, cy, r, "ALTITUDE", alt, 0, 600, " m");
  // Artificial horizon.
  const hx = W * 0.29, hr = r;
  ctx.save();
  ctx.beginPath(); ctx.arc(hx, cy, hr, 0, Math.PI * 2); ctx.clip();
  ctx.translate(hx, cy); ctx.rotate(-S.roll);
  const pitchPx = S.pitch * hr * 1.4;
  ctx.fillStyle = "#3f8fd2"; ctx.fillRect(-hr * 1.6, -hr * 1.6 + pitchPx, hr * 3.2, hr * 1.6);
  ctx.fillStyle = "#8a5a36"; ctx.fillRect(-hr * 1.6, pitchPx, hr * 3.2, hr * 1.6);
  ctx.fillStyle = "#ffffff"; ctx.fillRect(-hr * 1.6, pitchPx - 1.5, hr * 3.2, 3);
  ctx.restore();
  ctx.beginPath(); ctx.arc(hx, cy, hr, 0, Math.PI * 2);
  ctx.lineWidth = 3; ctx.strokeStyle = "#3d6a94"; ctx.stroke();
  ctx.strokeStyle = "#ffd23e"; ctx.lineWidth = 4; ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(hx - hr * 0.55, cy); ctx.lineTo(hx - hr * 0.18, cy); ctx.lineTo(hx, cy + 7);
  ctx.lineTo(hx + hr * 0.18, cy); ctx.lineTo(hx + hr * 0.55, cy); ctx.stroke();
  ctx.fillStyle = "#9fc6e8"; ctx.font = "700 10px system-ui, sans-serif"; ctx.textAlign = "center";
  ctx.fillText("ATTITUDE", hx, cy + hr * 0.72);
  // Right cluster.
  gauge(W * 0.715, cy, r, "HEADING", headingDeg, 0, 360, "°");
  gauge(W * 0.815, cy, r, "THROTTLE", S.throttle * 100, 0, 100, "%");
  gauge(W * 0.915, cy, r, "VERT SPEED", S.vy, -30, 30, " m/s");
  // Centre placard.
  ctx.fillStyle = "#0d1b2c";
  const pw = Math.min(300, W * 0.24), px = W / 2 - pw / 2;
  ctx.beginPath(); ctx.roundRect(px, y0 + 12, pw, ph - 24, 12); ctx.fill();
  ctx.strokeStyle = "#3d6a94"; ctx.lineWidth = 2; ctx.stroke();
  ctx.textAlign = "center";
  ctx.fillStyle = "#7dd3fc"; ctx.font = "800 11px system-ui, sans-serif";
  ctx.fillText("SKYLINE RINGS", W / 2, y0 + 34);
  ctx.fillStyle = S.onGround ? "#ffd977" : "#7bf0a4";
  ctx.font = "900 21px system-ui, sans-serif";
  ctx.fillText(S.onGround ? "ON GROUND" : "AIRBORNE", W / 2, y0 + 62);
  ctx.fillStyle = "#cfe9ff"; ctx.font = "700 13px system-ui, sans-serif";
  const target = S.ring < 8 ? `Next: ring ${S.ring + 1} of 8` : "Next: land on far runway";
  ctx.fillText(target, W / 2, y0 + 86);
}

function drawHUD() {
  const headingDeg = Math.round(((S.heading * 180 / Math.PI) % 360 + 360) % 360);
  const alt = Math.max(0, Math.round(S.y - 16));
  const items = [
    ["ALT", `${alt} m`], ["SPD", `${Math.round(S.speed)} m/s`],
    ["HDG", `${String(headingDeg).padStart(3, "0")}°`],
    ["RINGS", `${S.ring}/8`], ["SCORE", `${S.score}`],
    ["TIME", formatTime(Math.max(0, S.timeLeft))],
  ];
  const bw = 118, bh = 54, gap = 10;
  const total = items.length * bw + (items.length - 1) * gap;
  let x = W / 2 - total / 2;
  for (const [label, value] of items) {
    ctx.fillStyle = "rgba(8,22,42,0.72)";
    ctx.beginPath(); ctx.roundRect(x, 14, bw, bh, 12); ctx.fill();
    ctx.strokeStyle = "rgba(125,211,252,0.5)"; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.textAlign = "center";
    ctx.fillStyle = "#7dd3fc"; ctx.font = "800 11px system-ui, sans-serif";
    ctx.fillText(label, x + bw / 2, 34);
    ctx.fillStyle = label === "TIME" && S.timeLeft < 45 ? "#ff8a7a" : "#ffffff";
    ctx.font = "900 22px system-ui, sans-serif";
    ctx.fillText(value, x + bw / 2, 60);
    x += bw + gap;
  }
  // Guidance arrow toward the next ring (or the destination runway).
  const target = S.ring < 8 ? RINGS[S.ring] : { x: 0, y: 60, z: 9900 };
  const bearing = Math.atan2(target.x - S.x, target.z - S.z);
  let rel = bearing - S.heading;
  while (rel > Math.PI) rel -= Math.PI * 2;
  while (rel < -Math.PI) rel += Math.PI * 2;
  const dist = Math.round(Math.hypot(target.x - S.x, target.z - S.z));
  const ax = W / 2, ay = 104;
  ctx.save();
  ctx.translate(ax, ay); ctx.rotate(rel);
  ctx.beginPath();
  ctx.moveTo(0, -17); ctx.lineTo(11, 12); ctx.lineTo(0, 5); ctx.lineTo(-11, 12);
  ctx.closePath();
  ctx.fillStyle = "#ffd23e"; ctx.shadowColor = "#ffb52e"; ctx.shadowBlur = 12; ctx.fill();
  ctx.restore();
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(8,22,42,0.72)";
  ctx.beginPath(); ctx.roundRect(ax - 92, ay + 20, 184, 26, 13); ctx.fill();
  ctx.fillStyle = "#ffe9a8"; ctx.font = "800 14px system-ui, sans-serif";
  ctx.fillText(S.ring < 8 ? `Ring ${S.ring + 1} · ${dist} m` : `Runway · ${dist} m`, ax, ay + 38);
  if (S.mode === "paused") {
    ctx.fillStyle = "rgba(8,22,42,0.55)"; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#ffffff"; ctx.font = "900 44px system-ui, sans-serif";
    ctx.fillText("PAUSED", W / 2, H / 2);
  }
}

function render(now) {
  cam = camera();
  ctx.save();
  if (S.shake > 0) {
    ctx.translate((Math.random() - 0.5) * S.shake, (Math.random() - 0.5) * S.shake);
    S.shake *= 0.86;
    if (S.shake < 0.4) S.shake = 0;
  }
  drawSky();
  drawTerrain();
  drawRunway(START_RUNWAY, "HOME FIELD");
  drawRunway(END_RUNWAY, "DESTINATION");
  drawAirport();
  drawRings(now);
  ctx.restore();
  drawPlane();
  drawPanel();
  drawHUD();
}

/* ---------------- screenshot scenarios (real game states) ---------------- */
function applyShot(name) {
  overlay.classList.add("hidden");
  if (name === "takeoff") {
    reset("flying");
    S.z = 180; S.speed = 36; S.throttle = 0.92; S.pitch = 0.05;
    S.elapsed = 14; S.timeLeft = TIME_LIMIT - 14;
  } else if (name === "ring") {
    reset("flying");
    S.onGround = false; S.airborneOnce = true;
    S.x = 0; S.y = 150; S.z = 1900 - 430;
    S.speed = 62; S.throttle = 0.78; S.pitch = 0.02; S.roll = 0.12; S.vy = 1.2;
    S.elapsed = 48; S.timeLeft = TIME_LIMIT - 48;
  } else if (name === "landing") {
    reset("flying");
    S.onGround = false; S.airborneOnce = true;
    S.ring = 8; S.score = 9640; S.ringScore = 9640;
    S.x = 6; S.y = 84; S.z = 8920;
    S.speed = 44; S.throttle = 0.34; S.pitch = -0.055; S.roll = -0.05; S.vy = -2.4;
    S.elapsed = 196; S.timeLeft = TIME_LIMIT - 196;
  } else if (name === "finish") {
    reset("flying");
    S.ring = 8; S.score = 9640; S.ringScore = 9640; S.landingBonus = 1500;
    S.airborneOnce = true; S.onGround = true;
    S.x = 0; S.y = 18; S.z = 9860; S.speed = 9; S.throttle = 0.08;
    S.elapsed = 214; S.timeLeft = TIME_LIMIT - 214;
    endFlight(true, "All 8 rings threaded and a clean stop on the destination runway. Textbook dawn patrol.");
  }
  // Freeze the scenario for a clean capture; rendering stays live.
  S.frozen = true;
}
const shot = new URLSearchParams(location.search).get("shot");
if (shot) applyShot(shot);

/* ---------------- main loop ---------------- */
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!S.frozen) update(dt);
  else S.propAngle += dt * (6 + S.throttle * 55);
  render(now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

/* Small read-only hook for automated playtests. */
window.__flight = {
  state: () => ({
    mode: S.mode, x: S.x, y: S.y, z: S.z, speed: S.speed,
    throttle: S.throttle, heading: S.heading, pitch: S.pitch,
    onGround: S.onGround, ring: S.ring, score: S.score,
    timeLeft: S.timeLeft, elapsed: S.elapsed,
  }),
  start: startFlight,
};
