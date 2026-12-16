# KasirKu Free WhatsApp Bridge (`wa-bridge`)

Bridge WhatsApp **100% gratis** berbasis Baileys untuk menghubungkan WhatsApp pribadi/toko ke server KasirKu (Wasmer / Lokal) — mendukung:
- Kirim **notifikasi otomatis** saat ada transaksi baru
- Terima **chat order sesuai template**
- Terima **Voice Note** lalu diteruskan ke KasirKu Whisper STT

## Cara Menjalankan (Gratis di PC / Laptop / Termux HP / VPS Gratis)

1. Masuk ke folder `wa-bridge` & pasang dependensi:
   ```bash
   cd wa-bridge
   npm install
   ```
2. Salin **Webhook URL** dari **KasirKu → Pengaturan → Bot WA & Voice Note**, lalu jalankan:
   ```bash
   KASIRKU_WEBHOOK_URL="https://kasirku.wasmer.app/api/wa/webhook?secret=WEBHOOK_SECRET_ANDA" npm start
   ```
3. Scan QR Code yang muncul di terminal lewat WhatsApp (*Perangkat Tertaut*).
4. Jika berjalan di laptop/HP dan KasirKu di Wasmer ingin mengirim notifikasi balik ke komputer ini, arahkan **URL API Pengirim Gateway** di KasirKu ke tunnel HTTPS (mis. Cloudflare Tunnel gratis `cloudflared tunnel --url http://localhost:3100`, URL: `https://xxxx.trycloudflare.com/send`).

> **Catatan:** Jika Anda hanya ingin **notifikasi transaksi keluar** tanpa menjalankan script ini sama sekali, pilih mode **CallMeBot WA (Gratis Instan)** langsung di Pengaturan KasirKu.
