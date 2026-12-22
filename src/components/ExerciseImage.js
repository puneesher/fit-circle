"use client";

import Image from "next/image";

// Local files and external URLs (e.g. fitnessprogramer.com GIFs) skip the Next
// image optimizer, which also keeps animated GIFs animated and means external
// hosts don't have to be listed in next.config.
function isUnoptimized(src) {
  return src.startsWith("/") || /^https?:\/\//i.test(src);
}

export default function ExerciseImage({ src, alt, className, sizes, fill }) {
  const unoptimized = isUnoptimized(src);

  if (fill) {
    return (
      <Image
        src={src}
        alt={alt}
        fill
        className={className}
        sizes={sizes}
        unoptimized={unoptimized}
      />
    );
  }

  return (
    <Image
      src={src}
      alt={alt}
      className={className}
      sizes={sizes}
      unoptimized={unoptimized}
      width={800}
      height={450}
    />
  );
}
