import fs from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import {
  GIF_HOST,
  GIF_PATH_PREFIX,
  getExerciseIndex,
  gifFileName,
  searchIndex,
} from "@/lib/fitnessprogramer";

export const dynamic = "force-dynamic";

const IMAGES_DIR = path.join(process.cwd(), "public", "images");
const PAGE_SIZE = 24;
const MAX_BYTES = 15 * 1024 * 1024;

async function existingFiles() {
  const entries = await fs.readdir(IMAGES_DIR);
  return new Set(entries.map((name) => name.toLowerCase()));
}

/** GET /api/gifs?q=bench+press&offset=0 */
export async function GET(request) {
  const params = request.nextUrl.searchParams;
  const query = (params.get("q") ?? "").trim();
  const offset = Math.max(0, Number(params.get("offset")) || 0);

  if (query.length < 2) {
    return NextResponse.json({ total: 0, results: [] });
  }

  let index;
  try {
    index = await getExerciseIndex();
  } catch (err) {
    return NextResponse.json(
      { error: `Could not load the exercise list: ${err.message}` },
      { status: 502 },
    );
  }

  const matches = searchIndex(index, query);
  const files = await existingFiles();

  const results = matches.slice(offset, offset + PAGE_SIZE).map((entry) => {
    const file = gifFileName(entry.gifUrl);
    return {
      ...entry,
      file,
      saved: file ? files.has(file.toLowerCase()) : false,
    };
  });

  return NextResponse.json({ total: matches.length, results });
}

/** POST /api/gifs  { gifUrl } -> saves the GIF into public/images */
export async function POST(request) {
  const { gifUrl } = await request.json().catch(() => ({}));

  let url;
  try {
    url = new URL(gifUrl);
  } catch {
    return NextResponse.json({ error: "gifUrl is required" }, { status: 400 });
  }

  const fileName = gifFileName(url.href);
  if (
    url.protocol !== "https:" ||
    url.hostname !== GIF_HOST ||
    !url.pathname.startsWith(GIF_PATH_PREFIX) ||
    !fileName
  ) {
    return NextResponse.json({ error: "Not a fitnessprogramer.com GIF" }, { status: 400 });
  }

  // Only GIFs that appear in the site's own exercise sitemap can be downloaded.
  const index = await getExerciseIndex().catch(() => null);
  if (!index?.some((entry) => entry.gifUrl === url.href)) {
    return NextResponse.json({ error: "GIF not found in the exercise list" }, { status: 400 });
  }

  const dest = path.join(IMAGES_DIR, fileName);
  const existing = await existingFiles();
  if (existing.has(fileName.toLowerCase())) {
    return NextResponse.json(
      { error: `${fileName} is already in public/images`, file: fileName },
      { status: 409 },
    );
  }

  const res = await fetch(url.href, {
    headers: { "User-Agent": "fit-circle personal app (exercise GIF lookup)" },
    redirect: "error",
  }).catch(() => null);

  if (!res?.ok) {
    return NextResponse.json({ error: "Download failed" }, { status: 502 });
  }

  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length > MAX_BYTES) {
    return NextResponse.json({ error: "File is too large" }, { status: 413 });
  }
  if (buffer.subarray(0, 4).toString("latin1") !== "GIF8") {
    return NextResponse.json({ error: "Downloaded file is not a GIF" }, { status: 502 });
  }

  // "wx" fails instead of overwriting if the file appeared in the meantime.
  try {
    await fs.writeFile(dest, buffer, { flag: "wx" });
  } catch (err) {
    if (err.code === "EEXIST") {
      return NextResponse.json({ error: `${fileName} already exists`, file: fileName }, { status: 409 });
    }
    throw err;
  }

  return NextResponse.json({ file: fileName, path: `/images/${fileName}`, bytes: buffer.length }, { status: 201 });
}
