# KasirKu — Aplikasi Kasir (Web Wasmer + Android APK)

Aplikasi kasir full-stack dengan fitur:
- **POS (Point of Sale)**: Katalog produk, pencarian SKU, keranjang cepat, diskon nota, pajak PPN %, struk termal & cetak.
- **Multi Payment (Cash & Dynamic QRIS)**:
  - **Tunai (Cash)**: Pilihan nominal cepat + hitung kembalian otomatis.
  - **QRIS Dinamis**: Mengubah string QRIS statis merchant menjadi QRIS dinamis sesuai spesifikasi EMVCo/BI QRIS (Tag `01=12`, Tag `54` nominal transaksi, opsional Tag `55`/`56`/`57` biaya & Tag `62-01` nomor nota, serta hitung ulang `CRC-16/CCITT-FALSE` Tag `63`).
- **Tab QRIS Nominal**: Input angka nominal langsung menghasilkan QRIS ber-nominal secara instan, termasuk fitur scan gambar/screenshot QRIS statis toko (`jsQR`).
- **Data Statistik**: Omzet, laba kotor, tren harian/jam, split metode pembayaran Cash vs QRIS, produk terlaris, dan peringatan stok menipis.
- **Stock Opname**: Hitung stok fisik vs sistem, selisih unit & nilai HPP, serta riwayat audit opname.
- **Laporan Harian & Bulanan**: Rekonsiliasi Cash vs QRIS, void transaksi (stok kembali otomatis), export CSV, dan cetak laporan.
- **Hybrid Offline-First + Sinkronisasi Wasmer**: APK berjalan offline dengan antrean sinkronisasi otomatis ke server Node.js di Wasmer saat terhubung.

## Menjalankan Lokal & Testing

```bash
npm install
npm test
npm run build
npm start
```

## Deploy Web ke Wasmer

```bash
npm run build
wasmer deploy --build-remote
```

## Build Android APK

```bash
bash android/build-apk.sh
```

Hasil APK berada di `android/build/kasirku.apk`.
