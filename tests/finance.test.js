const test = require('node:test');
const assert = require('node:assert');

// Lingkungan node: sediakan Finance dan localStorage palsu sebelum memuat storage.js
global.Finance = require('../js/finance.js');
const mem = new Map();
global.localStorage = {
  getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); },
  removeItem: k => { mem.delete(k); }
};
const Store = require('../js/storage.js');
const NOW = '2026-12-17T00:00:00.000Z';
const reset = () => mem.clear();

const v1 = (extra = {}) => ({
  settings: { name: 'Budi', theme: 'dark', initialBalance: 100000, savingsTarget: 5000000 },
  budgets: { Makanan: 1500000 },
  transactions: [
    { id: 'a1', name: 'Gaji', type: 'income', category: 'Gaji', amount: 3000000, date: '2026-12-01' },
    { id: 'a2', name: 'Makan', type: 'expense', category: 'Makanan', amount: 200000, date: '2026-12-02' },
    { id: 'a3', name: 'Nabung', type: 'saving', category: 'Tabungan', amount: 500000, date: '2026-12-03' },
    { id: 'a4', name: 'Darurat', type: 'saving', category: 'Dana Darurat', amount: 300000, date: '2026-12-04' }
  ], ...extra
});

test('M1 v1 dimigrasi ke v2, comon_v1 tetap ada sebagai cadangan', () => {
  reset();
  const raw = JSON.stringify(v1());
  localStorage.setItem('comon_v1', raw);
  Store.load();
  assert.equal(Store.state.schemaVersion, 2);
  assert.equal(localStorage.getItem('comon_v1'), raw);
  assert.equal(JSON.parse(localStorage.getItem('comon_v2')).schemaVersion, 2);
  assert.deepEqual(Store.state.ledger, []);
  assert.deepEqual(Store.state.closedDays, {});
  assert.deepEqual(Store.state.dailyBudget, { startDate: null, history: [], nonDailyCategories: ['Tagihan'] });
});

test('M2 tabungan lama menjadi tujuan per kategori, nonaktif; target Tabungan = savingsTarget', () => {
  const { state } = Store.build(v1());
  const byName = Object.fromEntries(state.goals.map(g => [g.name, g]));
  assert.deepEqual(Object.keys(byName).sort(), ['Dana Darurat', 'Tabungan']);
  assert.ok(state.goals.every(g => g.active === false));
  assert.equal(byName.Tabungan.target, 5000000);
  assert.equal(byName['Dana Darurat'].target, 0);
  const sv = state.transactions.filter(t => t.type === 'saving');
  assert.ok(sv.every(t => state.goals.some(g => g.id === t.goalId)));
  assert.equal(sv[0].goalId, byName.Tabungan.id);
});

test('M3 saldo tersedia berkurang, Total Saldo tidak berubah, pemberitahuan dibuat', () => {
  const r = Store.build(v1());
  const b = Finance.balances(r.state, '9999-12-31');
  assert.equal(b.total, 100000 + 3000000 - 200000);         // sama dengan rumus v1
  assert.equal(b.available, 100000 + 3000000 - 200000 - 800000);
  assert.equal(b.surplus, 0);
  assert.deepEqual(r.state.meta, { migratedFrom: 1, savingsMoved: 800000, seen: false });
  assert.equal(r.notice, true);
});

test('M4 tanpa tabungan: tidak ada pemberitahuan; target tetap dibuatkan tujuan', () => {
  const d = v1(); d.transactions = d.transactions.filter(t => t.type !== 'saving');
  const r = Store.build(d);
  assert.equal(r.state.meta, undefined);
  assert.equal(r.state.goals.length, 1);
  assert.equal(r.state.goals[0].target, 5000000);
});

test('M5 nominal dibulatkan, tanggal tidak valid dan nominal nol dibuang', () => {
  const d = v1();
  d.transactions.push(
    { id: 'x1', name: 'a', type: 'expense', category: 'Makanan', amount: 1000.6, date: '2026-12-05' },
    { id: 'x2', name: 'b', type: 'expense', category: 'Makanan', amount: 100, date: '2026-02-30' },
    { id: 'x3', name: 'c', type: 'expense', category: 'Makanan', amount: 0.2, date: '2026-12-05' });
  d.settings.initialBalance = 99999.5;
  const r = Store.build(d);
  assert.equal(r.state.transactions.find(t => t.id === 'x1').amount, 1001);
  assert.ok(!r.state.transactions.some(t => t.id === 'x2' || t.id === 'x3'));
  assert.equal(r.report.invalid, 2);
  assert.equal(r.state.settings.initialBalance, 100000);
});

test('M6 clean mempertahankan field v2 dan idempoten', () => {
  const s = {
    schemaVersion: 2, settings: { name: 'A', theme: 'light', initialBalance: 0, savingsTarget: 0 }, budgets: {},
    transactions: [
      { id: 't1', name: 'Gaji', type: 'income', category: 'Gaji', amount: 1000000, date: '2026-12-01' },
      { id: 't2', name: 'Sewa', type: 'expense', category: 'Lainnya', amount: 500000, date: '2026-12-01', daily: false },
      { id: 't3', name: 'Nabung', type: 'saving', category: 'Tabungan', amount: 100000, date: '2026-12-01', goalId: 'g1' }],
    dailyBudget: { startDate: '2026-12-01', history: [{ from: '2026-12-01', monthly: 1500000 }], nonDailyCategories: ['Tagihan', 'Sewa'] },
    closedDays: { '2026-12-01': { budget: 48388, spent: 0, surplusIn: 48388, covered: 0, uncovered: 0 } },
    ledger: [{ id: 'close:2026-12-01', date: '2026-12-01', amount: 48388, kind: 'day_close', from: 'available', to: 'surplus', ref: '2026-12-01', createdAt: NOW }],
    goals: [{ id: 'g1', name: 'Laptop', category: 'Elektronik', priority: 2, target: 3000000, active: true, createdAt: NOW, deadline: '2027-06-30' }]
  };
  const c = Store.clean(s, undefined, NOW);
  assert.equal(c.transactions[1].daily, false);
  assert.equal(c.transactions[2].goalId, 'g1');
  assert.deepEqual(c.dailyBudget, s.dailyBudget);
  assert.deepEqual(c.closedDays, s.closedDays);
  assert.deepEqual(c.ledger, s.ledger);
  assert.deepEqual(c.goals, s.goals);
  assert.deepEqual(Store.clean(c, undefined, NOW), c);
});

test('M7 impor menerima v1 dan v2', () => {
  reset();
  Store.replace(v1());
  assert.equal(Store.state.schemaVersion, 2);
  assert.equal(Store.state.meta.savingsMoved, 800000);
  const exported = JSON.parse(JSON.stringify(Store.state));
  Store.replace(exported);
  assert.deepEqual(Store.state, exported);
});

test('M8 impor ditolak bila ada entri tidak valid atau versi lebih baru; state lama utuh', () => {
  reset(); Store.replace(v1());
  const before = JSON.stringify(Store.state);
  const badTx = v1(); badTx.transactions.push({ id: 'z', type: 'expense', amount: 5, date: '2026-13-01' });
  assert.throws(() => Store.replace(badTx), /tidak valid/);
  const badLedger = JSON.parse(before);
  badLedger.ledger = [{ id: 'l1', date: '2026-12-01', amount: -5, kind: 'manual', from: 'available', to: 'surplus' }];
  assert.throws(() => Store.replace(badLedger), /tidak valid/);
  assert.throws(() => Store.replace({ ...JSON.parse(before), schemaVersion: 3 }), /lebih baru/);
  assert.throws(() => Store.replace({ foo: 1 }), /Format/);
  assert.equal(JSON.stringify(Store.state), before);
});

test('M9 ID transaksi ganda digabung bila identik, diberi ID baru bila berbeda', () => {
  const d = v1();
  d.transactions.push({ ...d.transactions[0] }, { ...d.transactions[1], amount: 1 });
  const r = Store.build(d);
  assert.equal(r.report.deduped, 1);
  assert.equal(r.state.transactions.length, 5);
  assert.equal(new Set(r.state.transactions.map(t => t.id)).size, 5);
});

test('M10 v2 rusak: salinan disimpan, lalu jatuh ke comon_v1', () => {
  reset();
  localStorage.setItem('comon_v1', JSON.stringify(v1()));
  localStorage.setItem('comon_v2', '{rusak');
  Store.recovered = false; Store.load();
  assert.equal(Store.state.transactions.length, 4);
  assert.ok([...mem.keys()].some(k => k.startsWith('comon_v2_rusak_')));
  assert.equal(Store.recovered, true);
});

test('M11 data awal valid v2, ada demo, tanpa pemberitahuan', () => {
  reset(); Store.load();
  assert.equal(Store.state.schemaVersion, 2);
  assert.equal(Store.state.meta, undefined);
  assert.ok(Store.state.transactions.every(t => t.demo));
  assert.equal(Store.state.goals.length, 1);
  assert.deepEqual(Store.clean(Store.state, undefined, NOW).transactions, Store.state.transactions);
});

test('M12 reset menghasilkan struktur v2 dan menghapus comon_v1', () => {
  reset(); localStorage.setItem('comon_v1', JSON.stringify(v1()));
  Store.load(); Store.reset();
  assert.deepEqual(Store.state, Store.empty());
  assert.equal(localStorage.getItem('comon_v1'), null);
  assert.deepEqual(JSON.parse(localStorage.getItem('comon_v2')), Store.empty());
});

test('M13 goalFor membuat tujuan nonaktif sekali saja', () => {
  Store.state = Store.empty();
  const id = Store.goalFor('Investasi');
  assert.equal(Store.goalFor('Investasi'), id);
  assert.equal(Store.state.goals.length, 1);
  assert.equal(Store.state.goals[0].active, false);
});

test('M14 hasil migrasi dapat dipakai Finance (tutup hari, alokasi)', () => {
  const d = v1();
  const { state } = Store.build(d);
  state.dailyBudget = { startDate: '2026-12-10', history: [{ from: '2026-12-10', monthly: 3100000 }], nonDailyCategories: ['Tagihan'] };
  const closed = Finance.closeDays(state, '2026-12-11', NOW);
  assert.equal(closed.closedDays['2026-12-10'].surplusIn, 100000);
  state.goals.find(g => g.name === 'Tabungan').active = true;
  const c2 = Finance.closeDays(state, '2026-12-11', NOW);
  const done = Finance.applyAllocation(c2, Finance.planAllocation(c2, '2026-12-11'), 'b1', '2026-12-11', NOW);
  assert.equal(Finance.balances(done, '2026-12-11').total, Finance.balances(c2, '2026-12-11').total);
});
