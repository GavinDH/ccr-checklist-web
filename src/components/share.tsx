import { useEffect, useRef, useState } from 'react';
import { Download, FileText, Image as ImageIcon, Images, Share } from 'lucide-react';
import { useApp } from '../AppContext';
import { downloadFile, isIOS } from '../lib/download';
import { toBlob } from '../lib/image';
import { jpegPagesToPdf } from '../lib/pdf';
import { loadReportPhotos, paginate, renderReport, type ReportPhotos } from '../lib/report';
import { sessionFileName } from '../lib/sessionFile';
import type { ChecklistSession } from '../lib/types';
import { Modal, Segmented } from './ui';

type Format = 'pdf' | 'image';

type Prepared = { file: File; preview: string; pages: number };

/** Whether the browser can hand this file to the phone's share sheet. */
function canShareFile(file: File): boolean {
  try {
    return typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

/** Builds the shareable file for a session (PDF with A4 pages, or one PNG). */
export async function buildShareFile(session: ChecklistSession, format: Format, photos: ReportPhotos): Promise<Prepared> {
  const report = renderReport(session, photos);
  const base = sessionFileName(session).replace(/\.md$/, '');
  if (format === 'image') {
    const blob = await toBlob(report.canvas, 'image/png');
    return { file: new File([blob], `${base}.png`, { type: 'image/png' }), preview: URL.createObjectURL(blob), pages: 1 };
  }
  const pages = paginate(report);
  const jpegs = await Promise.all(
    pages.map(async (p) => ({ jpeg: new Uint8Array(await (await toBlob(p, 'image/jpeg', 0.9)).arrayBuffer()), width: p.width, height: p.height })),
  );
  const pdf = jpegPagesToPdf(jpegs, `${session.checklistName} ${sessionFileName(session).slice(0, 15)}`);
  const preview = URL.createObjectURL(await toBlob(pages[0], 'image/jpeg', 0.8));
  return { file: new File([pdf], `${base}.pdf`, { type: 'application/pdf' }), preview, pages: pages.length };
}

/**
 * Share a session as a PDF or an image through the phone's own share sheet
 * (iPhone and Android), or download it where sharing files isn't supported.
 * On iPhone an image is saved to Photos through the share sheet ("Save
 * Image"); a download would land in the Files app instead.
 * The file is prepared first, so tapping Share opens the sheet straight away
 * (Safari only allows that directly after a tap).
 */
export function ShareSheet(props: { session: ChecklistSession; onClose(): void }) {
  const { store, reportError } = useApp();
  const [format, setFormat] = useState<Format>('image');
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [error, setError] = useState<string | null>(null);
  const photos = useRef<Promise<ReportPhotos> | null>(null);

  useEffect(() => {
    let cancelled = false;
    let made: Prepared | null = null;
    setPrepared(null);
    setError(null);
    (async () => {
      try {
        photos.current ??= loadReportPhotos(props.session, (id) => store.photoBlob(id));
        made = await buildShareFile(props.session, format, await photos.current);
        if (cancelled) URL.revokeObjectURL(made.preview);
        else setPrepared(made);
      } catch (e) {
        if (!cancelled) setError((e as Error).message || 'The file could not be made.');
      }
    })();
    return () => {
      cancelled = true;
      if (made) URL.revokeObjectURL(made.preview);
    };
  }, [format, props.session, store]);

  const share = async () => {
    if (!prepared) return;
    try {
      await navigator.share({ files: [prepared.file], title: props.session.checklistName });
    } catch (e) {
      // Closing the share sheet is not an error.
      if ((e as Error).name !== 'AbortError') reportError(e);
    }
  };

  const download = () => {
    if (prepared) downloadFile(prepared.file, prepared.file.name);
  };

  const shareable = prepared ? canShareFile(prepared.file) : false;
  // iPhone only saves pictures to Photos from the share sheet.
  const saveToPhotos = shareable && format === 'image' && isIOS();
  const kb = prepared ? Math.max(1, Math.round(prepared.file.size / 1024)) : 0;

  return (
    <Modal
      title="Share checklist"
      onClose={props.onClose}
      footer={
        <>
          {shareable && (
            <button type="button" className="btn primary" disabled={!prepared} onClick={() => void share()}>
              <Share size={18} /> Share
            </button>
          )}
          {saveToPhotos ? (
            <button type="button" className="btn surface" disabled={!prepared} onClick={() => void share()}>
              <Images size={18} /> Save to Photos
            </button>
          ) : (
            <button type="button" className={`btn ${shareable ? 'surface' : 'primary'}`} disabled={!prepared} onClick={download}>
              <Download size={18} /> {!shareable ? 'Download' : format === 'pdf' && isIOS() ? 'Save to Files' : 'Save'}
            </button>
          )}
        </>
      }
    >
      <div className="share-sheet">
        <Segmented<Format>
          label="Format"
          value={format}
          onChange={setFormat}
          options={[
            { value: 'image', label: <><ImageIcon size={16} /> Image</> },
            { value: 'pdf', label: <><FileText size={16} /> PDF</> },
          ]}
        />
        <div className={`share-preview ${format}`}>
          {prepared ? (
            <img src={prepared.preview} alt="Preview of the shared checklist" />
          ) : error ? (
            <p className="muted">{error}</p>
          ) : (
            <span className="muted">
              <span className="spinner" aria-hidden /> Preparing…
            </span>
          )}
        </div>
        <p className="muted small share-info">
          {prepared
            ? `${prepared.file.name} · ${format === 'pdf' ? `${prepared.pages} ${prepared.pages === 1 ? 'page' : 'pages'} · ` : ''}${kb < 1024 ? `${kb} KB` : `${(kb / 1024).toFixed(1)} MB`}`
            : format === 'pdf'
              ? 'A4 pages, ready to print or send.'
              : 'One long picture, handy for messages.'}
        </p>
        {saveToPhotos && (
          <p className="muted small share-info">
            <em>Save to Photos</em> opens the share sheet: choose <strong>Save Image</strong>.
          </p>
        )}
      </div>
    </Modal>
  );
}
