const test = require('node:test');
const assert = require('node:assert');
const F = require('../js/finance.js');

const NOW = '2026-12-18T00:00:00.000Z';
const base = () => ({
  settings: { initialBalance: 1000000 }, transactions: [], ledger: [], closedDays: {}, goals: [],
  dailyBudget: { startDate: null, history: [], nonDailyCategories: ['Tagihan'] }
});
const TODAY = '2026-12-18';

test('S1 surplusHistory kosong bila ledger kosong', () => {
  assert.deepEqual(F.surplusHistory(base()), []);
});

test('S2 surplusHistory: saldo berjalan sama dengan balances; entri tanpa Dana Sisa dilewati', () => {
  let s = base();
  s.goals = [{ id: 'g_a', name: 'A', category: 'A', priority: 1, target: 0, active: true, createdAt: '2026-01-01' }];
  s.transactions.push({ id: 's1', type: 'saving', category: 'A', goalId: 'g_a', amount: 100000, date: '2026-12-01', name: 's1' });
  s = F.transfer(s, { id: 'm1', from: 'available', to: 'surplus', amount: 300000 }, TODAY, NOW);
  s = F.transfer(s, { id: 'm2', from: 'surplus', to: 'available', amount: 50000 }, TODAY, NOW);
  s = F.transfer(s, { id: 'm3', from: 'goal:g_a', to: 'available', amount: 20000 }, TODAY, NOW); // tidak menyentuh Dana Sisa
  const h = F.surplusHistory(s);
  assert.deepEqual(h.map(r => [r.id, r.delta, r.balance]), [['m1', 300000, 300000], ['m2', -50000, 250000]]);
  assert.equal(h[h.length - 1].balance, F.balances(s, TODAY).surplus);
  assert.equal(h[0].kind, 'manual');
});

test('S3 surplusHistory mencakup entri penutupan hari dan koreksi', () => {
  let s = F.activateBudget(base(), 3100000, '2026-12-10');
  s.transactions.push({ id: 'a', type: 'expense', category: 'Makanan', amount: 40000, date: '2026-12-10', name: 'a' });
  s = F.syncDays(s, '2026-12-11', NOW);
  s.transactions[0].amount = 70000;
  s = F.syncDays(s, '2026-12-11', NOW);
  const h = F.surplusHistory(s);
  assert.deepEqual(h.map(r => [r.kind, r.delta]), [['day_close', 60000], ['correction', -30000]]);
  assert.equal(h[1].balance, 30000);
  assert.equal(h[1].balance, F.balances(s, '2026-12-11').surplus);
});

test('S4 transfer ke Dana Sisa: saldo tersedia berkurang, total tetap', () => {
  const s = F.transfer(base(), { id: 'm1', from: 'available', to: 'surplus', amount: 250000 }, TODAY, NOW);
  const b = F.balances(s, TODAY);
  assert.deepEqual([b.available, b.surplus, b.total], [750000, 250000, 1000000]);
});

test('S5 transfer ditolak: melebihi saldo, bukan integer positif, ID ganda; state asal tidak berubah', () => {
  const s = base();
  assert.throws(() => F.transfer(s, { id: 'm1', from: 'surplus', to: 'available', amount: 1 }, TODAY, NOW), /tidak cukup/);
  assert.throws(() => F.transfer(s, { id: 'm1', from: 'available', to: 'surplus', amount: 1000001 }, TODAY, NOW), /tidak cukup/);
  [0, -1, 1.5, NaN].forEach(v => assert.throws(() => F.transfer(s, { id: 'm1', from: 'available', to: 'surplus', amount: v }, TODAY, NOW)));
  const ok = F.transfer(s, { id: 'm1', from: 'available', to: 'surplus', amount: 100 }, TODAY, NOW);
  assert.throws(() => F.transfer(ok, { id: 'm1', from: 'available', to: 'surplus', amount: 100 }, TODAY, NOW), /sudah diproses/);
  assert.deepEqual(s.ledger, []);
});

test('S6 Dana Sisa hasil transfer ikut dipakai menutup kelebihan belanja harian', () => {
  let s = F.activateBudget(base(), 3100000, '2026-12-10'); // jatah 100000
  s = F.transfer(s, { id: 'm1', from: 'available', to: 'surplus', amount: 80000 }, '2026-12-10', NOW);
  s.transactions.push({ id: 'a', type: 'expense', category: 'Makanan', amount: 150000, date: '2026-12-10', name: 'a' });
  s = F.syncDays(s, '2026-12-11', NOW);
  const d = s.closedDays['2026-12-10'];
  assert.deepEqual([d.covered, d.coveredGoals, d.uncovered], [50000, 0, 0]);
  assert.equal(F.balances(s, '2026-12-11').surplus, 30000);
  assert.deepEqual(F.surplusHistory(s).map(r => [r.kind, r.delta, r.balance]), [['manual', 80000, 80000], ['cover', -50000, 30000]]);
});
