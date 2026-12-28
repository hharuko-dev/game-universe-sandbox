# Roadmap v2: Universe Sandbox Web (Fase 4–8)

## Aturan Kerja di Claude
- Kerjakan **1 sub-fase per chat** agar konteks tidak penuh.
- Pertahankan pemisahan *physics engine* dari *renderer* serta `dispose()` untuk geometri/material/tekstur/shader.
- Jika fitur butuh data besar atau *compute* berat, gunakan *stub*/arsitektur modular dulu sebelum *scaling*.

## Fase 4: Mekanika Orbit Lanjutan & Kohesi
- [ ] Prediksi orbit (*predicted paths*) dengan *rollback/clone* state ringan (tanpa merusak simulasi utama).
- [ ] Estimasi titik Lagrange (L1–L5) untuk sistem dua benda dominan (mode *toggle*).
- [ ] Rotasi/spin + batas kohesi sederhana (pecah jadi fragmen saat kecepatan sudut melampaui ambang).
- [ ] Deformasi *tidal* visual (regang/pipih terarah ke massa dominan) + *tidal locking* opsional.

## Fase 5: Tabrakan Lanjut, Atmosfer, Laser & Relativistik
- [ ] Tabrakan dengan gelombang kejut, lonjakan suhu, kawah/debris, dan pembentukan cincin/bulan kecil.
- [ ] *Atmospheric drag* & *fireball* untuk objek kecil yang masuk batas atmosfer.
- [ ] Alat Laser (*raycast* + pemanasan/ablasi/dorongan radiasi).
- [ ] Mode objek kompak: *Black hole* (efek *lensing* layar/shader) & *Pulsar* (beam berputar).

## Fase 6: Iklim, Material & Habitability
- [ ] Komposisi persentase (`H`, `He`, `Fe`, silikat, `H2O`) dengan aksi *swap* material.
- [ ] Model suhu radiasi + *axial tilt* (musim & es kutub) + aliran angin/permukaan disederhanakan.
- [ ] Skor *habitability* transparan (suhu, air, atmosfer).

## Fase 7: Evolusi Bintang & Prosedural
- [ ] Siklus hidup bintang (umur/massa → raksasa merah, katai putih, bintang neutron, supernova).
- [ ] *Shader* permukaan bintang (flare, bintik, HDR bloom).
- [ ] Generator prosedural: tata surya acak, tabrakan galaksi (partikel/Barnes-Hut), *protoplanetary disk*.

## Fase 8: Katalog, Kamera Permukaan, Chart & Ekosistem
- [ ] Katalog JSON terkurasi (planet, eksoplanet, komet, asteroid + preset misi/gerhana).
- [ ] *Surface camera* (kamera di permukaan objek) & *3D chart mode* (massa vs radius/luminositas).
- [ ] *Export/Import* skenario JSON (pengganti ringan *Workshop* di web); opsional *WebXR* terpisah.