import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Camera, ImageOff, Trash2, X } from 'lucide-react';
import { useApp } from '../AppContext';
import { formatDateTime } from '../lib/sessionFile';
import type { PhotoRef } from '../lib/types';

/**
 * Opens the phone camera (or photo library). Photos are always optional; the
 * button never blocks a checklist step.
 */
export function PhotoButton(props: {
  onFile(file: File): void;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
  label?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        className={props.className ?? 'btn surface sm'}
        disabled={props.disabled}
        aria-label={props.label}
        onClick={() => input.current?.click()}
      >
        <Camera size={17} /> {props.children}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) props.onFile(file);
        }}
      />
    </>
  );
}

const urlCache = new Map<string, Promise<string>>();

/** Object URL for a photo stored in Drive (downloaded once per page load). */
function usePhotoUrl(fileId: string): { url: string | null; failed: boolean } {
  const { store } = useApp();
  const [state, setState] = useState<{ url: string | null; failed: boolean }>({ url: null, failed: false });
  useEffect(() => {
    let cancelled = false;
    let promise = urlCache.get(fileId);
    if (!promise) {
      promise = store.photoBlob(fileId).then((blob) => URL.createObjectURL(blob));
      urlCache.set(fileId, promise);
      promise.catch(() => urlCache.delete(fileId));
    }
    promise.then(
      (url) => !cancelled && setState({ url, failed: false }),
      () => !cancelled && setState({ url: null, failed: true }),
    );
    return () => {
      cancelled = true;
    };
  }, [fileId, store]);
  return state;
}

/** Shows a just-taken photo straight away, before it is downloaded back from Drive. */
export function primePhotoUrl(fileId: string, blob: Blob) {
  urlCache.set(fileId, Promise.resolve(URL.createObjectURL(blob)));
}

const ROLE: Record<PhotoRef['role'], string> = { screen: 'Screen', before: 'Before', after: 'After' };

export function PhotoThumb(props: { photo: PhotoRef; caption?: string; onRemove?: () => void }) {
  const { url, failed } = usePhotoUrl(props.photo.fileId);
  const [open, setOpen] = useState(false);
  const time = formatDateTime(props.photo.takenAt, true).slice(11);
  return (
    <figure className="photo-thumb">
      <button type="button" className="photo-frame" onClick={() => url && setOpen(true)} aria-label={`Open photo: ${props.photo.fileName}`}>
        {url ? <img src={url} alt="" /> : failed ? <ImageOff size={20} /> : <span className="spinner" />}
      </button>
      <figcaption>
        <strong>{props.caption ?? ROLE[props.photo.role]}</strong>
        <span>{time}</span>
      </figcaption>
      {props.onRemove && (
        <button type="button" className="photo-remove" aria-label="Remove photo" onClick={props.onRemove}>
          <Trash2 size={14} />
        </button>
      )}
      {open && url && (
        <div className="photo-viewer" role="dialog" aria-modal="true" aria-label="Photo" onClick={() => setOpen(false)}>
          <img src={url} alt={props.photo.fileName} />
          <div className="photo-viewer-bar">
            <span>
              {props.caption ?? ROLE[props.photo.role]} · {formatDateTime(props.photo.takenAt, true)}
            </span>
            <button type="button" className="icon-btn" aria-label="Close photo">
              <X size={18} />
            </button>
          </div>
        </div>
      )}
    </figure>
  );
}
