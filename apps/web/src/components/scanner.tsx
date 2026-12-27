import { type FormEvent, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/** Bentuk kode batang yang lazim di kemasan bantuan dan label gudang. */
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code'];

interface Detector {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}

/**
 * BarcodeDetector bawaan browser bila ada (Chrome dan Edge di Android). Selain itu (iPhone,
 * Firefox) pembaca WebAssembly yang ikut dipasang bersama aplikasi, tidak diambil dari CDN.
 */
async function createDetector(): Promise<Detector> {
  const native = (globalThis as { BarcodeDetector?: typeof BarcodeDetectorLike }).BarcodeDetector;
  if (native) {
    const supported = await native.getSupportedFormats().catch(() => [] as string[]);
    const formats = FORMATS.filter((f) => supported.includes(f));
    if (formats.length > 0) return new native({ formats });
  }
  const [{ BarcodeDetector, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
    import('barcode-detector/ponyfill'),
    import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ]);
  prepareZXingModule({
    overrides: {
      locateFile: (path: string, prefix: string) =>
        path.endsWith('.wasm') ? wasmUrl : prefix + path,
    },
  });
  return new BarcodeDetector({ formats: FORMATS as never });
}

declare class BarcodeDetectorLike implements Detector {
  constructor(options: { formats: string[] });
  static getSupportedFormats(): Promise<string[]>;
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}

const cameraProblem = (error: unknown) => {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError') {
    return 'Izin kamera ditolak. Izinkan kamera untuk situs ini di pengaturan browser, atau ketik kodenya di bawah.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'Perangkat ini tidak punya kamera yang bisa dipakai. Ketik kodenya di bawah.';
  }
  if (!window.isSecureContext) {
    return 'Kamera hanya bisa dipakai lewat alamat https://. Ketik kodenya di bawah.';
  }
  return 'Kamera tidak bisa dibuka. Tutup aplikasi lain yang memakai kamera, atau ketik kodenya di bawah.';
};

/**
 * Tombol yang membuka kamera untuk memindai kode batang. Kode juga bisa diketik, atau dikirim
 * pemindai genggam yang bekerja seperti papan ketik. `onCode` mengembalikan pesan bila kode tidak
 * bisa dipakai; dialog tetap terbuka agar petugas bisa mencoba lagi.
 */
export function ScanButton({
  label = 'Pindai kode batang',
  onCode,
}: {
  label?: string;
  onCode: (code: string) => string | null;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="quiet" onClick={() => setOpen(true)}>
        {label}
      </button>
      {open && <ScanDialog title={label} onCode={onCode} onClose={() => setOpen(false)} />}
    </>
  );
}

function ScanDialog({
  title,
  onCode,
  onClose,
}: {
  title: string;
  onCode: (code: string) => string | null;
  onClose: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState('Membuka kamera…');
  const [problem, setProblem] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  // Kode yang sama terbaca berkali-kali per detik; tanggapi sekali saja.
  const last = useRef('');
  const submit = (code: string) => {
    const trimmed = code.trim();
    if (!trimmed) return;
    const error = onCode(trimmed);
    if (error) setProblem(error);
    else onClose();
  };
  // Kamera dibuka sekali per dialog; pembacanya selalu memakai penanganan terbaru.
  const latest = useRef(submit);
  latest.current = submit;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        });
      } catch (error) {
        setStatus('');
        setProblem(cameraProblem(error));
        return;
      }
      if (stopped || !video.current) return;
      video.current.srcObject = stream;
      await video.current.play().catch(() => {});
      let detector: Detector;
      try {
        detector = await createDetector();
      } catch {
        setStatus('');
        setProblem(
          'Pembaca kode batang belum termuat. Sambungkan ke internet sekali, atau ketik kodenya.',
        );
        return;
      }
      setStatus('Arahkan kamera ke kode batang di kemasan.');
      const scan = async () => {
        if (stopped || !video.current) return;
        try {
          const [found] = await detector.detect(video.current);
          if (found?.rawValue && found.rawValue !== last.current) {
            last.current = found.rawValue;
            navigator.vibrate?.(80);
            latest.current(found.rawValue);
          }
        } catch {
          // Bingkai yang belum siap; coba lagi di bingkai berikutnya.
        }
        timer = setTimeout(scan, 200);
      };
      void scan();
    })();
    return () => {
      stopped = true;
      clearTimeout(timer);
      for (const track of stream?.getTracks() ?? []) track.stop();
    };
  }, []);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    event.stopPropagation();
    last.current = typed.trim();
    submit(typed);
  };

  // Di luar formulir tempat tombolnya berada: formulir tidak boleh bersarang.
  return createPortal(
    <dialog
      aria-label={title}
      className="scanner"
      ref={(element) => {
        if (element && !element.open) element.showModal();
      }}
      onClose={onClose}
    >
      <div className="cardhead">
        <h2>{title}</h2>
        <button type="button" className="quiet" onClick={onClose}>
          Tutup
        </button>
      </div>
      <video ref={video} muted playsInline aria-label="Gambar kamera" />
      {status && <p role="status">{status}</p>}
      {problem && (
        <p className="outcome warning" role="alert">
          {problem}
        </p>
      )}
      <form onSubmit={onSubmit} className="stack">
        <label className="field">
          <span>Atau ketik kode</span>
          <input autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
          <small>Pemindai genggam juga bisa dipakai: arahkan, lalu tekan pemicunya.</small>
        </label>
        <button type="submit">Pakai kode ini</button>
      </form>
    </dialog>,
    document.body,
  );
}
