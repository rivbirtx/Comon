/* transactions.js - CRUD transaksi, tabel, modal, filter */
const CATS = {
  income: ['Gaji', 'Bonus', 'Investasi', 'Lainnya'],
  expense: ['Makanan', 'Transportasi', 'Tagihan', 'Hiburan', 'Kesehatan', 'Pendidikan', 'Belanja', 'Lainnya'],
  saving: ['Tabungan', 'Dana Darurat', 'Investasi']
};
const TYPE = { income: 'Pemasukan', expense: 'Pengeluaran', saving: 'Tabungan' };
const rp = n => (n < 0 ? '-' : '') + 'Rp' + Math.abs(Math.round(n)).toLocaleString('id-ID');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = d => new Date(d + 'T00:00:00').toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
const $ = id => document.getElementById(id);
// Tanggal lokal (bukan UTC), agar di WIB/WITA/WIT tidak mundur sehari saat pagi
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

const Tx = {
  all: () => Store.state.transactions,
  sorted: l => [...l].sort((a, b) => b.date.localeCompare(a.date) || String(b.id).localeCompare(String(a.id))),
  row(t) {
    const sign = t.type === 'income' ? '+' : t.type === 'expense' ? '-' : '';
    return `<tr><td>${esc(t.name)}${t.demo ? ' <span class="badge">Demo</span>' : ''}</td><td>${esc(t.category)}</td>
      <td><span class="pill ${t.type}">${TYPE[t.type]}</span></td><td>${fmtDate(t.date)}</td>
      <td class="r amt ${t.type}">${sign}${rp(t.amount)}</td>
      <td class="acts"><button class="icon-btn" data-edit="${t.id}" title="Edit"><i data-ic="edit"></i></button><button class="icon-btn del" data-del="${t.id}" title="Hapus"><i data-ic="trash"></i></button></td></tr>`;
  },
  fill(el, list, empty) {
    el.innerHTML = list.length ? list.map(this.row).join('') : `<tr><td colspan="6" class="empty">${empty}</td></tr>`;
  },
  filtered() {
    const q = $('fQ').value.trim().toLowerCase(), c = $('fCat').value, ty = $('fType').value, f = $('fFrom').value, to = $('fTo').value;
    return this.sorted(this.all().filter(t =>
      (!q || t.name.toLowerCase().includes(q)) && (!c || t.category === c) && (!ty || t.type === ty) &&
      (!f || t.date >= f) && (!to || t.date <= to)));
  },
  renderList() {
    const l = this.filtered();
    $('fCount').textContent = `${l.length} dari ${this.all().length} transaksi`;
    this.fill($('txBody'), l, 'Tidak ada transaksi yang cocok.');
    App.icons();
  },
  fillCats(sel, keep) {
    const ty = $('tType').value, list = ty === 'saving' ? [...new Set([...CATS.saving, ...Store.state.goals.map(g => g.category)])] : CATS[ty]; // tabungan: termasuk tujuan buatan sendiri
    $('tCat').innerHTML = '<option value="">Pilih kategori</option>' + list.map(c => `<option>${esc(c)}</option>`).join('');
    if (keep) $('tCat').value = keep;
  },
  open(id) {
    const t = id ? this.all().find(x => x.id === id) : null;
    ['eName', 'eCat', 'eAmount', 'eDate'].forEach(e => $(e).textContent = '');
    $('mTitle').textContent = t ? 'Edit Transaksi' : 'Tambah Transaksi';
    $('tId').value = t ? t.id : '';
    $('tName').value = t ? t.name : '';
    $('tType').value = t ? t.type : 'expense';
    this.fillCats(null, t ? t.category : '');
    $('tAmount').value = t ? t.amount : '';
    $('tDate').value = t ? t.date : today();
    $('tNote').value = t && !t.demo ? t.note || '' : t ? '' : '';
    App.modal('txModal', true);
    $('tName').focus();
  },
  submit(e) {
    e.preventDefault();
    const name = $('tName').value.trim(), cat = $('tCat').value, amt = Math.round(parseFloat($('tAmount').value)), date = $('tDate').value;
    let ok = true;
    const chk = (cond, el, msg) => { $(el).textContent = cond ? '' : msg; if (!cond) ok = false; };
    chk(name, 'eName', 'Nama transaksi wajib diisi');
    chk(cat, 'eCat', 'Kategori wajib dipilih');
    chk(amt > 0, 'eAmount', 'Nominal harus lebih dari nol');
    chk(Finance.isValidDate(date), 'eDate', 'Tanggal tidak valid');
    if (!ok) return;
    const data = { name, type: $('tType').value, category: cat, amount: amt, date, note: $('tNote').value.trim() };
    if (data.type === 'saving') data.goalId = Store.goalFor(cat); // tabungan selalu terhubung ke tujuan
    const id = $('tId').value;
    if (id) { const t = this.all().find(x => x.id === id); Object.assign(t, data); delete t.demo; if (data.type !== 'saving') delete t.goalId; }
    else this.all().push({ id: 't' + Date.now() + Math.random().toString(36).slice(2, 6), ...data });
    Daily.sync(); Store.save(); App.modal('txModal', false); App.render();
    App.toast(id ? 'Transaksi diperbarui' : 'Transaksi ditambahkan');
  },
  remove(id) {
    const t = this.all().find(x => x.id === id);
    App.confirm(`Hapus transaksi "${t.name}"?`, () => {
      Store.state.transactions = this.all().filter(x => x.id !== id);
      Daily.sync(); Store.save(); App.render(); App.toast('Transaksi dihapus');
    });
  }
};
