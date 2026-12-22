"use client";

import { useEffect, useState } from "react";

const inputClass =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-400 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-50 dark:placeholder-zinc-500";

export default function GifsClient() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [total, setTotal] = useState(0);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState(null);
  // slug -> "saving" | "saved" | error message
  const [status, setStatus] = useState({});

  const trimmed = query.trim();

  // Debounced search; stale responses are ignored when the query changes.
  useEffect(() => {
    if (trimmed.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      setError(null);
      try {
        const res = await fetch(`/api/gifs?q=${encodeURIComponent(trimmed)}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Search failed");
        if (cancelled) return;
        setResults(data.results);
        setTotal(data.total);
      } catch (err) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmed]);

  async function loadMore() {
    setSearching(true);
    try {
      const res = await fetch(
        `/api/gifs?q=${encodeURIComponent(trimmed)}&offset=${results.length}`,
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Search failed");
      setResults((prev) => [...prev, ...data.results]);
    } catch (err) {
      setError(err.message);
    } finally {
      setSearching(false);
    }
  }

  async function copyLink(entry) {
    try {
      await navigator.clipboard.writeText(entry.gifUrl);
      setStatus((s) => ({ ...s, [`copy:${entry.slug}`]: "copied" }));
      setTimeout(() => {
        setStatus((s) => ({ ...s, [`copy:${entry.slug}`]: undefined }));
      }, 2000);
    } catch {
      setError("Could not copy. Your browser blocked clipboard access.");
    }
  }

  async function download(entry) {
    setStatus((s) => ({ ...s, [entry.slug]: "saving" }));
    try {
      const res = await fetch("/api/gifs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gifUrl: entry.gifUrl }),
      });
      const data = await res.json();
      if (res.status === 409) {
        setStatus((s) => ({ ...s, [entry.slug]: "saved" }));
        return;
      }
      if (!res.ok) throw new Error(data.error ?? "Download failed");
      setStatus((s) => ({ ...s, [entry.slug]: "saved" }));
    } catch (err) {
      setStatus((s) => ({ ...s, [entry.slug]: err.message }));
    }
  }

  const visibleResults = trimmed.length < 2 ? [] : results;

  return (
    <main className="mx-auto max-w-lg px-4 py-4">
      <h1 className="text-xl font-semibold text-zinc-900 dark:text-zinc-50">
        Exercise GIFs
      </h1>
      <p className="mt-1 text-sm text-zinc-500">
        Search fitnessprogramer.com and save a GIF into <code>public/images</code>.
        Then pick it from the image list when editing an exercise.
      </p>

      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search exercises, e.g. chest press"
        aria-label="Search exercise GIFs"
        className={`${inputClass} mt-4`}
        autoFocus
      />

      {error && (
        <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}

      {trimmed.length >= 2 && !searching && !error && visibleResults.length === 0 && (
        <p className="mt-4 text-sm text-zinc-400">No exercises match.</p>
      )}

      {visibleResults.length > 0 && (
        <p className="mt-4 text-xs text-zinc-400">
          Showing {visibleResults.length} of {total}
        </p>
      )}

      <ul className="mt-2 grid grid-cols-2 gap-3">
        {visibleResults.map((entry) => {
          const state = status[entry.slug];
          const saved = entry.saved || state === "saved";
          const saving = state === "saving";
          const failure = state && state !== "saved" && state !== "saving" ? state : null;

          return (
            <li
              key={entry.slug}
              className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
            >
              <div className="aspect-square bg-zinc-100 dark:bg-zinc-800">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={entry.gifUrl}
                  alt={entry.name}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-contain"
                />
              </div>
              <div className="p-2">
                <p className="line-clamp-2 min-h-[2.5rem] text-sm font-medium text-zinc-900 dark:text-zinc-50">
                  {entry.name}
                </p>
                <button
                  type="button"
                  disabled={saved || saving}
                  onClick={() => download(entry)}
                  className="mt-2 w-full rounded-lg border border-zinc-300 px-2 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 disabled:cursor-default disabled:opacity-60 dark:border-zinc-600 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  {saved ? "Saved ✓" : saving ? "Saving…" : "Download"}
                </button>
                <button
                  type="button"
                  onClick={() => copyLink(entry)}
                  className="mt-1.5 w-full rounded-lg px-2 py-1 text-xs font-medium text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                >
                  {status[`copy:${entry.slug}`] === "copied" ? "Link copied ✓" : "Copy link"}
                </button>
                {saved && entry.file && (
                  <p className="mt-1 truncate text-xs text-zinc-400">{entry.file}</p>
                )}
                {failure && (
                  <p role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">
                    {failure}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {visibleResults.length > 0 && visibleResults.length < total && (
        <button
          type="button"
          disabled={searching}
          onClick={loadMore}
          className="mt-4 w-full rounded-lg border border-zinc-300 px-3 py-2.5 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-600 dark:text-zinc-200 dark:hover:bg-zinc-800"
        >
          {searching ? "Loading…" : "Show more"}
        </button>
      )}

      {searching && visibleResults.length === 0 && (
        <p className="mt-4 text-sm text-zinc-400">Searching…</p>
      )}
    </main>
  );
}
