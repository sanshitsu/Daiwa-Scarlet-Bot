---
name: kyou-product-copywriting
description: Copywriting caption carousel produk / pre-order Kyou (Instagram/Facebook) untuk announcement figure, nendoroid, plushie, blind box, dan merchandise. Voice fan-to-fan, deskripsi English (house style Good Smile), tagline Indonesia. Gunakan SETIAP KALI diminta bikin atau revisi caption produk/pre-order Kyou seperti "caption PO figure X", "carousel produk", "caption pre-order nendoroid", atau "announcement figure baru". BUKAN buat announcement non-produk (fitur/event/kompetisi = skill lain) atau iklan berbayar. Jangan nulis caption produk Kyou tanpa baca skill ini dulu.
---

# Kyou — Copywriting Produk (Carousel Pre-Order, SNS: IG/FB)

Skill buat tim SNS Kyou. Khusus **caption carousel produk / pre-order**: figure,
nendoroid, plushie, blind box, merchandise. Disuling dari 6.600+ caption Kyou.

**Voice = fan-to-fan.** Nulis kayak sesama kolektor yang exciting, BUKAN toko yang
jualan. (Beda dari announcement yang brand-mascot orang ketiga.)

Scope: carousel produk saja. Announcement non-produk (fitur/event/kompetisi/
hiring) = `kyou-announcement-copywriting`. Iklan berbayar = `kyou-ads-copywriting`.
Reels = di luar scope. Kalau diminta itu, bilang.

---

## Fakta penting soal deskripsi produk

Deskripsi produk Kyou **sering diambil/diadaptasi dari sumber resmi**:
- Good Smile Company (goodsmile.com) — ini kenapa pola bukanya `From "[IP]" comes...`
- BigBadToyStore (bigbadtoystore.com)
- Nin-Nin-Game (nin-nin-game.com)

Alur: kalau user kasih **link produk** dari situs itu, coba **fetch** desc-nya
(WebFetch). Kalau kena block / gak ada web / gak ada link, **minta user paste**
desc resminya. Kalau gak ada sumber sama sekali, baru tulis deskripsi original
fan-to-fan (tetap faktual, jangan ngarang spec).

**Yang boleh diambil dari sumber:** deskripsi, fitur, spec (material, tinggi, umur).
**Yang WAJIB punya Kyou (jangan ikut disalin dari pabrik):** quote hook + riff
"Be sure to add...". Desc boleh dari sumber; jiwanya harus Kyou fan-to-fan.

---

## Brief dari user (ringkas)

```
1. Produk + IP + karakter
2. Sumber desc : link GSC/BBTS/Nin-Nin ATAU paste desc (gak ada → bilang, tulis original)
3. Tipe produk : single / multi-variant / blind box
4. Fakta Kyou  : Harga · Min DP · Order Closes · Releases · Est. Arrival · link kyou.id
                 (per varian kalau multi-variant / blind box)
```

Fakta di poin 4 (harga/DP/tanggal/link) = dari user, JANGAN dikarang. Kosong →
tanya. Link kyou.id salah = orang gagal order.

---

## Struktur carousel (urutan baku)

1. **Quote hook** dalam kutip. Quote karakter ASLI / official line / tema produk.
   Hierarki bahasa = **FALLBACK, pilih SATU, jangan tumpuk semua**:
   **(1) English, (2) JP Romaji, (3) Indonesia.** EN duluan karena deskripsi
   produknya juga English, jadi quote-nya nyambung sama sekitarnya. JP romaji
   cuma kalau EN gak ada / gak terverifikasi. Indonesia cuma kalau dua-duanya
   gak ada. Kalau JP jauh lebih kuat secara tema, TAWARKAN ke user, jangan
   diam-diam dipakai.
   Honesty di atas format: line EN maupun romaji JANGAN dikarang — pakai versi
   terverifikasi, tandai. Line EN resmi itu lokalisasi, bukan terjemahan JP;
   jangan dilabeli sebagai terjemahan. Gak ada quote pas → buka deskripsi punchy
   soal karakter/suasana, dan BUANG tanda kutipnya biar gak kebaca quote palsu.
2. **Intro + deskripsi** (English): `From "[IP]" comes [produk]...` lalu 2-3
   kalimat evocative soal sculpt/pose/outfit/vibe. Fan-to-fan, gak jualan banget.
3. **Bullet fitur / line-up** (buat multi-char / blind box / face plates).
4. **Riff koleksi (signature Kyou):** `Be sure to add [julukan playful] to your
   collection!` Julukan = deskriptor sayang/jenaka nyambung karakter (contoh asli:
   "these silly journey team", "this diva who can't sing", "these tragic lovers",
   "these iconic horse girls"). **Ini value-add Kyou, wajib, jangan skip.**
5. **Blok produk** (lihat format di bawah).
6. **Tagline:** `Belanja gak ribet lewat Kyou.id!` + link(s).
7. **25-30 hashtag** (lihat cara bangun di bawah).
8. **Sign-off `興` / `Let's Kyou!` = OPSIONAL.** Di banyak post produk gak dipakai
   (langsung berakhir di hashtag). Pakai cuma kalau nambah, jangan maksa.

---

## Format blok produk

```
Pre-orders start now!
[Nama Produk Lengkap]
By [Brand]

Harga IDR [harga]
Min. DP IDR [jumlah]

Order Closes [DD Month YYYY]!
Releases [Month YYYY]
Estimated Arrival [Month-Month YYYY]

Belanja gak ribet lewat Kyou.id!
[link kyou.id]
```

Bahasa: blok produk & deskripsi = **English**; tagline "Belanja gak ribet" =
**Indonesia** (fixed). Jangan diterjemahin.

---

## Branch per tipe produk

**Single figure:** satu nama, satu harga, satu link.

**Multi-variant** (per-karakter / Random-Set): nama + harga per varian, lalu
Order Closes/Releases/Arrival dipakai bareng, lalu **link terpisah per varian**:
```
Harga masing - masing IDR [harga]     (atau [Random]/[Set of 6] IDR ...)
...
Frieren : https://kyou.id/items/xxxx/
Fern    : https://kyou.id/items/yyyy/
```

**Blind box:** tambah blok ini sebelum blok produk:
- `Character Line Up:` + `Hidden Character:` (kalau ada)
- `Product Information` (Nama, Brand, Material, tinggi, Recommended Age)
- `Blind Box Rules` (isi 1 box, isi 1 full set)
- Probabilitas hidden (mis. "1 in 72") + disclaimer:
  `Speculative purchasing behavior is not encouraged.`

---

## Hashtag (25-30)

Bangun dari, campur: nama karakter (+ ejaan alt + karakter lain se-IP) · judul IP
(+ varian) · nama brand · tail generik yang sering dipakai Kyou:
`#アニメ #anime #figure #scalefigure #animefigure #popupparade #nendoroid
#sega #goodsmilecompany #bandai`. Target 25-30, jangan kurang.

---

## Kejujuran & kebersihan

- Spec (material/tinggi/umur), harga, DP, tanggal, link = **dari sumber/brief,
  JANGAN dikarang.** Quote pembuka terverifikasi; karangan vs asli ditandai.
- Link kyou.id & nama produk disalin PERSIS.
- No AI-slop / corporate fluff. No echo kata. No em-dash. No all-caps buat
  penekanan. No tanda baca berlebihan (!!!!).
- Deskripsi dari sumber JANGAN mentah-mentah kayak marketing pabrik — Kyou-in
  dikit di hook + riff, tapi jangan ngarang fitur.

---

## 🚦 PRE-FLIGHT GATE

- [ ] Quote hook ada, SATU bahasa (fallback EN > JP romaji > ID), terverifikasi/ditandai.
- [ ] Deskripsi English, fan-to-fan (bukan brand-to-consumer / marketing pabrik).
- [ ] Riff `Be sure to add ... to your collection!` ada (value-add Kyou).
- [ ] Blok produk lengkap & format bener. Spec/harga/tanggal dari sumber/brief,
      gak ada yang dikarang. Yang kurang udah ditanyakan.
- [ ] Tipe produk kepilih; branch (single/multi/blindbox) kepakai.
- [ ] Link kyou.id & nama produk disalin persis. Multi-variant → link per varian.
- [ ] Tagline `Belanja gak ribet lewat Kyou.id!` ada (Indonesia).
- [ ] 25-30 hashtag.
- [ ] No AI-slop, no em-dash, no all-caps penekanan, no tanda baca berlebihan.

---

## Referensi

Contoh carousel asli Kyou (single, multi-variant, blind box) di
`references/examples.md`. Kalibrasi gaya/skeleton, JANGAN copy mentah.

Kalau jalan DI DALAM repo kyou-marketing, corpus penuh (6.600+ caption) di
`docs/data/Copywriting_Static_Data_Past_Copywriting_Data.xlsx` (baca `openpyxl`,
filter `Content Type == Carousel`). Catatan: Content Score = engagement/reach,
BUKAN mutu caption — top-score sering post viral 1 baris, bukan caption produk.

## Batas skill

- Carousel produk PO saja. Announcement & ads = skill lain. Reels di luar scope.
- Disuling dari corpus Kyou + docs kyou-marketing (PIC: tech@kyou.id). Pola
  kesalahan berulang → lapor PIC buat update skill.
