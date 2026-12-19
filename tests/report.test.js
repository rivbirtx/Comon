const test = require('node:test');
const assert = require('node:assert');
const F = require('../js/finance.js');

const NOW = '2026-12-02T00:00:00.000Z';
const TODAY = '2026-12-02';
const base = () => ({
  settings: { initialBalance: 1000000 }, transactions: [], ledger: [], closedDays: {}, goals: [],
  dailyBudget: { startDate: null, history: [], nonDailyCategories: ['Tagihan'] }
});
const goal = (id, priority, target, active = true) => ({ id, name: id.toUpperCase(), category: id.toUpperCase(), priority, target, active, createdAt: '2026-01-01' });
const sav = (id, goalId, amount, date) => ({ id, type: 'saving', category: goalId, goalId, amount, date, name: id });
const exp = (id, amount, date, category = 'Makanan') => ({ id, type: 'expense', category, amount, date, name: id });

test('R1 monthlyFlow kosong bila belum ada mutasi dan penutupan', () => {
  const r = F.monthlyFlow(base());
  assert.deepEqual(r.months, []);
  assert.deepEqual(r.totals, { surplusIn: 0, surplusOut: 0, coveredGoals: 0, uncovered: 0 });
});

test('R2 monthlyFlow: Dana Sisa masuk dan keluar dipisah per bulan menurut tanggal entri', () => {
  // Nov: 29 dan 30 (jatah 103333 per hari); Des: tanggal 1 (jatah 100000)
  let s = F.activateBudget(base(), 3100000, '2026-11-29');
  s = F.closeDays(s, TODAY, NOW);
  s = F.transfer(s, { id: 'm1', from: 'surplus', to: 'available', amount: 50000 }, TODAY, NOW);
  const r = F.monthlyFlow(s);
  assert.deepEqual(r.months.map(m => [m.month, m.surplusIn, m.surplusOut]), [['2026-11', 206666, 0], ['2026-12', 100000, 50000]]);
  assert.equal(r.totals.surplusIn, 306666);
  assert.equal(r.totals.surplusOut, 50000);
  // Selisih masuk dan keluar sama dengan saldo Dana Sisa
  assert.equal(r.totals.surplusIn - r.totals.surplusOut, F.balances(s, TODAY).surplus);
});

test('R3 monthlyFlow: tabungan terpakai dan belum tertutup, dan cocok dengan uncoveredSummary', () => {
  let s = base();
  s.goals = [goal('g_a', 1, 0)];
  s.transactions.push(sav('s1', 'g_a', 60000, '2026-11-01'), exp('e1', 150000, '2026-11-30'), exp('e2', 200000, '2026-12-01'));
  s = F.activateBudget(s, 3000000, '2026-11-30'); // Nov 100000/hari; Des 1 = 96775
  s = F.closeDays(s, TODAY, NOW);
  const r = F.monthlyFlow(s);
  assert.deepEqual(r.months.map(m => [m.month, m.coveredGoals, m.uncovered]), [['2026-11', 50000, 0], ['2026-12', 10000, 93225]]);
  const u = F.uncoveredSummary(s);
  assert.equal(r.totals.coveredGoals, u.fromGoals);
  assert.equal(r.totals.uncovered, u.amount);
  // Menutup belanja dari tabungan tidak menyentuh Dana Sisa
  assert.equal(r.totals.surplusIn, 0);
  assert.equal(r.totals.surplusOut, 0);
});

test('R4 monthlyFlow: total sama dengan Total Masuk/Keluar pada riwayat Dana Sisa', () => {
  let s = F.activateBudget(base(), 3100000, '2026-11-29');
  s = F.closeDays(s, TODAY, NOW);
  s = F.transfer(s, { id: 'm1', from: 'available', to: 'surplus', amount: 70000 }, TODAY, NOW);
  s = F.transfer(s, { id: 'm2', from: 'surplus', to: 'available', amount: 20000 }, TODAY, NOW);
  const h = F.surplusHistory(s);
  const inn = h.filter(r => r.delta > 0).reduce((a, r) => a + r.delta, 0), out = h.filter(r => r.delta < 0).reduce((a, r) => a - r.delta, 0);
  const t = F.monthlyFlow(s).totals;
  assert.equal(t.surplusIn, inn);
  assert.equal(t.surplusOut, out);
});

test('R5 monthlyFlow tidak mengubah state masukan', () => {
  let s = F.activateBudget(base(), 3100000, '2026-11-29');
  s = F.closeDays(s, TODAY, NOW);
  const before = JSON.stringify(s);
  F.monthlyFlow(s);
  assert.equal(JSON.stringify(s), before);
});

test('P1 savingsProgress: hanya tujuan aktif bertarget yang dihitung; sisanya masuk outside', () => {
  const s = base();
  s.goals = [goal('g_a', 1, 1000000), goal('g_b', 2, 500000), goal('g_c', 3, 800000, false), goal('g_d', 4, 0)];
  s.transactions.push(sav('t1', 'g_a', 250000, '2026-12-01'), sav('t2', 'g_b', 250000, '2026-12-01'),
    sav('t3', 'g_c', 30000, '2026-12-01'), sav('t4', 'g_d', 20000, '2026-12-01'));
  const p = F.savingsProgress(s, TODAY);
  assert.equal(p.balance, 500000);
  assert.equal(p.target, 1500000);
  assert.ok(Math.abs(p.pct - 100 / 3) < 1e-9);
  assert.equal(p.reached, false);
  assert.equal(p.outside, 50000);
  assert.deepEqual(p.goals.map(g => g.id), ['g_a', 'g_b', 'g_d']); // aktif, urut prioritas
});

test('P2 savingsProgress: tanpa tujuan, tanpa tujuan aktif, dan tanpa target', () => {
  const empty = F.savingsProgress(base(), TODAY);
  assert.deepEqual([empty.balance, empty.target, empty.pct, empty.reached, empty.outside, empty.goals.length], [0, 0, 0, false, 0, 0]);

  const s = base();
  s.goals = [goal('g_a', 1, 1000000, false), goal('g_d', 2, 0)];
  s.transactions.push(sav('t1', 'g_a', 40000, '2026-12-01'), sav('t2', 'g_d', 10000, '2026-12-01'));
  const p = F.savingsProgress(s, TODAY);
  assert.deepEqual([p.balance, p.target, p.pct, p.reached, p.outside], [0, 0, 0, false, 50000]);
  assert.deepEqual(p.goals.map(g => g.id), ['g_d']);
});

test('P3 savingsProgress: tercapai bila saldo >= target; persen dibatasi 0..100', () => {
  const s = base();
  s.goals = [goal('g_a', 1, 100000)];
  s.transactions.push(sav('t1', 'g_a', 150000, '2026-12-01'));
  let p = F.savingsProgress(s, TODAY);
  assert.equal(p.reached, true);
  assert.equal(p.pct, 100);
  assert.equal(p.balance, 150000);

  // Saldo tujuan negatif (kasus terbuka): persen tidak boleh negatif
  const n = base();
  n.goals = [goal('g_a', 1, 100000)];
  n.ledger.push({ id: 'x1', date: '2026-12-01', amount: 5000, kind: 'withdraw', from: 'goal:g_a', to: 'available', createdAt: NOW });
  p = F.savingsProgress(n, TODAY);
  assert.equal(p.balance, -5000);
  assert.equal(p.pct, 0);
  assert.equal(p.reached, false);
});

test('P4 savingsProgress mengikuti tanggal batas: transaksi setelahnya tidak dihitung', () => {
  const s = base();
  s.goals = [goal('g_a', 1, 1000000)];
  s.transactions.push(sav('t1', 'g_a', 100000, '2026-11-15'), sav('t2', 'g_a', 200000, '2026-12-10'));
  assert.equal(F.savingsProgress(s, '2026-11-30').balance, 100000);
  assert.equal(F.savingsProgress(s, '2026-12-31').balance, 300000);
});
