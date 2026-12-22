"use client";

import { useEffect, useState } from "react";
import Image from "next/image";

export default function ImagePicker({ value, onChange }) {
  const [images, setImages] = useState([]);
  const [filter, setFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const isRemote = /^https?:\/\//i.test(value ?? "");
  const [url, setUrl] = useState(isRemote ? value : "");
  const [urlError, setUrlError] = useState(null);

  useEffect(() => {
    fetch("/api/images")
      .then((r) => r.json())
      .then((imgs) => {
        setImages(imgs);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  const filtered = images.filter((src) =>
    src.toLowerCase().includes(filter.toLowerCase()),
  );

  function applyUrl() {
    const trimmed = url.trim();
    if (!trimmed) return;
    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch {
      setUrlError("Enter a full URL, e.g. https://example.com/image.gif");
      return;
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      setUrlError("Only http(s) URLs are allowed.");
      return;
    }
    setUrlError(null);
    onChange(parsed.href);
  }

  return (
    <div className="flex flex-col gap-2">
      <input
        type="search"
        placeholder="Filter images…"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-400 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-50 dark:placeholder-zinc-500"
      />

      {loading ? (
        <p className="text-sm text-zinc-400">Loading…</p>
      ) : filtered.length === 0 ? (
        <p className="text-sm text-zinc-400">No images match.</p>
      ) : (
        <div className="grid max-h-56 grid-cols-4 gap-1.5 overflow-y-auto rounded-lg border border-zinc-200 p-1.5 dark:border-zinc-700">
          {/* None option */}
          <button
            type="button"
            onClick={() => onChange("")}
            className={`flex aspect-square items-center justify-center rounded-md border text-xs text-zinc-400 transition-colors ${
              !value
                ? "border-zinc-900 bg-zinc-100 dark:border-zinc-100 dark:bg-zinc-800"
                : "border-zinc-200 hover:border-zinc-400 dark:border-zinc-700"
            }`}
          >
            None
          </button>

          {filtered.map((src) => {
            const selected = value === src;
            return (
              <button
                key={src}
                type="button"
                onClick={() => onChange(src)}
                title={src.replace("/images/", "")}
                className={`relative aspect-square overflow-hidden rounded-md border transition-colors ${
                  selected
                    ? "border-zinc-900 ring-2 ring-zinc-900 dark:border-zinc-100 dark:ring-zinc-100"
                    : "border-zinc-200 hover:border-zinc-400 dark:border-zinc-700"
                }`}
              >
                <Image
                  src={src}
                  alt={src.replace("/images/", "")}
                  fill
                  className="object-cover"
                  sizes="60px"
                  unoptimized
                />
              </button>
            );
          })}
        </div>
      )}

      <div>
        <div className="flex gap-2">
          <input
            type="url"
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setUrlError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                applyUrl();
              }
            }}
            placeholder="Or paste an image URL (https://…)"
            aria-label="Image URL"
            className="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-400 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-50 dark:placeholder-zinc-500"
          />
          <button
            type="button"
            onClick={applyUrl}
            disabled={!url.trim()}
            className="shrink-0 rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-600 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            Use
          </button>
        </div>
        {urlError && (
          <p role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">
            {urlError}
          </p>
        )}
      </div>
      {value && (
        <p className="truncate text-xs text-zinc-400">Selected: {value}</p>
      )}
    </div>
  );
}
