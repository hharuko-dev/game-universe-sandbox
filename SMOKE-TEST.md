# Smoke test singkat

Buka halaman, lalu buka konsol browser (F12). Lama pemeriksaan sekitar 3 menit.

1. **Audit VRAM.** Beberapa detik setelah halaman terbuka muncul satu baris `Audit VRAM: ... dari 2048 MB`. Buka grupnya: kolom `lebar` semua benda minimal 2048 dan kolom `cadangan` semuanya `false`. Untuk mencetak ulang, ketik `sandbox.audit()`.
2. **Tambah Bumi.** Tekan +, pilih Planet, Bumi, lalu lempar di dekat Mars. Jejaknya tergambar, orbit Mars ikut berubah, dan Undo mengembalikannya.
3. **Tabrakan puing.** Pilih Mars, buka Tools, lalu Ledakkan. Pecahannya berupa pendar bulat lembut, bukan kotak. Pecahan besar yang mengenai benda lain memunculkan label, gelombang kejut, dan baris di Data simulasi.
4. **Focus Mode dan Pluto.** Cari Pluto, tekan Zoom. Dalam beberapa detik petanya naik ke 4K; dua lobus dan tepinya yang menyatu ke dataran gelap terlihat jelas.
5. **Tab Inspector.** Ganti Ringkasan, Gerak, Iklim, Bahan, Tampilan. Gambar kecilnya terus berputar mulus dan tata letaknya tidak bergeser. Menggulir atau menekan panel tidak menggerakkan kamera.
6. **Kosong.** Tekan Kosong. Angka VRAM di kiri bawah turun dalam 2 sampai 3 detik (pada uji otomatis dari 283 MB menjadi 74 MB), lalu kembali saat Tata Surya dibuka lagi.
