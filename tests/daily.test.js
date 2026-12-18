const test = require('node:test');
const assert = require('node:assert');
const F = require('../js/finance.js');

const base = () => ({
  settings: { initialBalance: 1000000 }, transactions: [], ledger: [], closedDays: {}, goals: [],
  dailyBudget: { startDate: null, history: [], nonDailyCategories: ['Tagihan'] }
});
const exp = (id, date, amount, category = 'Makanan') => ({ id, type: 'expense', category, amount, date, name: id });
const NOW = '2026-12-18T00:00:00.000Z';

test('D1 aktivasi: tanggal mulai = hari ini, riwayat berisi satu entri', () => {
  const s = F.activateBudget(base(), 3100000, '2026-12-10');
  assert.equal(s.dailyBudget.startDate, '2026-12-10');
  assert.deepEqual(s.dailyBudget.history, [{ from: '2026-12-10', monthly: 3100000 }]);
});

test('D2 aktivasi menolak nominal bukan integer, nol, negatif, dan aktivasi ganda; state asal tidak berubah', () => {
  const s = base();
  [0, -5, 1.5, NaN, '100'].forEach(v => assert.throws(() => F.activateBudget(s, v, '2026-12-10')));
  assert.throws(() => F.activateBudget(s, 1000, '2026-02-30'));
  assert.equal(s.dailyBudget.startDate, null);
  const on = F.activateBudget(s, 1000, '2026-12-10');
  assert.throws(() => F.activateBudget(on, 2000, '2026-12-11'), /sudah aktif/);
});

test('D3 ubah nominal menambah riwayat; hari lampau tetap memakai nominal lama', () => {
  let s = F.activateBudget(base(), 3100000, '2026-12-01');
  s = F.changeBudget(s, 6200000, '2026-12-10');
  assert.deepEqual(s.dailyBudget.history.map(h => h.monthly), [3100000, 6200000]);
  assert.equal(F.budgetFor(s, '2026-12-09'), 100000);
  assert.equal(F.budgetFor(s, '2026-12-10'), 200000);
  assert.equal(F.monthlyFor(s, '2026-12-09'), 3100000);
  assert.equal(F.monthlyFor(s, '2026-12-10'), 6200000);
});

test('D4 ubah nominal di hari yang sama mengganti entri hari itu; nominal sama ditolak; belum aktif ditolak', () => {
  let s = F.activateBudget(base(), 3100000, '2026-12-10');
  s = F.changeBudget(s, 6200000, '2026-12-10');
  assert.equal(s.dailyBudget.history.length, 1);
  assert.equal(s.dailyBudget.history[0].monthly, 6200000);
  assert.throws(() => F.changeBudget(s, 6200000, '2026-12-10'), /sama/);
  assert.throws(() => F.changeBudget(base(), 1000, '2026-12-10'), /belum aktif/);
});

test('D5 todayStatus: ok, near tepat 80%, over di atas 100%, pas 100% masih near', () => {
  const s = F.activateBudget(base(), 3100000, '2026-12-10'); // jatah 100000 per hari
  const at = amt => { const x = structuredClone(s); x.transactions.push(exp('a', '2026-12-10', amt)); return F.todayStatus(x, '2026-12-10'); };
  assert.equal(at(0).level, 'ok');
  assert.equal(at(79999).level, 'ok');
  assert.equal(at(80000).level, 'near');
  assert.equal(at(100000).level, 'near');
  assert.equal(at(100001).level, 'over');
  const o = at(130000);
  assert.deepEqual([o.budget, o.spent, o.left], [100000, 130000, -30000]);
});

test('D6 todayStatus: belum aktif atau sebelum tanggal mulai tidak aktif; Tagihan dan daily:false tidak dihitung', () => {
  assert.equal(F.todayStatus(base(), '2026-12-10').active, false);
  const s = F.activateBudget(base(), 3100000, '2026-12-10');
  assert.equal(F.todayStatus(s, '2026-12-09').active, false);
  s.transactions.push(exp('t', '2026-12-10', 500000, 'Tagihan'), { ...exp('n', '2026-12-10', 90000), daily: false }, exp('m', '2026-12-10', 25000));
  assert.equal(F.todayStatus(s, '2026-12-10').spent, 25000);
});

test('D7 dayHistory: hari tertutup + hari berjalan, terbaru dulu', () => {
  let s = F.activateBudget(base(), 3100000, '2026-12-10');
  s.transactions.push(exp('a', '2026-12-10', 40000), exp('b', '2026-12-12', 10000));
  s = F.syncDays(s, '2026-12-12', NOW);
  const h = F.dayHistory(s, '2026-12-12');
  assert.deepEqual(h.map(r => [r.date, r.open]), [['2026-12-12', true], ['2026-12-11', false], ['2026-12-10', false]]);
  assert.equal(h[2].surplusIn, 60000);
  assert.equal(h[0].spent, 10000);
  assert.deepEqual(F.dayHistory(base(), '2026-12-12'), []);
});

test('D8 syncDays aman dipanggil berkali-kali (tanpa penutupan ganda)', () => {
  let s = F.activateBudget(base(), 3100000, '2026-12-10');
  s = F.syncDays(s, '2026-12-14', NOW);
  const again = F.syncDays(s, '2026-12-14', '2026-12-19T00:00:00.000Z');
  assert.deepEqual(again, s);
  assert.equal(s.ledger.length, 4);
  assert.equal(F.balances(s, '2026-12-14').surplus, 400000);
});

test('D9 closeDays tidak menutup ganda bila ID close:<tanggal> sudah ada di ledger', () => {
  const s = F.activateBudget(base(), 3100000, '2026-12-10');
  s.ledger.push({ id: 'close:2026-12-10', date: '2026-12-10', amount: 100000, kind: 'day_close', ref: '2026-12-10', from: 'available', to: 'surplus', createdAt: NOW });
  const r = F.closeDays(s, '2026-12-11', NOW);
  assert.equal(r.ledger.filter(e => e.id === 'close:2026-12-10').length, 1);
  assert.equal(r.ledger.length, 1);
  assert.equal(r.closedDays['2026-12-10'].surplusIn, 100000);
  assert.equal(F.balances(r, '2026-12-11').surplus, 100000);
});

test('D10 ubah atau hapus transaksi lama: syncDays menambah koreksi, ledger lama tidak diubah', () => {
  let s = F.activateBudget(base(), 3100000, '2026-12-10');
  s.transactions.push(exp('a', '2026-12-10', 40000));
  s = F.syncDays(s, '2026-12-11', NOW);
  assert.equal(F.balances(s, '2026-12-11').surplus, 60000);
  const oldEntry = structuredClone(s.ledger[0]);
  s.transactions[0].amount = 70000;                       // ubah
  s = F.syncDays(s, '2026-12-11', NOW);
  assert.deepEqual(s.ledger[0], oldEntry);
  assert.equal(F.balances(s, '2026-12-11').surplus, 30000);
  assert.equal(s.closedDays['2026-12-10'].spent, 70000);
  s.transactions = [];                                    // hapus
  s = F.syncDays(s, '2026-12-11', NOW);
  assert.equal(F.balances(s, '2026-12-11').surplus, 100000);
  assert.equal(s.closedDays['2026-12-10'].surplusIn, 100000);
});

test('D11 uncovered: tanpa Dana Sisa dan tanpa tabungan, hanya dicatat; uncoveredSummary menjumlahkan', () => {
  let s = F.activateBudget(base(), 3100000, '2026-12-10');
  s.transactions.push(exp('a', '2026-12-10', 250000));     // jatah 100000, Dana Sisa 0
  s = F.syncDays(s, '2026-12-11', NOW);
  assert.equal(s.closedDays['2026-12-10'].uncovered, 150000);
  assert.equal(s.ledger.length, 0);                        // tidak ada perilaku tambahan
  assert.deepEqual(F.uncoveredSummary(s), { amount: 150000, days: 1, fromGoals: 0 });
  assert.deepEqual(F.uncoveredSummary(base()), { amount: 0, days: 0, fromGoals: 0 });
});

// Keadaan dengan dua tujuan tabungan: g_a prioritas 1 (penting), g_b prioritas 2
const withGoals = (a, b) => {
  const s = F.activateBudget(base(), 3100000, '2026-12-10'); // jatah 100000 per hari
  s.goals = [{ id: 'g_a', name: 'A', category: 'A', priority: 1, target: 0, active: true, createdAt: '2026-01-01' },
             { id: 'g_b', name: 'B', category: 'B', priority: 2, target: 0, active: true, createdAt: '2026-01-02' }];
  s.transactions.push({ id: 's1', type: 'saving', category: 'A', goalId: 'g_a', amount: a, date: '2026-12-01', name: 's1' },
                      { id: 's2', type: 'saving', category: 'B', goalId: 'g_b', amount: b, date: '2026-12-01', name: 's2' });
  return s;
};

test('D12 Dana Sisa tidak cukup: kekurangan diambil dari tabungan, saldo tujuan langsung berkurang', () => {
  let s = withGoals(100000, 100000);
  s.transactions.push(exp('a', '2026-12-10', 250000));      // kelebihan 150000, Dana Sisa 0
  s = F.syncDays(s, '2026-12-11', NOW);
  const d = s.closedDays['2026-12-10'];
  assert.deepEqual([d.covered, d.coveredGoals, d.uncovered], [0, 150000, 0]);
  const b = F.balances(s, '2026-12-11');
  assert.deepEqual([b.goals.g_b, b.goals.g_a], [0, 50000]); // prioritas terendah (g_b) habis dulu
  assert.equal(b.available, 1000000 - 200000 - 250000 + 150000);
  assert.equal(b.total, 1000000 - 250000);
  assert.deepEqual(F.uncoveredSummary(s), { amount: 0, days: 0, fromGoals: 150000 });
});

test('D13 Dana Sisa dipakai lebih dulu, tabungan hanya menutup sisanya', () => {
  let s = withGoals(100000, 100000);
  s.ledger.push({ id: 'seed', date: '2026-12-09', amount: 60000, kind: 'manual', from: 'available', to: 'surplus', createdAt: NOW });
  s.transactions.push(exp('a', '2026-12-10', 250000));
  s = F.syncDays(s, '2026-12-11', NOW);
  const d = s.closedDays['2026-12-10'];
  assert.deepEqual([d.covered, d.coveredGoals, d.uncovered], [60000, 90000, 0]);
  assert.equal(F.balances(s, '2026-12-11').surplus, 0);
});

test('D14 tabungan juga tidak cukup: sisanya uncovered dan hanya dicatat', () => {
  let s = withGoals(60000, 40000);
  s.transactions.push(exp('a', '2026-12-10', 250000));
  s = F.syncDays(s, '2026-12-11', NOW);
  const d = s.closedDays['2026-12-10'];
  assert.deepEqual([d.coveredGoals, d.uncovered], [100000, 50000]);
  const b = F.balances(s, '2026-12-11');
  assert.deepEqual([b.goals.g_a, b.goals.g_b], [0, 0]);
  assert.deepEqual(F.uncoveredSummary(s), { amount: 50000, days: 1, fromGoals: 100000 });
});

test('D15 belanja hari tertutup berkurang: tabungan dikembalikan lewat koreksi; sync idempoten', () => {
  let s = withGoals(100000, 100000);
  s.transactions.push(exp('a', '2026-12-10', 250000));
  s = F.syncDays(s, '2026-12-11', NOW);
  const first = structuredClone(s.ledger);
  s.transactions.find(t => t.id === 'a').amount = 150000;   // kelebihan menjadi 50000
  s = F.syncDays(s, '2026-12-11', NOW);
  assert.deepEqual(s.ledger.slice(0, first.length), first);  // ledger lama utuh
  const b = F.balances(s, '2026-12-11'), d = s.closedDays['2026-12-10'];
  assert.deepEqual([b.goals.g_b, b.goals.g_a], [50000, 100000]);
  assert.deepEqual([d.coveredGoals, d.uncovered], [50000, 0]);
  assert.deepEqual(F.syncDays(s, '2026-12-11', NOW), s);
  s.transactions = s.transactions.filter(t => t.id !== 'a'); // dihapus: semua kembali
  s = F.syncDays(s, '2026-12-11', NOW);
  const b2 = F.balances(s, '2026-12-11');
  assert.deepEqual([b2.goals.g_b, b2.goals.g_a], [100000, 100000]);
  assert.equal(s.closedDays['2026-12-10'].coveredGoals, 0);
});

test('D16 penutupan ganda dicegah juga untuk entri cover_goal yang sudah ada', () => {
  const s = withGoals(100000, 100000);
  s.transactions.push(exp('a', '2026-12-10', 250000));
  s.ledger.push({ id: 'close:2026-12-10:g_b', date: '2026-12-10', amount: 100000, kind: 'cover_goal', ref: '2026-12-10', from: 'goal:g_b', to: 'available', createdAt: NOW });
  const r = F.closeDays(s, '2026-12-11', NOW);
  assert.equal(r.ledger.length, 1);
  assert.deepEqual([r.closedDays['2026-12-10'].coveredGoals, r.closedDays['2026-12-10'].uncovered], [100000, 50000]);
});
