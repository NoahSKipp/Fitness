#!/usr/bin/env node
/**
 * Downloads the RepDB free-tier exercise illustrations into public/exercise-art at build time.
 *
 * The images are NOT committed to this repository: the RepDB free licence allows in-app use but not
 * republishing the dataset, and this repository is public. They are fetched from RepDB's own
 * repository at a pinned commit and bundled into the built app only.
 *
 * Only the flat 512px stills are used. premium-samples/ (evaluation-only) is never copied.
 * Licence: https://github.com/RepDB/exercise-dataset/blob/main/LICENSE-DATA.md
 */
import { spawnSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const map = JSON.parse(await readFile(join(root, "src/lib/exercise-art-map.json"), "utf8"));
const outDir = join(root, "public/exercise-art");
const marker = join(outDir, ".pin");
const ids = Object.keys(map.frames);

if (existsSync(marker) && (await readFile(marker, "utf8")).trim() === map.pin) {
  console.log(`[exercise-art] up to date (${map.pin.slice(0, 8)})`);
  process.exit(0);
}

async function download(url, file) {
  let lastErr;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(url, { redirect: "follow" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await writeFile(file, Buffer.from(await res.arrayBuffer()));
      return;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, attempt * 2000));
    }
  }
  throw lastErr;
}

const tmp = await mkdtemp(join(tmpdir(), "repdb-"));
try {
  const tgz = join(tmp, "repdb.tar.gz");
  await download(`https://codeload.github.com/RepDB/exercise-dataset/tar.gz/${map.pin}`, tgz);
  const extract = spawnSync("tar", ["-xzf", tgz, "-C", tmp, "--exclude=*/premium-samples"], { stdio: "inherit" });
  if (extract.status !== 0) throw new Error("tar extraction failed");
  const top = (await readdir(tmp)).find((n) => n.startsWith("exercise-dataset-"));
  if (!top) throw new Error("unexpected archive layout");
  const src = join(tmp, top);

  await rm(outDir, { recursive: true, force: true });
  let copied = 0;
  for (const id of ids) {
    const names = map.frames[id] === 1 ? ["main"] : ["start", "peak"];
    await mkdir(join(outDir, id), { recursive: true });
    for (const n of names) {
      await copyFile(join(src, "images/flat", `${id}-${n}.webp`), join(outDir, id, `${n}.webp`));
      copied++;
    }
  }
  await copyFile(join(src, "LICENSE-DATA.md"), join(outDir, "LICENSE-DATA.md"));
  await writeFile(
    join(outDir, "ATTRIBUTION.md"),
    "Exercise illustrations: Exercise data by RepDB (https://repdb.co), free-tier licence in LICENSE-DATA.md.\n"
  );
  await writeFile(marker, map.pin + "\n");
  console.log(`[exercise-art] fetched ${copied} images for ${ids.length} exercises`);
} catch (err) {
  console.warn(`[exercise-art] WARNING: could not fetch exercise art (${err.message}). The build continues; exercises fall back to the muscle map.`);
  if (process.env.ANVIL_REQUIRE_EXERCISE_ART === "1") process.exit(1);
} finally {
  await rm(tmp, { recursive: true, force: true });
}
