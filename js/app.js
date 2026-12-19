/* app.js - navigasi, event, pengaturan, utilitas UI */
const ICONS = {
  home: 'M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z', list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  pie: 'M21 12A9 9 0 1 1 12 3v9zM15 3a9 9 0 0 1 6 6h-6z', chart: 'M3 3v18h18M7 15l4-4 3 3 5-6',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-2-4-2 1-2-1V5h-4v2l-2 1-2-1-2 4 2 1v2l-2 1 2 4 2-1 2 1v2h4v-2l2-1 2 1 2-4-2-1z',
  wallet: 'M3 7h18v12H3zM3 7l3-3h12v3M16 13h2', up: 'M12 19V5M5 12l7-7 7 7', down: 'M12 5v14M19 12l-7 7-7-7',
  coin: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v10M9 10h5a1.5 1.5 0 0 1 0 3h-4a1.5 1.5 0 0 0 0 3h5', plus: 'M12 5v14M5 12h14',
  calendar: 'M4 5h16v15H4zM4 10h16M9 3v4M15 3v4', layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5', target: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 8a4 4 0 100 8 4 4 0 000-8z', edit: 'M4 20h4L19 9l-4-4L4 16z', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13'
};
const TITLES = { dashboard: 'Ringkasan Keuangan Anda', transaksi: 'Semua Transaksi', anggaran: 'Anggaran & Tabungan', daily: 'Daily Budget', surplus: 'Dana Sisa', goals: 'Priority Goals', laporan: 'Laporan Keuangan', pengaturan: 'Pengaturan' };

const App = {
  view: 'dashboard', period: '', onConfirm: null,
  init() {
    Store.load(); Daily.sync(); this.bind(); this.applyTheme(); this.render(); this.go('dashboard');
    if (Store.recovered) this.toast('Sebagian data rusak. Salinan asli disimpan di LocalStorage.');
  },
  icons() {
    document.querySelectorAll('[data-ic]:not([data-done])').forEach(el => {
      el.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${ICONS[el.dataset.ic]}"/></svg>`;
      el.dataset.done = 1;
    });
  },
  applyTheme() { document.documentElement.dataset.theme = Store.state.settings.theme; },
  toast(m) { const t = $('toast'); t.textContent = m; t.classList.add('show'); clearTimeout(this._t); this._t = setTimeout(() => t.classList.remove('show'), 2200); },
  modal(id, show) { const m = $(id); m.classList.toggle('show', show); m.setAttribute('aria-hidden', !show); },
  confirm(msg, cb) { $('cfMsg').textContent = msg; this.onConfirm = cb; this.modal('cfModal', true); },
  go(v) {
    this.view = v;
    document.querySelectorAll('.view').forEach(s => s.hidden = s.id !== 'v-' + v);
    document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('active', a.dataset.view === v));
    $('title').textContent = TITLES[v];
    $('sidebar').classList.remove('open'); $('scrim').classList.remove('show');
    if (v === 'transaksi') Tx.renderList();
    if (v === 'daily') Daily.render();
    if (v === 'surplus') Surplus.render();
    if (v === 'goals') Goals.render();
    if (v === 'anggaran') $('targetInp').value = Store.state.settings.savingsTarget || '';
    if (v === 'pengaturan') { const s = Store.state.settings; $('sName').value = s.name; $('sInit').value = s.initialBalance; $('sTheme').value = s.theme; }
    this.icons();
  },
  periodOptions() {
    const ms = Dash.months().reverse();
    if (this.period && !ms.includes(this.period)) this.period = '';
    $('period').innerHTML = '<option value="">Semua periode</option>' + ms.map(m => `<option value="${m}">${monthLabel(m)}</option>`).join('');
    $('period').value = this.period;
  },
  render() {
    const s = Store.state.settings, h = new Date().getHours();
    $('greet').textContent = `${h < 11 ? 'Selamat pagi' : h < 15 ? 'Selamat siang' : h < 19 ? 'Selamat sore' : 'Selamat malam'}, ${s.name}!`;
    $('pname').textContent = s.name; $('avatar').textContent = (s.name[0] || 'P').toUpperCase();
    const demo = Tx.all().filter(t => t.demo).length;
    $('demoNote').textContent = demo ? `Terdapat ${demo} data demonstrasi. Hapus lewat Pengaturan.` : '';
    const fCat = $('fCat').value;
    $('fCat').innerHTML = '<option value="">Semua kategori</option>' + [...new Set([...Object.values(CATS).flat(), ...Store.state.goals.map(g => g.category)])].map(c => `<option>${esc(c)}</option>`).join('');
    $('fCat').value = fCat; // pertahankan filter setelah edit/hapus
    this.periodOptions();
    Dash.render(this.period, this.view);
    this.notice();
    Daily.render(); Surplus.render(); Goals.render();
    if (this.view === 'transaksi') Tx.renderList();
    this.icons();
  },
  // Pemberitahuan sekali tampil setelah migrasi data lama (tabungan dipisah dari saldo tersedia)
  notice() {
    const m = Store.state.meta, show = !!(m && m.savingsMoved > 0 && !m.seen);
    $('notice').hidden = !show;
    if (show) $('noticeText').textContent = `Pembaruan data: tabungan lama senilai ${rp(m.savingsMoved)} kini dicatat terpisah sebagai saldo tujuan tabungan, sehingga Saldo Tersedia berkurang sebesar itu. Total Saldo tidak berubah. Data lama tetap tersimpan sebagai cadangan (comon_v1).`;
  },
  // Hapus transaksi demonstrasi (dipakai tombol di Pengaturan dan aktivasi Daily Budget)
  clearDemo() { Store.state.transactions = Tx.all().filter(t => !t.demo); Store.save(); },
  download(name, text, type) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  },
  bind() {
    $('nav').addEventListener('click', e => { const a = e.target.closest('a'); if (a) { e.preventDefault(); this.go(a.dataset.view); } });
    $('seeAll').onclick = e => { e.preventDefault(); this.go('transaksi'); };
    $('dashDailyGo').onclick = e => { e.preventDefault(); this.go('daily'); };
    $('burger').onclick = () => { $('sidebar').classList.add('open'); $('scrim').classList.add('show'); };
    $('scrim').onclick = () => { $('sidebar').classList.remove('open'); $('scrim').classList.remove('show'); };
    $('period').onchange = e => { this.period = e.target.value; this.render(); };
    $('noticeOk').onclick = () => { Store.state.meta.seen = true; Store.save(); this.notice(); };
    Daily.bind(); Surplus.bind(); Goals.bind();
    $('addBtn').onclick = () => Tx.open();
    $('tType').onchange = () => Tx.fillCats();
    $('txForm').onsubmit = e => Tx.submit(e);
    $('tCancel').onclick = () => this.modal('txModal', false);
    $('cfNo').onclick = () => this.modal('cfModal', false);
    $('cfYes').onclick = () => { this.modal('cfModal', false); if (this.onConfirm) this.onConfirm(); };
    document.querySelectorAll('.modal').forEach(m => m.addEventListener('mousedown', e => { if (e.target === m) this.modal(m.id, false); }));
    document.addEventListener('keydown', e => { if (e.key === 'Escape') document.querySelectorAll('.modal.show').forEach(m => this.modal(m.id, false)); });
    document.addEventListener('click', e => {
      const ed = e.target.closest('[data-edit]'), dl = e.target.closest('[data-del]');
      if (ed) Tx.open(ed.dataset.edit); if (dl) Tx.remove(dl.dataset.del);
    });
    ['fQ', 'fCat', 'fType', 'fFrom', 'fTo'].forEach(id => $(id).addEventListener('input', () => Tx.renderList()));
    $('fReset').onclick = () => { ['fQ', 'fCat', 'fType', 'fFrom', 'fTo'].forEach(id => $(id).value = ''); Tx.renderList(); };
    $('targetSave').onclick = () => {
      const v = Math.round(parseFloat($('targetInp').value));
      if (!(v >= 0)) return this.toast('Masukkan target yang valid');
      Store.state.settings.savingsTarget = v;
      const g = Store.state.goals.find(x => x.id === Store.goalIdFor('Tabungan')) || (v > 0 && Store.state.goals.find(x => x.id === Store.goalFor('Tabungan')));
      if (g) g.target = v; // jaga tujuan "Tabungan" tetap sama dengan target tabungan
      Store.save(); this.render(); this.toast('Target tabungan disimpan');
    };
    $('budGrid').addEventListener('change', e => {
      const c = e.target.dataset.bud; if (!c) return;
      Store.state.budgets[c] = Math.max(0, Math.round(parseFloat(e.target.value)) || 0); Store.save(); Dash.budgets(this.period); this.toast('Anggaran disimpan');
    });
    $('csvBtn').onclick = () => {
      const rows = [['Nama', 'Jenis', 'Kategori', 'Tanggal', 'Nominal', 'Keterangan'], ...Tx.sorted(Tx.all()).map(t => [t.name, TYPE[t.type], t.category, t.date, t.amount, t.note || ''])];
      // Awali dengan ' agar Excel tidak menjalankan teks sebagai rumus; BOM agar UTF-8 terbaca
      const cell = c => { let v = String(c); if (typeof c === 'string' && /^[=+\-@\t\r]/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; };
      this.download('comon-transaksi.csv', '\uFEFF' + rows.map(r => r.map(cell).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
    };
    $('printBtn').onclick = () => window.print();
    $('sSave').onclick = () => {
      const s = Store.state.settings, name = $('sName').value.trim();
      if (!name) return this.toast('Nama tidak boleh kosong');
      s.name = name; s.initialBalance = Math.round(parseFloat($('sInit').value)) || 0; s.theme = $('sTheme').value;
      Store.save(); this.applyTheme(); this.render(); this.toast('Pengaturan disimpan');
    };
    $('expJson').onclick = () => this.download('comon-backup.json', JSON.stringify(Store.state, null, 2), 'application/json');
    $('impBtn').onclick = () => $('impFile').click();
    $('impFile').onchange = e => {
      const f = e.target.files[0]; if (!f) return;
      const r = new FileReader();
      r.onload = () => { try { Store.replace(JSON.parse(r.result)); Daily.sync(); this.applyTheme(); this.render(); this.toast('Data berhasil diimpor'); } catch (err) { this.toast('File tidak valid'); } };
      r.readAsText(f); e.target.value = '';
    };
    $('delDemo').onclick = () => this.confirm('Hapus semua data demonstrasi?', () => {
      this.clearDemo(); Daily.sync(); this.render(); this.toast('Data demonstrasi dihapus');
    });
    $('resetAll').onclick = () => this.confirm('Hapus SEMUA data (transaksi, anggaran, target)? Tindakan ini tidak dapat dibatalkan.', () => {
      Store.reset(); this.period = ''; this.applyTheme(); this.render(); this.go('pengaturan'); this.toast('Semua data dihapus');
    });
  }
};
document.addEventListener('DOMContentLoaded', () => App.init());
