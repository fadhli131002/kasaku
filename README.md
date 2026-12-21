# Kasaku

Aplikasi **Progressive Web App (PWA)** pengelola keuangan pribadi di lingkungan keluarga dengan isolasi data per akun, antarmuka **Liquid Glass Obsidian**, dukungan *offline-first*, pindai struk berbasis AI (Gemini Vision), dan laporan bulanan PDF eksekutif.

## Fitur Utama

- **Multi-Akun Keluarga Terisolasi**: Pembuatan akun & reset sandi oleh Admin Keluarga dengan data keuangan yang sepenuhnya pribadi per anggota.
- **Dompet & Penyesuaian Saldo**: Kelola dompet Tunai, Rekening Bank, Dompet Digital, hingga Lainnya, lengkap dengan transfer antar-dompet dan koreksi saldo tanpa mengganggu statistik arus kas.
- **Pencatatan Cepat & Offline Queue**: Input transaksi cepat dengan papan angka khusus, template 1 ketukan, saran kategori otomatis, serta antrean IndexedDB yang tersinkronisasi otomatis saat koneksi kembali.
- **Pindai Struk AI (Gemini Vision)**: Ekstraksi nominal, tanggal, nama toko, daftar item, dan rekomendasi kategori otomatis dari foto struk.
- **Anggaran Bulanan**: Batas total dan per kategori dengan indikator peringatan dan pelampauan sesuai tanggal mulai periode pilihan pengguna (`1–28`).
- **Target Keuangan & Simulasi KPR**: Pelacakan Dana Darurat, Tabungan Umum, dan Pembelian Rumah lengkap dengan kalkulator cicilan KPR.
- **Utang & Piutang**: Pencatatan cicilan utang dan piutang yang terhubung opsional ke dompet dan berstatus otomatis lunas.
- **Transaksi Berulang & Notifikasi**: Penjadwalan otomatis (harian, mingguan, bulanan, tahunan) + pengingat in-app & Web Push (VAPID).
- **Laporan Bulanan & Skor Kesehatan Keuangan**: Grafik tren 6 bulan, komposisi kategori, skor kesehatan deterministik (4 indikator), ekspor **CSV**, **Excel (XLSX)**, dan **PDF eksekutif A4** (font Montserrat).
- **Keamanan & Privasi**: Sesi cookie terenkripsi, hash sandi Argon2id, serta kunci PIN lokal opsional di perangkat.

## Tech Stack

- **Frontend (`apps/web`)**: React 19, TypeScript, Vite, Tailwind CSS v4, TanStack Query, Motion, Recharts, `vite-plugin-pwa`, IndexedDB (`idb`), Montserrat (`@fontsource/montserrat`).
- **Backend (`apps/api`)**: Node.js 24, TypeScript, Fastify 5, Prisma 6, PostgreSQL 16, Zod, Argon2id, `@google/genai`, `pdfkit`, `exceljs`, `web-push`.

## Menjalankan Secara Lokal

1. **Jalankan PostgreSQL via Docker**:
   ```bash
   docker compose up -d
   ```

2. **Siapkan environment backend**:
   Salin `apps/api/.env.example` menjadi `apps/api/.env` lalu isi `DATABASE_URL`, `SESSION_SECRET`, `GEMINI_API_KEY`, serta kunci VAPID (opsional).

3. **Install dependensi & sinkronisasi database**:
   ```bash
   npm install
   npm --workspace=apps/api run db:push
   npm --workspace=apps/api run db:seed
   ```

4. **Jalankan server pengembangan**:
   ```bash
   npm run dev:api   # http://localhost:4000
   npm run dev:web   # http://localhost:5173
   ```

5. **Jalankan test & build produksi**:
   ```bash
   npm run test
   npm run build
   ```
