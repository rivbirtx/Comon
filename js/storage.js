/* storage.js - penyimpanan LocalStorage & data awal */
const Store = {
  KEY: 'comon_v1',
  state: null,
  defaults() {
    const d = new Date();
    const mo = o => { const x = new Date(d.getFullYear(), d.getMonth() - o, 1); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0'); };
    let n = 0;
    const t = (name, type, category, amount, m, day) => ({ id: 'demo' + (++n), name, type, category, amount, date: `${mo(m)}-${day}`, note: 'Data demonstrasi', demo: true });
    return {
      settings: { name: 'Pengguna', theme: 'light', initialBalance: 0, savingsTarget: 10000000 },
      budgets: { Makanan: 1500000, Transportasi: 600000, Tagihan: 800000, Hiburan: 400000, Kesehatan: 300000, Pendidikan: 500000, Belanja: 1000000, Lainnya: 300000 },
      transactions: [
        t('Gaji bulanan', 'income', 'Gaji', 8000000, 2, '25'), t('Belanja kebutuhan', 'expense', 'Belanja', 850000, 2, '10'),
        t('Makan', 'expense', 'Makanan', 1100000, 2, '15'), t('Tabungan', 'saving', 'Tabungan', 1000000, 2, '26'),
        t('Gaji bulanan', 'income', 'Gaji', 8000000, 1, '25'), t('Tagihan internet', 'expense', 'Tagihan', 350000, 1, '05'),
        t('Transportasi', 'expense', 'Transportasi', 420000, 1, '12'), t('Makan', 'expense', 'Makanan', 1250000, 1, '18'),
        t('Tabungan', 'saving', 'Tabungan', 1500000, 1, '26'), t('Nonton bioskop', 'expense', 'Hiburan', 150000, 1, '20'),
        t('Gaji bulanan', 'income', 'Gaji', 8000000, 0, '01'), t('Tagihan internet', 'expense', 'Tagihan', 350000, 0, '03'),
        t('Belanja kebutuhan', 'expense', 'Belanja', 780000, 0, '04'), t('Transportasi', 'expense', 'Transportasi', 300000, 0, '06'),
        t('Makan', 'expense', 'Makanan', 650000, 0, '07'), t('Tabungan', 'saving', 'Tabungan', 2000000, 0, '08'),
        t('Obat & vitamin', 'expense', 'Kesehatan', 120000, 0, '09')
      ]
    };
  },
  recovered: false,
  load() {
    let raw = null;
    try {
      raw = localStorage.getItem(this.KEY);
      if (raw) {
        const data = JSON.parse(raw), total = data.transactions.length;
        this.state = this.clean(data);
        if (this.state.transactions.length < total) this.backup(raw);
        return;
      }
    } catch (e) {
      console.warn('Gagal membaca data.', e);
      if (raw) this.backup(raw); // simpan salinan sebelum ditimpa data awal
    }
    this.state = this.defaults();
    this.save();
  },
  backup(raw) {
    try { localStorage.setItem(this.KEY + '_rusak_' + Date.now(), raw); this.recovered = true; }
    catch (e) { console.warn('Gagal membuat cadangan.', e); }
  },
  // Rapikan data dari LocalStorage / file impor, buang transaksi yang tidak valid
  clean(s) {
    if (!s || !Array.isArray(s.transactions) || !s.settings) throw new Error('Format data tidak valid');
    const num = v => Number.isFinite(+v) ? +v : 0;
    const transactions = s.transactions
      .filter(t => t && ['income', 'expense', 'saving'].includes(t.type) && +t.amount > 0 && Number.isFinite(+t.amount) && /^\d{4}-\d{2}-\d{2}$/.test(t.date))
      .map((t, i) => ({
        ...t,
        id: /^[\w-]+$/.test(t.id) ? String(t.id) : 'r' + Date.now() + '-' + i,
        name: String(t.name || 'Tanpa nama'),
        category: String(t.category || 'Lainnya'),
        amount: +t.amount
      }));
    const c = s.settings;
    const budgets = Object.fromEntries(Object.entries(s.budgets || {}).map(([k, v]) => [k, Math.max(0, num(v))]));
    return {
      settings: { name: String(c.name || 'Pengguna').slice(0, 30), theme: c.theme === 'dark' ? 'dark' : 'light', initialBalance: num(c.initialBalance), savingsTarget: Math.max(0, num(c.savingsTarget)) },
      budgets, transactions
    };
  },
  save() {
    try { localStorage.setItem(this.KEY, JSON.stringify(this.state)); }
    catch (e) { alert('Gagal menyimpan data ke LocalStorage.'); }
  },
  replace(s) {
    const data = this.clean(s);
    // Impor ditolak bila ada transaksi rusak, agar data lama tidak tertimpa sebagian
    if (data.transactions.length !== s.transactions.length) throw new Error('Ada transaksi yang tidak valid');
    this.state = data; this.save();
  },
  reset() { this.state = { settings: { name: 'Pengguna', theme: 'light', initialBalance: 0, savingsTarget: 0 }, budgets: {}, transactions: [] }; this.save(); }
};
