import type { Shipment } from '@siaga/shared';
import { MAX_PHOTOS, type PhotoStage } from '@siaga/shared/limits';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { shrinkPhoto } from '../lib/photo.ts';
import { runCommand, useMe } from '../lib/store.ts';
import { formatDateTime } from './format.ts';
import { Outcome } from './ui.tsx';

interface Picked {
  blob: Blob;
  url: string;
}

/** Foto yang dipilih tetapi belum dikirim, sudah dikecilkan, beserta pratinjaunya. */
export function usePhotoPicker(room: number) {
  const [picked, setPicked] = useState<Picked[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const latest = useRef(picked);
  latest.current = picked;
  // Lepas memori pratinjau saat formulir ditutup.
  useEffect(
    () => () => {
      for (const p of latest.current) URL.revokeObjectURL(p.url);
    },
    [],
  );

  const add = async (files: FileList | null) => {
    setError('');
    const chosen = [...(files ?? [])].slice(0, Math.max(0, room - picked.length));
    if (files && files.length > chosen.length) {
      setError(`Paling banyak ${MAX_PHOTOS} foto untuk satu pengiriman.`);
    }
    setBusy(true);
    try {
      for (const file of chosen) {
        const blob = await shrinkPhoto(file);
        setPicked((all) => [...all, { blob, url: URL.createObjectURL(blob) }]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = (index: number) =>
    setPicked((all) => {
      const gone = all[index];
      if (gone) URL.revokeObjectURL(gone.url);
      return all.filter((_, i) => i !== index);
    });
  const clear = () =>
    setPicked((all) => {
      for (const p of all) URL.revokeObjectURL(p.url);
      return [];
    });
  return { picked, blobs: picked.map((p) => p.blob), error, busy, room, add, remove, clear };
}

export type PhotoPickerState = ReturnType<typeof usePhotoPicker>;

const STAGE: Record<PhotoStage, { word: string; query: string; hint: string; heading: string }> = {
  BERANGKAT: {
    word: 'berangkat',
    query: 'berangkat',
    heading: 'Saat berangkat',
    hint: 'Foto barang yang sudah dimuat ke kendaraan dan surat jalan yang ditandatangani sopir.',
  },
  TIBA: {
    word: 'tiba',
    query: 'tiba',
    heading: 'Saat tiba',
    hint: 'Foto barang yang tiba dan surat jalan yang sudah ditandatangani.',
  },
};

/** Foto yang sudah tersimpan untuk satu tahap. */
export const photosOf = (shipment: Shipment, stage: PhotoStage) =>
  (shipment.photos ?? []).filter((p) => (p.stage ?? 'TIBA') === stage);

/** Kirim foto berurutan. Tanpa sinyal, foto masuk antrean dan dikirim bersama catatan lain. */
export async function sendPhotos(
  userId: number,
  shipmentId: number,
  blobs: Blob[],
  stage: PhotoStage,
) {
  const results: ('terkirim' | 'antre')[] = [];
  for (const [index, blob] of blobs.entries()) {
    results.push(
      await runCommand(userId, {
        path: `/shipments/${shipmentId}/photos?tahap=${STAGE[stage].query}`,
        body: blob,
        offlineLabel: `Foto ${STAGE[stage].word} ${index + 1} pengiriman #${shipmentId}`,
      }),
    );
  }
  return results;
}

export function PhotoPicker({ photos, stage }: { photos: PhotoPickerState; stage: PhotoStage }) {
  const left = photos.room - photos.picked.length;
  return (
    <fieldset className="photos">
      <legend className="legend">Foto bukti</legend>
      <small>
        {STAGE[stage].hint} Tidak wajib, paling banyak {photos.room} lagi. Lokasi GPS di foto
        otomatis dibuang.
      </small>
      {photos.picked.length > 0 && (
        <ul className="thumbs">
          {photos.picked.map((p, index) => (
            <li key={p.url}>
              <img src={p.url} alt={`Foto bukti ${index + 1} yang akan dikirim`} />
              <button
                type="button"
                className="quiet"
                aria-label={`Hapus foto ${index + 1}`}
                onClick={() => photos.remove(index)}
              >
                Hapus
              </button>
            </li>
          ))}
        </ul>
      )}
      {photos.error && (
        <p className="outcome critical" role="alert">
          {photos.error}
        </p>
      )}
      {left > 0 && (
        <label className="picker">
          {photos.busy ? 'Mengecilkan foto…' : 'Ambil atau pilih foto'}
          <input
            className="hidden"
            type="file"
            accept="image/*"
            multiple
            disabled={photos.busy}
            onChange={(e) => {
              void photos.add(e.currentTarget.files);
              e.currentTarget.value = '';
            }}
          />
        </label>
      )}
    </fieldset>
  );
}

/** Gambar kecil foto bukti yang sudah tersimpan, per tahap. Perlu sinyal untuk dimuat. */
export function PhotoThumbs({ shipment }: { shipment: Shipment }) {
  const groups = (['BERANGKAT', 'TIBA'] as const)
    .map((stage) => [stage, photosOf(shipment, stage)] as const)
    .filter(([, photos]) => photos.length > 0);
  if (groups.length === 0) return null;
  return (
    <div className="evidence-groups">
      {groups.map(([stage, photos]) => (
        <section key={stage} aria-label={`Foto ${STAGE[stage].word} pengiriman #${shipment.id}`}>
          <small>{STAGE[stage].heading}</small>
          <ul className="thumbs">
            {photos.map((p, index) => (
              <li key={p.id}>
                <a href={`/api/photos/${p.id}`} target="_blank" rel="noopener">
                  <img
                    src={`/api/photos/${p.id}`}
                    loading="lazy"
                    alt={`Foto ${STAGE[stage].word} ${index + 1} dari ${p.uploadedByName}, ${formatDateTime(p.createdAt)}`}
                  />
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** Tambah foto yang terlewat: saat berangkat selama di jalan, atau saat tiba setelah diterima. */
export function AddPhotos({ shipment, stage }: { shipment: Shipment; stage: PhotoStage }) {
  const me = useMe();
  const photos = usePhotoPicker(MAX_PHOTOS - photosOf(shipment, stage).length);
  const send = useMutation({
    mutationFn: async () => {
      const results = await sendPhotos(me.id, shipment.id, photos.blobs, stage);
      return results.includes('antre') ? ('antre' as const) : ('terkirim' as const);
    },
    onSuccess: photos.clear,
  });
  if (photos.room <= 0) return null;
  return (
    <details>
      <summary>Tambah foto saat {STAGE[stage].word}</summary>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          send.mutate();
        }}
      >
        <PhotoPicker photos={photos} stage={stage} />
        <Outcome command={send} success="Foto bukti tersimpan." />
        <button type="submit" disabled={photos.blobs.length === 0 || photos.busy || send.isPending}>
          {send.isPending ? 'Mengirim…' : 'Kirim foto'}
        </button>
      </form>
    </details>
  );
}
