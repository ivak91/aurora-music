import React, { useEffect, useMemo, useState } from 'react';
import { getHighResCandidates, isLetterboxedYtThumb } from '../utils/format';

export default function HdImage({
  src,
  videoId = null,
  alt = '',
  className = '',
  cropLetterbox = true,
  loading = 'eager',
  onResolvedUrl,
  ...rest
}) {
  const candidates = useMemo(() => getHighResCandidates(src, videoId), [src, videoId]);
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    setIdx(0);
  }, [src, videoId]);

  const currentUrl = candidates[idx] || '';

  const advance = () => {
    setIdx((prev) => (prev + 1 < candidates.length ? prev + 1 : prev));
  };

  const handleLoad = (e) => {
    const img = e.currentTarget;
    // YouTube returns a 120x90 grey placeholder when maxresdefault/hq720 does not exist
    if (
      idx + 1 < candidates.length &&
      img.naturalWidth <= 120 &&
      img.naturalHeight <= 90 &&
      /maxresdefault|hq720/i.test(currentUrl)
    ) {
      advance();
      return;
    }
    if (onResolvedUrl && currentUrl) {
      onResolvedUrl(currentUrl);
    }
  };

  if (!currentUrl) return null;

  const extraScale = cropLetterbox && isLetterboxedYtThumb(currentUrl) ? ' scale-[1.36]' : '';

  return (
    <img
      src={currentUrl}
      alt={alt}
      loading={loading}
      onError={advance}
      onLoad={handleLoad}
      className={`${className}${extraScale}`}
      {...rest}
    />
  );
}
