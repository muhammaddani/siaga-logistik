export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const unauthorized = (message = 'Silakan masuk terlebih dahulu') =>
  new AppError(401, 'BELUM_MASUK', message);
export const forbidden = (message = 'Anda tidak berwenang melakukan ini') =>
  new AppError(403, 'DILARANG', message);
export const notFound = (what: string) =>
  new AppError(404, 'TIDAK_DITEMUKAN', `${what} tidak ditemukan`);
export const conflict = (message: string) => new AppError(409, 'KONFLIK', message);
export const tooMany = () =>
  new AppError(429, 'TERLALU_SERING', 'Terlalu banyak percobaan. Coba lagi sebentar.');
export const invalid = (message: string) => new AppError(422, 'TIDAK_VALID', message);
