/** Panjang potongan hash di kode penutup: 64 bit, cukup pendek untuk dicatat tangan. */
export const SEAL_HEX = 16;

/** Kode penutup jejak audit untuk dicatat di luar sistem, misalnya "1234-ab12 cd34 ef56 7890". */
export const sealOf = (id: number, hash: string) =>
  `${id}-${(hash.slice(0, SEAL_HEX).match(/.{4}/g) ?? []).join(' ')}`;
