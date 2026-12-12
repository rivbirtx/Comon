# COMON (Control Money)
Aplikasi manajemen keuangan pribadi - HTML, CSS, JavaScript Vanilla, Chart.js, LocalStorage.

## Menjalankan
Buka folder di VS Code, jalankan `index.html` dengan Live Server (atau klik dua kali). Perlu internet untuk Chart.js & font.

## Struktur CSS (urutan pemuatan di index.html)
| File | Isi |
|---|---|
| css/themes.css | Variabel warna, tema terang/gelap |
| css/base.css | Reset & gaya dasar |
| css/layout.css | Sidebar, header, area utama |
| css/components.css | Kartu, grafik, progress bar, anggaran |
| css/buttons.css | Tombol |
| css/forms.css | Input, select, filter, form |
| css/tables.css | Tabel, badge, warna nominal |
| css/modal.css | Modal, toast, overlay |
| css/insights.css | Kartu wawasan keuangan |
| css/responsive.css | Tablet & smartphone |
| css/print.css | Cetak laporan |

## Struktur JS
storage.js (LocalStorage) > transactions.js (CRUD, tabel) > dashboard.js (ringkasan, grafik) > insights.js (wawasan) > app.js (navigasi & event)

## Rumus
Saldo = saldo awal + pemasukan - pengeluaran. Tabungan dicatat terpisah dan tidak mengubah saldo.
