import { useEffect, useState } from 'react';
import { getClassPromptImageBlob } from '@/services';

interface ClassPromptImageProps {
  classId: string;
  imagePath: string;
  alt: string;
}

export function ClassPromptImage({ classId, imagePath, alt }: ClassPromptImageProps) {
  const [imageUrl, setImageUrl] = useState('');
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    setImageUrl('');
    setLoadError(false);
    getClassPromptImageBlob(classId, imagePath)
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        if (active) {
          objectUrl = url;
          setImageUrl(url);
        } else {
          URL.revokeObjectURL(url);
        }
      })
      .catch(() => {
        if (active) setLoadError(true);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [classId, imagePath]);

  if (loadError) {
    return (
      <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
        The assignment image could not be loaded.
      </p>
    );
  }

  if (!imageUrl) {
    return (
      <div role="status" className="h-32 animate-pulse rounded-xl bg-slate-100" aria-label="Loading assignment image" />
    );
  }

  return (
    <img
      src={imageUrl}
      alt={alt}
      className="max-h-[28rem] w-full rounded-xl border border-slate-200 bg-white object-contain"
    />
  );
}
