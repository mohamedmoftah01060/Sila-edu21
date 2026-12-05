import React, { useEffect, useState } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { isStoredFileUrl, resolveAttachmentDisplayUrl } from '../lib/storageUpload';

interface ResolvedAttachmentImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  src: string;
}

export function ResolvedAttachmentImage({ src, alt, ...rest }: ResolvedAttachmentImageProps) {
  const { t } = useLanguage();
  const needsAsyncResolve = isStoredFileUrl(src);
  const [resolvedSrc, setResolvedSrc] = useState<string>(() => (needsAsyncResolve ? '' : src));

  useEffect(() => {
    if (!isStoredFileUrl(src)) {
      setResolvedSrc(src);
      return;
    }
    let active = true;
    void resolveAttachmentDisplayUrl(src)
      .then((objUrl) => {
        if (active) setResolvedSrc(objUrl);
      })
      .catch(() => {
        if (active) setResolvedSrc('');
      });
    return () => {
      active = false;
    };
  }, [src]);

  if (!resolvedSrc) {
    return <div className={rest.className} aria-label={alt || t('loadingImageAlt')} />;
  }

  return <img src={resolvedSrc} alt={alt} {...rest} />;
}
