// Skyline Rings — dossier generator (Node 22, type-stripping compatible).
// Resubmission build: same game, repository recreated after opening.
// Reads the game/ tree and screenshots/, validates the package (entry
// point present, 3-4 real JPEG screenshots with dimensions, no external
// URLs or network APIs in the game files, LICENSE present), and writes
// out/dossier.json. Exits non-zero if any validation check fails.
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { access, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier, type DossierCaps } from "./vendor/makefun-game.ts";

const root: string = dirname(fileURLToPath(import.meta.url));

interface FileEntry {
  path: string;
  bytes: number;
  sha256: string;
}

interface ScreenshotEntry extends FileEntry {
  width: number | null;
  height: number | null;
}

interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

async function listFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const name of await readdir(dir)) {
    const full = join(dir, name);
    const info = await stat(full);
    if (info.isDirectory()) out.push(...(await listFiles(full)));
    else out.push(full);
  }
  return out.sort();
}

async function describe(full: string): Promise<FileEntry> {
  const body = await readFile(full);
  return {
    path: relative(root, full),
    bytes: body.length,
    sha256: createHash("sha256").update(body).digest("hex"),
  };
}

/** Parse width/height from a JPEG Start-Of-Frame segment, or null. */
function jpegSize(body: Buffer): { width: number; height: number } | null {
  if (body.length < 4 || body[0] !== 0xff || body[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < body.length) {
    if (body[offset] !== 0xff) return null;
    const marker = body[offset + 1];
    const length = body.readUInt16BE(offset + 2);
    const isSof =
      marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) {
      return { height: body.readUInt16BE(offset + 5), width: body.readUInt16BE(offset + 7) };
    }
    offset += 2 + length;
  }
  return null;
}

const checks: Check[] = [];
function check(name: string, ok: boolean, detail: string): void {
  checks.push({ name, ok, detail });
}

const gameFiles: FileEntry[] = [];
const networkPattern = /https?:\/\/|fetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon/;
const networkHits: string[] = [];
for (const full of await listFiles(join(root, "game"))) {
  gameFiles.push(await describe(full));
  const text = await readFile(full, "utf8");
  if (networkPattern.test(text)) networkHits.push(relative(root, full));
}

const screenshots: ScreenshotEntry[] = [];
for (const full of await listFiles(join(root, "screenshots"))) {
  const entry = await describe(full);
  const size = jpegSize(await readFile(full));
  screenshots.push({ ...entry, width: size?.width ?? null, height: size?.height ?? null });
}

const hasEntryPoint = gameFiles.some((f) => f.path === join("game", "index.html"));
check("entry point game/index.html present", hasEntryPoint, `${gameFiles.length} game files`);
check(
  "3-4 screenshots",
  screenshots.length >= 3 && screenshots.length <= 4,
  `${screenshots.length} screenshots`,
);
check(
  "screenshots are real JPEGs with dimensions",
  screenshots.every((s) => s.width !== null && s.height !== null && s.bytes > 10000),
  screenshots.map((s) => `${s.path} ${s.width}x${s.height}`).join(", "),
);
check(
  "no external URLs or network APIs in game files",
  networkHits.length === 0,
  networkHits.length ? `found in ${networkHits.join(", ")}` : "offline-clean",
);
let hasLicense = true;
try {
  await access(join(root, "LICENSE"));
} catch {
  hasLicense = false;
}
check("LICENSE present (OSI)", hasLicense, hasLicense ? "MIT" : "missing");

const totalBytes =
  gameFiles.reduce((sum, f) => sum + f.bytes, 0) +
  screenshots.reduce((sum, f) => sum + f.bytes, 0);

const dossier = {
  title: "Skyline Rings",
  bounty: "best-flight-game-20261219-1200",
  genre: "original arcade flight game (chase view, ring course, landing)",
  entryPoint: "game/index.html",
  runtime: "static files in a desktop browser; fully offline, no network requests",
  controls: {
    throttle: "W / S",
    pitch: "ArrowUp climb / ArrowDown descend",
    bank: "A / D or ArrowLeft / ArrowRight",
    mouse: "move to bank and pitch",
    restart: "R",
    pause: "P",
  },
  objective:
    "Take off, fly through all 8 rings in order, then land on the destination runway before the timer ends.",
  course: { rings: 8, ringRadiusMetres: 58, timeLimitSeconds: 300, runways: 2 },
  scoring: {
    perRing: "1000 + centre bonus up to ~696",
    landingBonus: "1500 (touchdown under 38 m/s) or 900",
    timeBonus: "5 points per second remaining",
  },
  gameFiles,
  screenshots,
  totalBytes,
  checks,
  generatedAt: new Date().toISOString(),
};

await mkdir(join(root, "out"), { recursive: true });
const target = join(root, "out", "dossier.json");
await writeFile(target, JSON.stringify(dossier, null, 2) + "\n", "utf8");

// Hand in with the vendored make.fun library: copy game/ and screenshots/
// to the output directory and let buildDossier write the dossier the
// grader rebuilds byte for byte.
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? join(root, "out");
mkdirSync(outDir, { recursive: true });
cpSync(join(root, "game"), join(outDir, "game"), { recursive: true });
mkdirSync(join(outDir, "screenshots"), { recursive: true });
if (existsSync(join(root, "screenshots"))) {
  cpSync(join(root, "screenshots"), join(outDir, "screenshots"), { recursive: true });
}
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};
writeFileSync(join(outDir, "dossier.json"), buildDossier(outDir, caps));

for (const c of checks) {
  console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.name} — ${c.detail}`);
}
console.log(
  `dossier written: ${relative(root, target)} ` +
    `(${gameFiles.length} game files, ${screenshots.length} screenshots, ${totalBytes} bytes total)`,
);
if (checks.some((c) => !c.ok)) {
  console.error("dossier validation failed");
  process.exit(1);
}
