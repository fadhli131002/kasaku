import { GoogleGenAI, Type } from '@google/genai';
import { config } from '../config.js';
import { AppError } from './errors.js';

export interface ReceiptItemExtracted {
  name: string;
  quantity: number;
  price: number;
}

export interface ReceiptExtractionResult {
  document_type: 'expense_receipt' | 'income_proof' | 'unknown';
  merchant: string;
  date: string;
  total: number;
  items: ReceiptItemExtracted[];
  payment_method: string;
  suggested_category: string;
  confidence: number;
  field_confidence: {
    document_type: number;
    merchant: number;
    date: number;
    total: number;
    suggested_category: number;
  };
}

let cachedClient: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  if (!config.GEMINI_API_KEY) {
    throw new AppError(
      503,
      'VISION_NOT_CONFIGURED',
      'Kunci API pemindai struk belum dikonfigurasi di server.'
    );
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({ apiKey: config.GEMINI_API_KEY });
  }
  return cachedClient;
}

export async function extractReceiptWithGemini(params: {
  imageBuffer: Buffer;
  mimeType: string;
  expenseCategories: string[];
  incomeCategories: string[];
  todayWib: string;
}): Promise<ReceiptExtractionResult> {
  const ai = getClient();

  const prompt = [
    'Anda adalah sistem ekstraksi dokumen keuangan Indonesia (mata uang Rupiah).',
    'Analisis gambar berikut dan kembalikan JSON sesuai skema.',
    'Aturan:',
    '- document_type: "expense_receipt" untuk struk belanja/tagihan/bukti bayar keluar; "income_proof" untuk bukti transfer masuk, slip gaji, atau nota penjualan; "unknown" jika tidak jelas.',
    '- total: bilangan bulat Rupiah tanpa titik/koma (contoh: 45500). Jika tidak terbaca, isi 0.',
    `- date: format YYYY-MM-DD. Jika tahun tidak tercantum gunakan tahun dari hari ini (${params.todayWib}). Jika tanggal tidak terbaca, isi string kosong "".`,
    '- merchant: nama toko, pengirim, atau pihak terkait. Singkat dan jelas.',
    '- items: daftar item yang terbaca (nama, quantity, price bulat Rupiah). Kosongkan array jika bukan struk rincian.',
    '- payment_method: metode pembayaran jika terlihat (contoh: Tunai, QRIS, Debit BCA, Transfer, GoPay), atau "".',
    `- suggested_category: pilih SATU nama kategori paling sesuai dari daftar Pengeluaran [${params.expenseCategories.join(', ')}] untuk expense_receipt, atau dari daftar Pemasukan [${params.incomeCategories.join(', ')}] untuk income_proof.`,
    '- confidence dan field_confidence: angka 0.0 sampai 1.0 berdasarkan kejelasan gambar dan kepastian pembacaan.',
  ].join('\n');

  try {
    const response = await ai.models.generateContent({
      model: config.VISION_MODEL,
      contents: [
        {
          role: 'user',
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType: params.mimeType,
                data: params.imageBuffer.toString('base64'),
              },
            },
          ],
        },
      ],
      config: {
        temperature: 0.1,
        responseMimeType: 'application/json',
        responseJsonSchema: {
          type: Type.OBJECT,
          properties: {
            document_type: {
              type: Type.STRING,
              enum: ['expense_receipt', 'income_proof', 'unknown'],
            },
            merchant: { type: Type.STRING },
            date: { type: Type.STRING },
            total: { type: Type.INTEGER },
            items: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  quantity: { type: Type.NUMBER },
                  price: { type: Type.INTEGER },
                },
                required: ['name', 'quantity', 'price'],
              },
            },
            payment_method: { type: Type.STRING },
            suggested_category: { type: Type.STRING },
            confidence: { type: Type.NUMBER },
            field_confidence: {
              type: Type.OBJECT,
              properties: {
                document_type: { type: Type.NUMBER },
                merchant: { type: Type.NUMBER },
                date: { type: Type.NUMBER },
                total: { type: Type.NUMBER },
                suggested_category: { type: Type.NUMBER },
              },
              required: ['document_type', 'merchant', 'date', 'total', 'suggested_category'],
            },
          },
          required: [
            'document_type',
            'merchant',
            'date',
            'total',
            'items',
            'payment_method',
            'suggested_category',
            'confidence',
            'field_confidence',
          ],
        },
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      throw new Error('Model tidak mengembalikan hasil JSON.');
    }

    const parsed = JSON.parse(rawText) as ReceiptExtractionResult;

    // Normalize values defensively
    const safeType =
      parsed.document_type === 'expense_receipt' ||
      parsed.document_type === 'income_proof' ||
      parsed.document_type === 'unknown'
        ? parsed.document_type
        : 'unknown';

    const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(parsed.date || '') ? parsed.date : '';
    const safeTotal = Math.max(0, Math.round(Number(parsed.total) || 0));
    const clampConf = (v: unknown) => {
      const n = Number(v);
      if (Number.isNaN(n)) return 0.5;
      return Math.min(1, Math.max(0, n));
    };

    return {
      document_type: safeType,
      merchant: String(parsed.merchant || '').trim().slice(0, 120),
      date: safeDate,
      total: safeTotal,
      items: Array.isArray(parsed.items)
        ? parsed.items.slice(0, 50).map((it) => ({
            name: String(it?.name || '').trim().slice(0, 120),
            quantity: Math.max(1, Number(it?.quantity) || 1),
            price: Math.max(0, Math.round(Number(it?.price) || 0)),
          }))
        : [],
      payment_method: String(parsed.payment_method || '').trim().slice(0, 60),
      suggested_category: String(parsed.suggested_category || '').trim().slice(0, 60),
      confidence: clampConf(parsed.confidence),
      field_confidence: {
        document_type: clampConf(parsed.field_confidence?.document_type ?? parsed.confidence),
        merchant: clampConf(parsed.field_confidence?.merchant ?? parsed.confidence),
        date: clampConf(parsed.field_confidence?.date ?? (safeDate ? parsed.confidence : 0.2)),
        total: clampConf(parsed.field_confidence?.total ?? (safeTotal > 0 ? parsed.confidence : 0.2)),
        suggested_category: clampConf(
          parsed.field_confidence?.suggested_category ?? parsed.confidence
        ),
      },
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    const msg = err instanceof Error ? err.message : 'Gagal menghubungi layanan Vision API.';
    throw new AppError(
      502,
      'VISION_API_ERROR',
      `Pemindaian struk gagal diproses. Anda dapat mencoba ulang atau mencatat manual. (${msg.slice(0, 140)})`
    );
  }
}
