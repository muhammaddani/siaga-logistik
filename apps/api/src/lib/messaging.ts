import type { Config } from '../config.ts';

export interface OutgoingMessage {
  title: string;
  body: string;
  /** Alamat lengkap halaman terkait di aplikasi. */
  link: string;
}

/** Galat dari penyedia. `status` 0 berarti tidak tersambung; dipakai untuk memutuskan coba ulang. */
export class MessageError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Kirim satu kabar ke satu nomor (bentuk internasional tanpa plus). */
export type Messenger = (to: string, message: OutgoingMessage) => Promise<void>;

const TIMEOUT_MS = 10_000;
/** Satu SMS 160 karakter; tiga potong masih wajar untuk kabar penting. */
const SMS_LIMIT = 300;

async function post(url: string, init: RequestInit) {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      method: 'POST',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new MessageError(0, 'Penyedia pesan tidak terjangkau');
  }
  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).slice(0, 200);
    throw new MessageError(
      response.status,
      `Penyedia pesan menjawab ${response.status}: ${detail}`,
    );
  }
}

/**
 * Saluran cadangan untuk petugas yang HP-nya belum menerima notifikasi aplikasi. Mengembalikan
 * undefined bila tidak diatur.
 *
 * - WhatsApp Cloud API resmi (Meta). Kabar dari bisnis wajib memakai templat yang sudah disetujui
 *   Meta, dengan dua isian: {{1}} judul dan {{2}} isi beserta tautan.
 * - SMS lewat API bergaya Twilio (`/Accounts/{SID}/Messages.json`), yang juga ditiru banyak
 *   penyedia lain; alamatnya bisa diganti dengan SMS_API_URL.
 */
export function createMessenger(config: Config['messaging']): Messenger | undefined {
  if (config.channel === 'WHATSAPP') {
    const { apiUrl, token, phoneNumberId, template, language } = config.whatsapp;
    return (to, m) =>
      post(`${apiUrl}/${phoneNumberId}/messages`, {
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to,
          type: 'template',
          template: {
            name: template,
            language: { code: language },
            components: [
              {
                type: 'body',
                parameters: [
                  { type: 'text', text: m.title },
                  // Isian templat WhatsApp tidak boleh berisi baris baru.
                  { type: 'text', text: `${m.body} ${m.link}`.replace(/\s+/g, ' ') },
                ],
              },
            ],
          },
        }),
      });
  }
  if (config.channel === 'SMS') {
    const { apiUrl, accountSid, authToken, from } = config.sms;
    const auth = Buffer.from(`${accountSid}:${authToken}`).toString('base64');
    return (to, m) => {
      const head = `${m.title}: `;
      const tail = ` ${m.link}`;
      const room = SMS_LIMIT - head.length - tail.length;
      const body = m.body.length > room ? `${m.body.slice(0, room - 1)}…` : m.body;
      return post(`${apiUrl}/Accounts/${encodeURIComponent(accountSid)}/Messages.json`, {
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ To: `+${to}`, From: from, Body: `${head}${body}${tail}` }),
      });
    };
  }
  return undefined;
}
