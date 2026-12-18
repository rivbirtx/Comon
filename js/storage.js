/* storage.js - penyimpanan LocalStorage, skema data v2, migrasi, validasi.
   Bergantung pada Finance (js/finance.js, harus dimuat lebih dulu).
   Semua nominal disimpan sebagai integer Rupiah. */
const Store = {
  VERSION: 2,
  KEY: 'comon_v2',
  LEGACY_KEY: 'comon_v1', // tidak pernah dihapus oleh migrasi; hanya reset yang menghapusnya
  state: null,
  recovered: false,

  /* ---------- Struktur & data awal ---------- */
  emptyDailyBudget: () => ({ startDate: null, history: [], nonDailyCategories: ['Tagihan'] }),
  empty() {
    return {
      schemaVersion: this.VERSION,
      settings: { name: 'Pengguna', theme: 'light', initialBalance: 0, savingsTarget: 0 },
      budgets: {}, transactions: [],
      dailyBudget: this.emptyDailyBudget(), closedDays: {}, ledger: [], goals: []
    };
  },
  // Data demonstrasi ditulis dalam format v1 lalu dimigrasi, supaya hanya ada satu jalur pembentukan data
  defaults() {
    const d = new Date();
    const mo = o => { const x = new Date(d.getFullYear(), d.getMonth() - o, 1); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0'); };
    let n = 0;
    const t = (name, type, category, amount, m, day) => ({ id: 'demo' + (++n), name, type, category, amount, date: `${mo(m)}-${day}`, note: 'Data demonstrasi', demo: true });
    const v1 = {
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
    return this.build(v1, false).state; // data awal bukan hasil migrasi, tanpa pemberitahuan
  },

  /* ---------- Migrasi ---------- */
  goalIdFor: category => 'g_' + (String(category).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'lainnya'),
  newGoal(category, priority, target, now) {
    return { id: this.goalIdFor(category), name: category, category, priority, target, active: false, createdAt: now };
  },
  // v1 -> v2: tambah struktur baru; tabungan lama menjadi tujuan per kategori (nonaktif)
  migrateV1(d, now) {
    if (!d || !Array.isArray(d.transactions) || !d.settings) throw new Error('Format data tidak valid');
    const cat = t => String(t.category || 'Lainnya');
    const goals = [];
    const ensure = (category, target = 0) => {
      let g = goals.find(x => x.id === this.goalIdFor(category));
      if (!g) goals.push(g = this.newGoal(category, goals.length + 1, target, now));
      return g;
    };
    const transactions = d.transactions.map(t => {
      if (!t || t.type !== 'saving') return t;
      return { ...t, goalId: ensure(cat(t)).id };
    });
    const target = Math.round(+d.settings.savingsTarget);
    if (Number.isFinite(target) && target > 0) ensure('Tabungan').target = target; // target tabungan lama
    return { ...d, schemaVersion: 2, transactions, goals, ledger: [], closedDays: {}, dailyBudget: this.emptyDailyBudget() };
  },
  // Jalankan migrasi berurutan sampai versi terkini
  migrate(data, now = new Date().toISOString()) {
    if (!data || typeof data !== 'object') throw new Error('Format data tidak valid');
    const from = data.schemaVersion === undefined ? 1 : data.schemaVersion;
    if (!Number.isInteger(from) || from < 1) throw new Error('Versi data tidak valid');
    if (from > this.VERSION) throw new Error('Data berasal dari versi COMON yang lebih baru');
    let d = data;
    for (let v = from; v < this.VERSION; v++) d = this['migrateV' + v](d, now);
    return { data: d, from };
  },

  /* ---------- Validasi ---------- */
  // Rapikan data v2. report.invalid = jumlah entri yang dibuang karena tidak valid,
  // report.deduped = jumlah entri ganda (ID sama dan isi sama) yang digabung.
  clean(s, report = { invalid: 0, deduped: 0 }, now = new Date().toISOString()) {
    if (!s || typeof s !== 'object' || !Array.isArray(s.transactions) || !s.settings) throw new Error('Format data tidak valid');
    const toInt = v => Number.isFinite(+v) ? Math.round(+v) : 0;
    const posInt = v => { const n = Math.round(+v); return Number.isSafeInteger(n) && n > 0 ? n : 0; };
    const bad = () => { report.invalid++; };
    const list = (v, name) => { if (v === undefined) return []; if (!Array.isArray(v)) throw new Error('Format data tidak valid: ' + name); return v; };
    const goodId = id => typeof id === 'string' && /^[\w-]+$/.test(id);

    // Transaksi
    const seen = new Map(), transactions = [];
    list(s.transactions, 'transactions').forEach((t, i) => {
      const amount = t ? posInt(t.amount) : 0;
      if (!t || !['income', 'expense', 'saving'].includes(t.type) || !amount || !Finance.isValidDate(t.date)) return bad();
      const x = { ...t, name: String(t.name || 'Tanpa nama'), category: String(t.category || 'Lainnya'), amount };
      if (typeof x.daily !== 'boolean') delete x.daily; // daily:false = tidak dihitung sebagai belanja harian
      if (x.type === 'saving') { if (!goodId(x.goalId)) x.goalId = this.goalIdFor(x.category); } else delete x.goalId;
      if (goodId(t.id)) {
        x.id = t.id;
        if (seen.has(x.id)) {
          if (JSON.stringify(seen.get(x.id)) === JSON.stringify(x)) { report.deduped++; return; }
          x.id = 'r' + Date.now() + '-' + i; // ID sama tetapi isi berbeda: beri ID baru
        }
      } else x.id = 'r' + Date.now() + '-' + i;
      seen.set(x.id, x); transactions.push(x);
    });

    // Tujuan keuangan
    const goalIds = new Set(), goals = [];
    list(s.goals, 'goals').forEach(g => {
      if (!g || !goodId(g.id)) return bad();
      if (goalIds.has(g.id)) { report.deduped++; return; }
      goalIds.add(g.id);
      const x = {
        id: g.id, name: String(g.name || 'Tanpa nama'), category: String(g.category || 'Lainnya'),
        priority: Math.max(1, toInt(g.priority)), target: Math.max(0, toInt(g.target)), active: g.active !== false,
        createdAt: typeof g.createdAt === 'string' && g.createdAt ? g.createdAt : now
      };
      if (g.deadline !== undefined && g.deadline !== null && g.deadline !== '') { if (Finance.isValidDate(g.deadline)) x.deadline = g.deadline; else bad(); }
      goals.push(x);
    });
    // Setiap tabungan harus punya tujuan; bila belum ada, buatkan (nonaktif, target 0)
    transactions.filter(t => t.type === 'saving' && !goalIds.has(t.goalId)).forEach(t => {
      goalIds.add(t.goalId);
      goals.push({ id: t.goalId, name: t.category, category: t.category, priority: goals.length + 1, target: 0, active: false, createdAt: now });
    });

    // Ledger (urutan dipertahankan; dihitung berurutan oleh Finance.balances)
    const ledgerIds = new Set(), ledger = [], place = /^(available|surplus|goal:[\w-]+)$/;
    list(s.ledger, 'ledger').forEach(e => {
      const amount = e ? posInt(e.amount) : 0;
      if (!e || typeof e.id !== 'string' || !/^[\w:.-]+$/.test(e.id) || !amount || !Finance.isValidDate(e.date) ||
        !place.test(e.from) || !place.test(e.to) || e.from === e.to || typeof e.kind !== 'string' || !e.kind) return bad();
      if (ledgerIds.has(e.id)) { report.deduped++; return; }
      ledgerIds.add(e.id);
      ledger.push({ ...e, amount, createdAt: typeof e.createdAt === 'string' ? e.createdAt : '' });
    });

    // Anggaran harian
    const db = s.dailyBudget && typeof s.dailyBudget === 'object' ? s.dailyBudget : {};
    const history = list(db.history, 'dailyBudget.history').filter(h => {
      const ok = h && Finance.isValidDate(h.from) && Number.isFinite(+h.monthly) && +h.monthly >= 0;
      if (!ok) bad(); return ok;
    }).map(h => ({ from: h.from, monthly: Math.round(+h.monthly) })).sort((a, b) => a.from.localeCompare(b.from));
    const dailyBudget = {
      startDate: history.length && Finance.isValidDate(db.startDate) ? db.startDate : null,
      history,
      nonDailyCategories: Array.isArray(db.nonDailyCategories) ? [...new Set(db.nonDailyCategories.map(String))] : ['Tagihan']
    };

    // Hari yang sudah ditutup
    const closedDays = {};
    Object.entries(s.closedDays && typeof s.closedDays === 'object' ? s.closedDays : {}).forEach(([date, d]) => {
      if (!Finance.isValidDate(date) || !d || typeof d !== 'object') return bad();
      const n = k => Math.max(0, toInt(d[k]));
      closedDays[date] = { budget: n('budget'), spent: n('spent'), surplusIn: n('surplusIn'), covered: n('covered'), uncovered: n('uncovered') };
      if (d.coveredGoals !== undefined) closedDays[date].coveredGoals = n('coveredGoals'); // diambil dari tabungan; tidak ada pada data lama
    });

    const c = s.settings;
    const budgets = Object.fromEntries(Object.entries(s.budgets || {}).map(([k, v]) => [k, Math.max(0, toInt(v))]));
    const out = {
      schemaVersion: this.VERSION,
      settings: { name: String(c.name || 'Pengguna').slice(0, 30), theme: c.theme === 'dark' ? 'dark' : 'light', initialBalance: toInt(c.initialBalance), savingsTarget: Math.max(0, toInt(c.savingsTarget)) },
      budgets, transactions, dailyBudget, closedDays, ledger, goals
    };
    const m = s.meta;
    if (m && typeof m === 'object' && m.savingsMoved > 0) out.meta = { migratedFrom: toInt(m.migratedFrom), savingsMoved: toInt(m.savingsMoved), seen: m.seen === true };
    return out;
  },
  // Migrasi + validasi. Pemberitahuan (meta) hanya dibuat bila data lama berisi tabungan.
  build(data, withNotice = true) {
    const report = { invalid: 0, deduped: 0 };
    const { data: d, from } = this.migrate(data);
    const state = this.clean(d, report);
    let notice = false;
    if (withNotice && from < this.VERSION) {
      const moved = Object.values(Finance.balances(state, '9999-12-31').goals).reduce((a, b) => a + b, 0);
      if (moved > 0) { state.meta = { migratedFrom: from, savingsMoved: moved, seen: false }; notice = true; }
    }
    return { state, report, from, notice };
  },

  /* ---------- Baca / tulis ---------- */
  // Urutan: comon_v2, lalu comon_v1 (dimigrasi, v1 dibiarkan), lalu data awal
  load() {
    const attempt = key => {
      let raw = null;
      try {
        raw = localStorage.getItem(key);
        if (!raw) return false;
        const r = this.build(JSON.parse(raw));
        this.state = r.state;
        if (r.report.invalid) { this.recovered = true; if (key === this.KEY) this.backup(raw); }
        return true;
      } catch (e) {
        console.warn('Gagal membaca data ' + key, e);
        if (raw && key === this.KEY) this.backup(raw); // simpan salinan sebelum ditimpa
        this.recovered = true;
        return false;
      }
    };
    if (attempt(this.KEY)) return;
    if (attempt(this.LEGACY_KEY)) { this.save(); return; }
    this.state = this.defaults();
    this.save();
  },
  backup(raw) {
    try { localStorage.setItem(this.KEY + '_rusak_' + Date.now(), raw); this.recovered = true; }
    catch (e) { console.warn('Gagal membuat cadangan.', e); }
  },
  save() {
    try { localStorage.setItem(this.KEY, JSON.stringify(this.state)); }
    catch (e) { alert('Gagal menyimpan data ke LocalStorage.'); }
  },
  // Impor menerima v1 dan v2; ditolak seluruhnya bila ada entri tidak valid agar data lama tidak tertimpa sebagian
  replace(s) {
    const r = this.build(s);
    if (r.report.invalid) throw new Error('Ada data yang tidak valid (' + r.report.invalid + ' entri)');
    this.state = r.state; this.save();
  },
  reset() {
    this.state = this.empty(); this.save();
    try { localStorage.removeItem(this.LEGACY_KEY); } catch (e) { /* abaikan */ }
  },

  /* ---------- Bantuan ---------- */
  // ID tujuan untuk kategori tabungan; membuat tujuan nonaktif bila belum ada
  goalFor(category) {
    const id = this.goalIdFor(category), goals = this.state.goals;
    if (!goals.some(g => g.id === id)) goals.push(this.newGoal(category, goals.length + 1, 0, new Date().toISOString()));
    return id;
  }
};
if (typeof module !== 'undefined') module.exports = Store;
