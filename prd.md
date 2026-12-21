PRD — Aplikasi Keuangan Keluarga (PWA)
Versi 1.0 · 21 Desember 2026 · Dokumen ini disusun sebagai acuan implementasi untuk AI coding.
1. Ringkasan Produk
Aplikasi web progresif (PWA) untuk mengelola keuangan bulanan secara pribadi di lingkungan keluarga. Setiap anggota memiliki akun dan dompet pribadi yang datanya terpisah. Aplikasi mencakup pencatatan pemasukan dan pengeluaran, anggaran, target keuangan (tabungan dan pembelian rumah), utang-piutang, laporan bulanan, analisis kesehatan keuangan, serta pemindaian struk otomatis melalui API model vision.
Nama kerja produk: Keuangan Keluarga. Seluruh antarmuka berbahasa Indonesia.
2. Tujuan dan Metrik Keberhasilan
Tujuan
• Mencatat transaksi harian dengan usaha minimal (kurang dari 10 detik per transaksi manual).
• Memberi gambaran jelas kondisi keuangan bulanan dan progres menuju target.
• Menjaga privasi: data tiap anggota tidak dapat dilihat anggota lain.
• Dapat dipasang di layar utama ponsel dan tetap berguna saat koneksi buruk.
Metrik
• Waktu pencatatan transaksi manual: median di bawah 10 detik.
• Pindai Struk: minimal 85% struk terbaca dengan total yang benar tanpa koreksi.
• Anggota aktif mencatat minimal 15 hari dalam sebulan.
• Waktu muat awal di jaringan 4G: di bawah 2,5 detik (LCP).
• Skor Lighthouse PWA: lulus semua kriteria installable.
3. Pengguna dan Peran
Pengguna adalah anggota satu keluarga (perkiraan 2 sampai 6 orang).
• Admin Keluarga: membuat, menonaktifkan, dan mengatur ulang kata sandi akun anggota. Admin tidak memiliki akses ke data keuangan anggota lain.
• Anggota: mengelola seluruh data keuangan miliknya sendiri.
Admin Keluarga juga merupakan Anggota dengan data pribadinya sendiri.
4. Ruang Lingkup
MVP (Fase 1)
• Autentikasi, pengelolaan akun, kunci aplikasi (PIN)
• Dompet, Transaksi, Kategori
• Input Cepat dan Pindai Struk
• Anggaran
• Target Keuangan (Tabungan dan Rumah)
• Utang dan Piutang
• Laporan Bulanan
• Kesehatan Keuangan
• Mode offline untuk pencatatan transaksi, dan ekspor CSV Laporan Bulanan
Fase 2
• Transaksi Berulang
• Pengingat dan notifikasi push
• Ekspor seluruh transaksi (CSV, XLSX) dan cadangan data
• Transfer antar dompet
• Laporan PDF
Di luar lingkup
• Sinkronisasi otomatis mutasi bank
• Dompet bersama dan Rekap Gabungan Keluarga (struktur data disiapkan sejak awal, fiturnya belum dikerjakan)
• Aplikasi native iOS/Android
• Multi mata uang (hanya Rupiah)
5. Prinsip Produk dan Penamaan
• Gunakan istilah keuangan baku yang lazim di Indonesia. Hindari nama fitur bermerek berlebihan, kata sifat promosi, dan emoji dekoratif pada label antarmuka.
• Teks antarmuka singkat, netral, dan informatif. Pesan galat menjelaskan masalah dan langkah perbaikan.
• Penamaan modul yang digunakan di seluruh produk dan kode:
    ◦ Beranda
    ◦ Transaksi
    ◦ Dompet
    ◦ Anggaran
    ◦ Target Keuangan
    ◦ Utang & Piutang
    ◦ Laporan Bulanan
    ◦ Kesehatan Keuangan
    ◦ Pindai Struk
    ◦ Pengaturan
• Nama variabel, tabel, dan endpoint dalam bahasa Inggris yang konvensional (transactions, wallets, budgets, goals, debts, receipts).
6. Persyaratan Fungsional
6.1 Autentikasi dan Akun
• FR-AUTH-01: Login dengan nama pengguna dan kata sandi. Kata sandi di-hash dengan Argon2id.
• FR-AUTH-02: Sesi menggunakan cookie httpOnly, Secure, SameSite=Lax, masa berlaku 30 hari dengan perpanjangan otomatis saat aktif.
• FR-AUTH-03: Akun hanya dibuat oleh Admin Keluarga. Tidak ada pendaftaran publik. Akun Admin Keluarga pertama dibuat lewat skrip seed atau environment variable saat inisialisasi, dengan kata sandi sementara yang wajib diganti saat login pertama.
• FR-AUTH-04: Admin dapat menonaktifkan akun dan mengatur ulang kata sandi sementara. Pengguna wajib mengganti kata sandi sementara saat login pertama.
• FR-AUTH-05: Kunci Aplikasi opsional berupa PIN 6 digit (disimpan sebagai hash di perangkat) yang diminta saat aplikasi dibuka kembali setelah 1 menit tidak aktif. Dukungan biometrik melalui WebAuthn bersifat opsional. Jika PIN terlupa, tombol Keluar & Login Ulang menghapus PIN lokal dan pengguna login kembali dengan kata sandi akun. PIN hanya berfungsi sebagai kunci tampilan di perangkat, bukan pengganti kata sandi.
• FR-AUTH-06: Pembatasan percobaan login (rate limiting) dan penguncian sementara setelah 5 kegagalan beruntun.
6.2 Dompet
• FR-WAL-01: Pengguna dapat membuat beberapa dompet dengan jenis: Tunai, Rekening Bank, Dompet Digital, Lainnya.
• FR-WAL-02: Setiap dompet memiliki nama, saldo awal, status aktif/arsip, dan penanda Likuid (default aktif untuk Tunai, Rekening Bank, dan Dompet Digital; nonaktif untuk Lainnya) yang dapat diubah pengguna.
• FR-WAL-03: Saldo dompet dihitung dari saldo awal ditambah seluruh transaksi terkait. Saldo tidak disimpan sebagai angka mandiri yang dapat diubah langsung.
• FR-WAL-04: Fitur Penyesuaian Saldo membuat transaksi koreksi otomatis dengan kategori khusus, yang dikecualikan dari total Pemasukan dan Pengeluaran pada Laporan Bulanan dan Anggaran.
• FR-WAL-05: Total Saldo di Beranda menjumlahkan dompet aktif milik pengguna.
6.3 Transaksi
• FR-TRX-01: Jenis transaksi: Pemasukan, Pengeluaran, Transfer (Fase 2).
• FR-TRX-02: Atribut: nominal (bilangan bulat Rupiah), tanggal, dompet, kategori, catatan, lampiran struk opsional.
• FR-TRX-03: Kategori bawaan Pengeluaran: Makanan & Minuman, Belanja Rumah Tangga, Transportasi, Tagihan & Utilitas, Kesehatan, Pendidikan, Hiburan, Cicilan, Donasi & Sosial, Lainnya. Kategori bawaan Pemasukan: Gaji, Usaha, Bonus, Investasi, Hadiah, Lainnya. Pengguna dapat menambah, mengubah, dan mengarsipkan kategori.
• FR-TRX-04: Daftar transaksi dikelompokkan per tanggal, dapat difilter berdasarkan rentang tanggal, dompet, kategori, jenis, dan dicari berdasarkan catatan.
• FR-TRX-05: Transaksi dapat diubah dan dihapus. Penghapusan bersifat soft delete dengan opsi urungkan selama 10 detik.
• FR-TRX-06: Format angka mengikuti lokal id-ID (contoh: Rp 1.250.000).
6.4 Input Cepat
• FR-QCK-01: Tombol tambah selalu tersedia di bilah navigasi bawah dan membuka sheet Tambah Transaksi.
• FR-QCK-02: Urutan input: nominal (papan angka khusus ditampilkan terlebih dahulu), kategori, lalu Simpan. Tanggal default hari ini, dompet default dompet yang terakhir digunakan.
• FR-QCK-03: Kategori ditampilkan sebagai chip, diurutkan berdasarkan frekuensi pemakaian pengguna.
• FR-QCK-04: Saran kategori otomatis dari catatan berdasarkan riwayat pengguna (pencocokan kata kunci sederhana, tanpa model eksternal).
• FR-QCK-05: Template Transaksi: pengguna dapat menyimpan transaksi yang sering dicatat dan menambahkannya dengan satu ketukan.
• FR-QCK-06: App Shortcuts pada manifest PWA: “Catat Pengeluaran”, “Catat Pemasukan”, “Pindai Struk”.
• FR-QCK-07: Setelah menyimpan, sheet menutup dan muncul konfirmasi singkat dengan opsi Urungkan.
6.5 Pindai Struk
• FR-RCP-01: Pengguna mengambil foto struk melalui kamera atau memilih dari galeri. Gambar dikompres di sisi klien (maksimal sisi terpanjang 1600 px, JPEG kualitas 0,8) sebelum diunggah.
• FR-RCP-02: Backend mengirim gambar ke API model vision dan meminta keluaran JSON terstruktur dengan skema tetap: document_type (expense_receipt, income_proof, unknown), merchant, date, total, items[] (nama, jumlah, harga), payment_method, suggested_category, confidence.
• FR-RCP-03: Kunci API hanya disimpan di server (environment variable). Tidak pernah dikirim ke klien. Nama model dikonfigurasi melalui environment variable VISION_MODEL.
• FR-RCP-04: Hasil ditampilkan pada layar Tinjau Hasil Pindai dengan seluruh kolom dapat disunting. Transaksi baru dibuat hanya setelah pengguna menekan Simpan.
• FR-RCP-05: document_type = expense_receipt mengarah ke Pengeluaran. income_proof (bukti transfer masuk, slip gaji, nota penjualan) mengarah ke Pemasukan. unknown meminta pengguna memilih jenis secara manual.
• FR-RCP-06: Bidang dengan keyakinan rendah ditandai agar pengguna memeriksanya.
• FR-RCP-07: Foto asli disimpan di penyimpanan server, terkait dengan transaksi, dan dapat dilihat dari detail transaksi. Pengguna dapat menghapus foto tanpa menghapus transaksi.
• FR-RCP-08: Jika pemindaian gagal atau offline, foto masuk antrean dengan status “Menunggu Pemrosesan” dan diproses saat koneksi kembali. Pengguna dapat memilih input manual sebagai gantinya.
• FR-RCP-09: Pembatasan penggunaan: maksimal 30 pemindaian per pengguna per hari (dapat dikonfigurasi) untuk mengendalikan biaya.
• FR-RCP-10: Deteksi duplikat: peringatkan jika ada transaksi dengan tanggal, total, dan nama toko yang sama.
6.6 Anggaran
• FR-BUD-01: Pengguna menetapkan batas bulanan per kategori pengeluaran, dan opsional batas total bulanan.
• FR-BUD-02: Tampilkan realisasi, sisa, dan persentase pemakaian per kategori dengan indikator progres.
• FR-BUD-03: Status: Aman (di bawah 80%), Perhatian (80 sampai 99%), Terlampaui (100% atau lebih). Ambang dapat diubah.
• FR-BUD-04: Opsi menyalin anggaran bulan sebelumnya saat bulan baru dimulai.
6.7 Target Keuangan
Jenis target: Tabungan Umum, Dana Darurat, Pembelian Rumah.
• FR-GOL-01: Atribut: nama, nominal target, tanggal target, nominal terkumpul, dompet sumber opsional.
• FR-GOL-02: Setoran ke target dicatat sebagai kontribusi dengan tanggal dan nominal. Kontribusi mengurangi saldo dompet sumber, tetapi tidak dihitung sebagai pengeluaran pada Anggaran dan tidak mengurangi Rasio Tabungan. Beranda menampilkan Dana di Target Keuangan agar total dana pengguna tidak terlihat berkurang.
• FR-GOL-03: Tampilkan progres (persentase), sisa nominal, sisa bulan, dan kebutuhan setoran per bulan: (target − terkumpul) ÷ sisa bulan.
• FR-GOL-04: Proyeksi tanggal tercapai berdasarkan rata-rata setoran tiga bulan terakhir.
• FR-GOL-05: Khusus Pembelian Rumah, tersedia Simulasi KPR dengan masukan harga rumah, persentase uang muka, tenor (tahun), dan suku bunga per tahun. Keluaran: nominal uang muka, pokok pinjaman, cicilan bulanan (rumus anuitas M = P × r ÷ (1 − (1 + r)^−n), r = bunga bulanan, n = jumlah bulan), total bunga, dan perbandingan cicilan terhadap pemasukan bulanan rata-rata pengguna.
• FR-GOL-06: Target dapat dijeda, diselesaikan, atau diarsipkan.
6.8 Utang dan Piutang
• FR-DBT-01: Dua jenis catatan: Utang (kewajiban pengguna) dan Piutang (tagihan pengguna kepada pihak lain).
• FR-DBT-02: Atribut: nama pihak, nominal pokok, tanggal mulai, tanggal jatuh tempo, cicilan bulanan opsional, bunga opsional (hanya sebagai informasi, tanpa perhitungan bunga otomatis), catatan, status (Aktif, Lunas).
• FR-DBT-03: Pembayaran dicatat sebagai riwayat pembayaran dan mengurangi sisa. Status berubah menjadi Lunas otomatis saat sisa nol.
• FR-DBT-04: Pembayaran dapat dihubungkan dengan transaksi pada dompet (pengeluaran untuk utang, pemasukan untuk piutang) dengan satu opsi centang saat mencatat.
• FR-DBT-05: Ringkasan: total utang aktif, total piutang aktif, jatuh tempo 30 hari ke depan, dan yang terlambat.
6.9 Laporan Bulanan
• FR-RPT-01: Pemilih bulan dengan navigasi bulan sebelumnya dan berikutnya.
• FR-RPT-02: Isi laporan: total pemasukan, total pengeluaran, selisih bersih, rasio tabungan, pengeluaran per kategori, perbandingan dengan bulan sebelumnya (nominal dan persentase), lima transaksi terbesar, realisasi anggaran, progres Target Keuangan, dan mutasi Utang & Piutang pada bulan tersebut.
• FR-RPT-03: Grafik: batang pemasukan vs pengeluaran enam bulan terakhir, donat komposisi pengeluaran per kategori, garis tren saldo harian.
• FR-RPT-04: Ekspor Laporan Bulanan ke CSV (Fase 1B) dan PDF (Fase 2).
6.10 Kesehatan Keuangan
Halaman ini menampilkan Skor Kesehatan Keuangan 0 sampai 100 dan indikator pendukungnya. Seluruh angka bersifat informatif dan bukan nasihat keuangan.
• Rasio Tabungan = (pemasukan − pengeluaran) ÷ pemasukan. Sehat jika 20% atau lebih.
• Dana Darurat (bulan) = (saldo dompet likuid + dana terkumpul pada target bertipe Dana Darurat) ÷ rata-rata pengeluaran bulanan tiga bulan terakhir. Sehat jika 6 bulan atau lebih, cukup jika 3 sampai 6 bulan.
• Rasio Cicilan Utang = total cicilan utang bulanan ÷ pemasukan bulanan. Sehat jika di bawah 30%.
• Kepatuhan Anggaran = persentase kategori beranggaran yang tidak terlampaui.
Bobot skor: Rasio Tabungan 30, Dana Darurat 30, Rasio Cicilan Utang 25, Kepatuhan Anggaran 15. Setiap indikator dipetakan linear ke 0–100 antara ambang kurang dan ambang sehat, lalu dijumlahkan berbobot. Ambang dan bobot disimpan sebagai konstanta konfigurasi.
• FR-HLT-01: Tampilkan skor, label (di bawah 50 Kurang, 50–69 Cukup, 70–84 Baik, 85–100 Sangat Baik; disimpan sebagai konstanta konfigurasi), dan tren skor enam bulan terakhir.
• FR-HLT-02: Setiap indikator menampilkan nilai, ambang, status, dan penjelasan satu kalimat cara menghitungnya.
• FR-HLT-03: Rekomendasi berbasis aturan (rule-based), misalnya “Rasio cicilan utang 38%, di atas batas 30%”. Tidak menggunakan teks generik.
• FR-HLT-04: Jika data kurang dari satu bulan, tampilkan status “Data belum cukup” tanpa skor.
6.11 Transaksi Berulang (Fase 2)
• FR-REC-01: Aturan pengulangan: harian, mingguan, bulanan, tahunan, dengan tanggal mulai dan akhir opsional.
• FR-REC-02: Job terjadwal di server membuat transaksi pada tanggal jatuh tempo. Pengguna dapat meninjau dan mengubah transaksi yang dihasilkan.
• FR-REC-03: Untuk tanggal yang tidak ada pada suatu bulan (misal 31), gunakan hari terakhir bulan tersebut.
6.12 Pengingat dan Notifikasi (Fase 2)
• FR-NTF-01: Pengingat untuk jatuh tempo Utang & Piutang, batas Anggaran, dan target setoran bulanan.
• FR-NTF-02: Notifikasi push melalui Web Push (VAPID). Pada iOS, notifikasi push hanya tersedia setelah aplikasi dipasang ke layar utama (iOS 16.4 ke atas).
• FR-NTF-03: Pusat Notifikasi di dalam aplikasi sebagai cadangan.
6.13 Ekspor dan Cadangan (Fase 2)
• FR-EXP-01: Ekspor seluruh transaksi pengguna ke CSV dan XLSX.
• FR-EXP-02: Cadangan basis data terjadwal harian di server (lihat bagian 9.5).
6.14 Pengaturan
• Profil, ganti kata sandi, Kunci Aplikasi, tema (Terang, Gelap, Ikuti Sistem), pengelolaan Kategori, pengelolaan Dompet, pengelolaan Template Transaksi, awal periode bulanan (default tanggal 1, dapat diubah ke tanggal 1 sampai 28, misalnya tanggal gajian; periode dinamai menurut bulan tanggal mulainya, sehingga dengan awal periode tanggal 25 periode Mei berjalan 25 Mei sampai 24 Juni, dan aturan ini berlaku seragam pada Beranda, Anggaran, Laporan Bulanan, dan Kesehatan Keuangan), dan keluar.
7. Navigasi dan Layar
Bilah navigasi bawah (tab bar) dengan lima posisi: Beranda, Transaksi, tombol tambah di tengah, Laporan, Lainnya.
• Beranda: Total Saldo, ringkasan bulan berjalan (pemasukan, pengeluaran, selisih), status Anggaran, progres Target Keuangan utama, Skor Kesehatan Keuangan ringkas, lima transaksi terakhir.
• Transaksi: daftar, pencarian, filter, detail transaksi.
• Tambah Transaksi: sheet input cepat, tombol Pindai Struk, Template Transaksi.
• Laporan: Laporan Bulanan dan Kesehatan Keuangan (segmen kontrol dua tab).
• Lainnya: Dompet, Anggaran, Target Keuangan, Utang & Piutang, Kategori, Pengaturan.
Pada layar lebar (tablet dan desktop), tab bar berubah menjadi sidebar di sisi kiri.
8. Desain Antarmuka
Gaya visual mengikuti bahasa desain Apple: bersih, banyak ruang kosong, hierarki tipografi jelas, material translusen dengan efek blur.
Tipografi
• Font stack: -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "SF Pro Rounded", system-ui, "Inter", sans-serif.
• Catatan lisensi: font San Francisco hanya boleh digunakan pada platform Apple dan tidak boleh didistribusikan melalui web font. Pada iOS dan macOS, font akan tampil otomatis melalui -apple-system. Pada Android dan Windows, aplikasi menggunakan Inter (di-host sendiri) sebagai pengganti yang paling mendekati. Jangan menyertakan berkas font SF pada repositori atau server.
• Skala tipografi: Large Title 34, Title 22, Headline 17 semibold, Body 17, Subhead 15, Footnote 13, Caption 12. Angka nominal menggunakan font-variant-numeric: tabular-nums.
Material dan blur
• Bilah navigasi atas, tab bar bawah, sheet, dan kartu melayang memakai backdrop-filter: blur(20px) saturate(180%) dengan latar translusen (terang: putih 70%, gelap: abu tua 60%), disertai -webkit-backdrop-filter untuk Safari.
• Garis pemisah tipis 0,5 px dengan opasitas rendah. Bayangan lembut dan berlapis, tidak pekat.
• Sediakan fallback latar solid untuk peramban tanpa dukungan backdrop-filter dan untuk preferensi prefers-reduced-transparency.
Warna dan bentuk
• Warna aksen tunggal berupa biru sistem. Warna semantik: hijau untuk pemasukan, merah untuk pengeluaran, oranye untuk peringatan. Tema terang dan gelap lengkap, mengikuti prefers-color-scheme.
• Radius sudut besar dan konsisten (kartu 16 hingga 20 px, sheet 24 px, kontrol 12 px).
Interaksi
• Sheet modal naik dari bawah dengan gestur geser untuk menutup. Judul besar yang mengecil saat menggulir (collapsing large title).
• Area sentuh minimal 44 × 44 px. Dukungan env(safe-area-inset-*) untuk area aman perangkat.
• Animasi berdurasi 200 sampai 350 ms dengan kurva ease-out. Hormati prefers-reduced-motion.
• Ikon bergaya SF Symbols menggunakan pustaka ikon garis tipis serupa (misalnya Lucide) karena SF Symbols tidak dapat dipakai di web.
• Grafik minimalis: tanpa garis grid berlebihan, label langsung pada data, warna konsisten dengan skema semantik.
Aksesibilitas
• Kontras teks minimal WCAG AA pada seluruh material translusen. Label ARIA pada kontrol ikon. Seluruh fungsi dapat dioperasikan dengan pembaca layar dan dukungan Dynamic Type melalui satuan rem.
9. Arsitektur dan Spesifikasi Teknis
9.1 Teknologi yang Direkomendasikan
• Frontend: React + TypeScript + Vite, Tailwind CSS, TanStack Query, vite-plugin-pwa (Workbox), Recharts untuk grafik, idb untuk IndexedDB.
• Backend: Node.js + TypeScript (Fastify), Prisma ORM, validasi skema dengan Zod.
• Basis data: PostgreSQL.
• Server: VPS Niagahoster dengan Nginx sebagai reverse proxy, HTTPS Let’s Encrypt (wajib untuk PWA), proses dijalankan dengan PM2 atau Docker Compose.
• Pemindaian struk: API model vision dari sisi server.
Stack dapat disesuaikan selama persyaratan fungsional terpenuhi. Spesifikasi VPS perlu dicek terhadap kebutuhan RAM minimal 2 GB.
9.2 Model Data (ringkas)
Seluruh nominal disimpan sebagai BIGINT dalam Rupiah (tanpa desimal). Semua tabel milik pengguna memiliki user_id dan seluruh kueri wajib difilter berdasarkan pengguna yang sedang login.
• users: id, household_id, username, password_hash, display_name, role (admin | member), is_active, must_change_password, period_start_day, created_at. Tabel households (id, name) menaungi seluruh pengguna satu keluarga dan disiapkan untuk Rekap Gabungan Keluarga di kemudian hari.
• wallets: id, user_id, name, type, opening_balance, is_liquid, is_archived.
• categories: id, user_id, name, kind (income | expense), is_archived, sort_order.
• transactions: id, user_id, wallet_id, category_id, kind, amount, occurred_on, note, receipt_id, recurring_rule_id, debt_payment_id, goal_contribution_id, deleted_at, created_at, updated_at.
• receipts: id, user_id, file_path, status (pending, processed, failed), extracted_json, confidence, created_at.
• budgets: id, user_id, category_id (nullable untuk total), month, amount.
• goals: id, user_id, type, name, target_amount, target_date, status, mortgage_params (JSON, opsional).
• goal_contributions: id, goal_id, amount, contributed_on.
• debts: id, user_id, direction (payable | receivable), counterparty, principal, start_date, due_date, monthly_installment, interest_rate, status, note.
• debt_payments: id, debt_id, amount, paid_on.
• recurring_rules: id, user_id, template (JSON), frequency, next_run_on, end_on.
• notifications dan push_subscriptions: sesuai kebutuhan Fase 2.
• audit_logs: id, user_id, action, entity, entity_id, created_at (untuk tindakan Admin dan perubahan sensitif).
9.3 Antarmuka API (REST, awalan /api/v1)
• /auth/login, /auth/logout, /auth/me, /auth/change-password
• /admin/users (khusus admin: buat, nonaktifkan, atur ulang kata sandi)
• /wallets, /categories, /transactions (CRUD, filter, paginasi kursor)
• /receipts (unggah, status, hasil), /receipts/:id/confirm
• /budgets, /goals, /goals/:id/contributions, /goals/mortgage-simulation
• /debts, /debts/:id/payments
• /reports/monthly?month=YYYY-MM, /reports/financial-health
• /exports/transactions (CSV, XLSX)
Setiap respons galat memakai format seragam: { "error": { "code": "...", "message": "..." } }.
9.4 Perilaku PWA dan Offline
• Manifest lengkap (nama, ikon 192 dan 512 px termasuk maskable, display: standalone, warna tema, App Shortcuts).
• Service worker: precache app shell, strategi stale-while-revalidate untuk data baca, jaringan-dahulu untuk autentikasi.
• Pencatatan transaksi saat offline disimpan di IndexedDB dengan ID klien unik, lalu dikirim ke server saat koneksi pulih. Server bersifat idempoten terhadap ID klien untuk mencegah duplikasi.
• Aturan resolusi konflik: pembaruan terakhir menang berdasarkan updated_at, dengan penanda pada UI jika terjadi penimpaan.
• Pindai Struk memerlukan koneksi atau masuk antrean (lihat FR-RCP-08).
• Prompt pemasangan: tampilkan petunjuk Tambahkan ke Layar Utama yang khusus untuk Safari iOS.
9.5 Keamanan dan Privasi
• Seluruh lalu lintas melalui HTTPS. Header keamanan: HSTS, CSP ketat, X-Content-Type-Options, Referrer-Policy.
• Isolasi data antar pengguna ditegakkan di lapisan kueri dan diuji dengan pengujian otomatis (pengguna A tidak dapat membaca atau mengubah data pengguna B).
• Berkas struk disimpan di luar direktori publik dan diakses melalui endpoint terautentikasi.
• Gambar struk dikirim ke penyedia API model hanya untuk pemrosesan. Informasikan hal ini kepada pengguna pada layar persetujuan pertama kali menggunakan Pindai Struk.
• Cadangan basis data terenkripsi harian (pg_dump dengan enkripsi), retensi 14 hari, salinan di luar VPS sangat disarankan.
• Validasi berkas unggahan: tipe MIME, ukuran maksimal 8 MB, penghapusan metadata EXIF lokasi.
9.6 Kinerja dan Kualitas
• LCP di bawah 2,5 detik pada jaringan 4G. Ukuran bundel awal di bawah 250 KB (gzip).
• Daftar transaksi memakai paginasi kursor dan virtualisasi.
• Pengujian: unit test untuk seluruh rumus (saldo, rasio, skor, KPR, jadwal berulang), pengujian integrasi API, dan pengujian end-to-end untuk alur utama (login, tambah transaksi, pindai struk, laporan).
10. Rencana Rilis
1.  Fase 1A: fondasi (proyek, autentikasi, basis data, PWA shell, sistem desain), Dompet, Kategori, Transaksi, Input Cepat.
2.  Fase 1B: Pindai Struk, Anggaran, Laporan Bulanan beserta ekspor CSV, mode offline.
3.  Fase 1C: Target Keuangan dan Simulasi KPR, Utang & Piutang, Kesehatan Keuangan.
4.  Fase 2: Transaksi Berulang, Pengingat dan notifikasi push, Ekspor dan cadangan, Transfer antar dompet, Laporan PDF.
Setiap fase diakhiri uji penerimaan oleh keluarga pengguna sebelum fase berikutnya dimulai.
11. Risiko dan Mitigasi
• Akurasi pembacaan struk bervariasi: wajibkan layar tinjau, tandai bidang berkeyakinan rendah, simpan foto asli untuk verifikasi.
• Biaya API: kompres gambar, batasi pemindaian harian, cache hasil per berkas.
• Keterbatasan PWA di iOS (push dan penyimpanan): dokumentasikan syarat pemasangan, sediakan pusat notifikasi dalam aplikasi, minta penyimpanan persisten.
• Kehilangan data pada VPS: cadangan harian terenkripsi dan salinan di luar server.
• Kebocoran data antar anggota: pengujian isolasi data otomatis dan kajian kode pada seluruh kueri.
• Kinerja efek blur pada perangkat lawas: sediakan fallback solid dan hormati prefers-reduced-transparency.
12. Asumsi dan Pertanyaan Terbuka
Asumsi yang digunakan dalam dokumen ini
• Admin Keluarga tidak dapat melihat data keuangan anggota lain.
• Mata uang tunggal Rupiah dan satu zona waktu (WIB).
• Anggota keluarga berjumlah di bawah 10 orang sehingga satu VPS sudah memadai.
• Rekap Gabungan Keluarga tidak dikerjakan pada Fase 1 dan 2. Relasi households disiapkan sejak awal agar fitur ini dapat ditambahkan kemudian dengan persetujuan tiap anggota.
Perlu dikonfirmasi
• Spesifikasi VPS (RAM, penyimpanan, sistem operasi) dan ketersediaan domain atau subdomain untuk HTTPS.
• Penyedia dan model API untuk Pindai Struk yang akan digunakan serta batas biaya bulanan.