import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ImagePlus, ScanLine, SwitchCamera, X } from 'lucide-react';
import { canvasToJpeg, snapshot } from '../lib/image';
import { getWorker, type Box } from '../lib/ocr';
import { CellVoter, scanFrame } from '../lib/scan';
import type { CellCount } from '../lib/types';

const CAMERA_KEY = 'ccr-camera-device';

type CameraState = { status: 'starting' } | { status: 'live' } | { status: 'unavailable'; message: string };

interface Overlay {
  picked: Box[];
  others: Box[];
  values: string[] | null;
}

/** Where the guide box is on screen and which part of the video it shows. */
function geometry(stage: HTMLElement, video: HTMLVideoElement) {
  const sw = stage.clientWidth;
  const sh = stage.clientHeight;
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const gw = Math.round(sw * 0.86);
  const gh = Math.round(Math.min(gw / 4, sh * 0.3));
  const guide = { x: Math.round((sw - gw) / 2), y: Math.round(sh * 0.45 - gh / 2), width: gw, height: gh };
  // The video fills the stage like object-fit: cover.
  const s = Math.max(sw / vw, sh / vh);
  const dx = (sw - vw * s) / 2;
  const dy = (sh - vh * s) / 2;
  const region = { x: (guide.x - dx) / s, y: (guide.y - dy) / s, width: guide.width / s, height: guide.height / s };
  return { guide, region, stage: { width: sw, height: sh } };
}

function cameraError(e: unknown): string {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return 'Camera access was blocked. Allow the camera for this site in your browser settings, or choose a photo instead.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera was found on this device.';
  if (name === 'NotReadableError') return 'The camera is in use by another app.';
  if (!window.isSecureContext) return 'The camera only works when the app is opened over https.';
  return 'The camera could not be started.';
}

/**
 * Full-screen camera. In `read` mode it reads the cell millivolts live: the
 * diver holds the millivolts row (the bottom line on a Shearwater) inside the
 * guide box, recognised numbers are outlined, and once the same values were
 * read a few times they can be used. In `photo` mode it is a plain camera.
 * Either way the diver can choose an existing photo instead.
 */
export function CameraSheet(props: {
  mode: 'read' | 'photo';
  title: string;
  hint?: string;
  cellCount?: CellCount;
  phase?: 'air' | 'oxygen';
  onClose(): void;
  /** The frame as a JPEG, and in read mode the values that were read. */
  onCapture(photo: Blob, values: string[] | null): void;
  onFile(file: File): void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [camera, setCamera] = useState<CameraState>({ status: 'starting' });
  const [engine, setEngine] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [geo, setGeo] = useState<ReturnType<typeof geometry> | null>(null);
  const [overlay, setOverlay] = useState<Overlay>({ picked: [], others: [], values: null });
  const [stable, setStable] = useState<string[] | null>(null);
  const [tooSmall, setTooSmall] = useState(false);
  const [deviceId, setDeviceId] = useState(() => localStorage.getItem(CAMERA_KEY) ?? '');
  const [currentDevice, setCurrentDevice] = useState('');
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [frameError, setFrameError] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const { mode, cellCount = 3, phase = 'air' } = props;
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;

  // Start the back camera (or the one chosen before); stop it when the sheet closes.
  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
        const size = { width: { ideal: 1920 }, height: { ideal: 1080 } };
        const open = (video: MediaTrackConstraints) => navigator.mediaDevices.getUserMedia({ audio: false, video: { ...video, ...size } });
        stream = deviceId
          ? await open({ deviceId: { exact: deviceId } }).catch(() => open({ facingMode: { ideal: 'environment' } }))
          : await open({ facingMode: { ideal: 'environment' } });
        if (stopped || !video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        setCamera({ status: 'live' });
        setCurrentDevice(stream.getVideoTracks()[0]?.getSettings().deviceId ?? '');
        // Labels are only known once the camera is allowed.
        const inputs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput' && d.deviceId);
        if (!stopped) setCameras(inputs);
      } catch (e) {
        if (!stopped) setCamera({ status: 'unavailable', message: cameraError(e) });
      }
    })();
    return () => {
      stopped = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [deviceId]);

  // Phones with several back lenses may switch between them by themselves
  // (the picture jumps); the diver can pick one, which is remembered.
  const switchCamera = () => {
    if (cameras.length < 2) return;
    const i = cameras.findIndex((c) => c.deviceId === currentDevice);
    const next = cameras[(i + 1) % cameras.length].deviceId;
    localStorage.setItem(CAMERA_KEY, next);
    setCamera({ status: 'starting' });
    setDeviceId(next);
  };
  const cameraName = cameras.find((c) => c.deviceId === currentDevice)?.label;

  // Close with Escape, and keep the page behind from scrolling.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose.current();
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, []);

  // Read the guide box continuously.
  useEffect(() => {
    if (camera.status !== 'live' || mode !== 'read') return;
    let stopped = false;
    const voter = new CellVoter(3, 10);
    // A found reading stays until another one is confirmed, or the numbers
    // have been out of view for a while, so the button doesn't flicker.
    let misses = 0;
    let failures = 0;
    (async () => {
      try {
        await getWorker();
        if (!stopped) setEngine('ready');
      } catch {
        if (!stopped) setEngine('failed');
        return;
      }
      while (!stopped) {
        const v = video.current;
        const s = stage.current;
        if (v && s && v.videoWidth && !document.hidden) {
          const g = geometry(s, v);
          setGeo(g);
          try {
            const reading = await scanFrame(v, g.region, cellCount, phase);
            if (stopped) break;
            failures = 0;
            setFrameError(null);
            // Boxes come as fractions of the guide box.
            const toStage = (b: Box): Box => ({
              x0: g.guide.x + b.x0 * g.guide.width,
              y0: g.guide.y + b.y0 * g.guide.height,
              x1: g.guide.x + b.x1 * g.guide.width,
              y1: g.guide.y + b.y1 * g.guide.height,
            });
            misses = reading.values ? 0 : misses + 1;
            // Steady boxes: ease towards the new place, and keep the last
            // boxes through a few frames where nothing was read.
            const picked = reading.picked.map(toStage);
            const missed = misses;
            setOverlay((old) => {
              if (!picked.length) return missed < 3 ? { ...old, others: reading.others.map(toStage) } : { picked: [], others: reading.others.map(toStage), values: null };
              const eased =
                old.picked.length === picked.length
                  ? picked.map((b, i) => {
                      const o = old.picked[i];
                      const mix = (a: number, c: number) => a * 0.4 + c * 0.6;
                      return { x0: mix(o.x0, b.x0), y0: mix(o.y0, b.y0), x1: mix(o.x1, b.x1), y1: mix(o.y1, b.y1) };
                    })
                  : picked;
              return { picked: eased, others: reading.others.map(toStage), values: reading.values };
            });
            // Digits under ~30% of the box height are hard to read: ask to come closer.
            setTooSmall(!reading.values && reading.digitHeight > 0 && reading.digitHeight < g.region.height * 0.3);
            voter.add(reading.values);
            const found = voter.stable();
            if (found) setStable((old) => (old?.join(' ') === found.join(' ') ? old : found));
            else if (misses >= 15) {
              voter.reset();
              setStable(null);
            }
          } catch (e) {
            // One bad frame is fine; say so when reading keeps failing.
            failures += 1;
            if (failures >= 3 && !stopped) setFrameError(e instanceof Error ? e.message : String(e));
          }
        }
        await new Promise((r) => setTimeout(r, 30));
      }
    })();
    return () => {
      stopped = true;
    };
  }, [camera.status, mode, cellCount, phase]);

  // Keep the guide box placed in photo mode and before the first read.
  useEffect(() => {
    if (camera.status !== 'live') return;
    const update = () => video.current && stage.current && video.current.videoWidth && setGeo(geometry(stage.current, video.current));
    update();
    const observer = new ResizeObserver(update);
    if (stage.current) observer.observe(stage.current);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [camera.status]);

  const capture = async (values: string[] | null) => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    setCapturing(true);
    try {
      const photo = await canvasToJpeg(snapshot(v, v.videoWidth, v.videoHeight));
      props.onCapture(photo, values);
    } finally {
      setCapturing(false);
    }
  };

  const live = camera.status === 'live';
  const status =
    mode !== 'read'
      ? null
      : camera.status === 'unavailable'
        ? 'Choose a photo of your computer instead, or close this and type the values in.'
        : engine === 'loading'
        ? 'Loading the number reader… (the first time takes a little longer)'
        : engine === 'failed'
          ? 'The number reader could not be loaded. Take a photo or type the values in.'
          : stable
            ? 'Check these against your computer.'
            : frameError
              ? `The reader hit a problem: ${frameError} Take a photo or type the values in.`
            : overlay.values
              ? 'Hold steady…'
              : tooSmall
                ? 'Move closer: the millivolt numbers should fill most of the box.'
              : `Put the millivolts row inside the box (on a Shearwater the bottom line, below the PPO2).`;

  return createPortal(
    <div className="camera-sheet" role="dialog" aria-modal="true" aria-label={props.title}>
      <header className="camera-top">
        <button type="button" className="camera-icon-btn" aria-label="Close camera" onClick={props.onClose}>
          <X size={22} />
        </button>
        <strong className="camera-title">
          {props.title}
          {cameras.length > 1 && cameraName && <small>{cameraName}</small>}
        </strong>
        {cameras.length > 1 ? (
          <button
            type="button"
            className="camera-icon-btn"
            aria-label={`Switch camera${cameraName ? ` (now: ${cameraName})` : ''}`}
            title={cameraName}
            onClick={switchCamera}
          >
            <SwitchCamera size={20} />
          </button>
        ) : (
          <span style={{ width: 40 }} />
        )}
      </header>

      <div className="camera-stage" ref={stage}>
        <video ref={video} playsInline muted autoPlay aria-hidden="true" />
        {camera.status === 'starting' && <div className="camera-message">Starting the camera…</div>}
        {camera.status === 'unavailable' && <div className="camera-message">{camera.message}</div>}
        {live && geo && mode === 'read' && (
          <svg className="camera-overlay" width={geo.stage.width} height={geo.stage.height} aria-hidden="true">
            <path
              className="camera-dim"
              fillRule="evenodd"
              d={`M0 0H${geo.stage.width}V${geo.stage.height}H0Z M${geo.guide.x} ${geo.guide.y}h${geo.guide.width}v${geo.guide.height}h${-geo.guide.width}Z`}
            />
            <rect
              className={`camera-guide ${stable ? 'locked' : ''}`}
              x={geo.guide.x}
              y={geo.guide.y}
              width={geo.guide.width}
              height={geo.guide.height}
              rx={10}
            />
            <text className="camera-guide-label" x={geo.guide.x + 4} y={geo.guide.y - 10}>
              Millivolts (line 3)
            </text>
            {overlay.others.map((b, i) => (
              <rect key={`o${i}`} className="camera-box other" x={b.x0 - 3} y={b.y0 - 3} width={b.x1 - b.x0 + 6} height={b.y1 - b.y0 + 6} rx={4} />
            ))}
            {overlay.picked.map((b, i) => (
              <g key={`p${i}`}>
                <rect className="camera-box picked" x={b.x0 - 4} y={b.y0 - 4} width={b.x1 - b.x0 + 8} height={b.y1 - b.y0 + 8} rx={5} />
                <text className="camera-box-label" x={(b.x0 + b.x1) / 2} y={b.y1 + 22} textAnchor="middle">
                  C{i + 1} {overlay.values?.[i]}
                </text>
              </g>
            ))}
          </svg>
        )}
      </div>

      <footer className="camera-bottom">
        {mode === 'read' && (
          <>
            <div className="camera-reading" aria-live="polite">
              {(stable ?? overlay.values ?? Array.from({ length: cellCount }, () => '–')).map((v, i) => (
                <span key={i} className={stable ? 'locked' : ''}>
                  <small>C{i + 1}</small>
                  {v}
                </span>
              ))}
            </div>
            <p className="camera-hint fixed">{props.hint ?? status}</p>
            <button
              type="button"
              className="btn primary block"
              disabled={!stable || capturing}
              onClick={() => void capture(stable)}
            >
              {stable ? <Check size={18} /> : <ScanLine size={18} />}{' '}
              {stable ? `Use ${stable.join(' · ')}` : 'Looking for the millivolts…'}
            </button>
          </>
        )}
        {mode === 'photo' && (
          <>
            {props.hint && <p className="camera-hint">{props.hint}</p>}
            <button
              type="button"
              className="camera-shutter"
              aria-label="Take photo"
              disabled={!live || capturing}
              onClick={() => void capture(null)}
            />
          </>
        )}
        <div className="camera-actions">
          {mode === 'read' && (
            <button type="button" className="btn ghost sm" disabled={!live || capturing} onClick={() => void capture(null)}>
              Save photo, type values myself
            </button>
          )}
          <button type="button" className="btn ghost sm" onClick={() => fileInput.current?.click()}>
            <ImagePlus size={16} /> Choose a photo
          </button>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) props.onFile(file);
          }}
        />
      </footer>
    </div>,
    document.body,
  );
}
