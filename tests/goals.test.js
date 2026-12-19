const test = require('node:test');
const assert = require('node:assert');
const F = require('../js/finance.js');

const NOW = '2026-12-18T00:00:00.000Z', TODAY = '2026-12-18';
const goal = (id, priority, target, active = true, createdAt = '2026-01-01') => ({ id, name: id.toUpperCase(), category: id.toUpperCase(), priority, target, active, createdAt });
const base = () => ({
  settings: { initialBalance: 1000000 }, transactions: [], ledger: [], closedDays: {}, goals: [],
  dailyBudget: { startDate: null, history: [], nonDailyCategories: ['Tagihan'] }
});
// Dana Sisa 500000; tujuan a (prioritas 1, target 200000), b (2, target 400000), c (3, nonaktif, target 100000)
const withSurplus = (amount = 500000) => {
  let s = base();
  s.goals = [goal('a', 1, 200000), goal('b', 2, 400000), goal('c', 3, 100000, false)];
  return F.transfer(s, { id: 'seed', from: 'available', to: 'surplus', amount }, TODAY, NOW);
};

test('P1 addGoal: prioritas terbawah, nama dan target divalidasi, ID ganda ditolak', () => {
  let s = F.addGoal(base(), { id: 'g_x', name: ' Liburan ', target: 5000000, deadline: '2027-06-01' }, NOW);
  assert.deepEqual(s.goals[0], { id: 'g_x', name: 'Liburan', category: 'Liburan', priority: 1, target: 5000000, active: true, createdAt: NOW, deadline: '2027-06-01' });
  s = F.addGoal(s, { id: 'g_y', name: 'Laptop' }, NOW);
  assert.equal(s.goals[1].priority, 2);
  assert.equal(s.goals[1].target, 0);
  assert.equal('deadline' in s.goals[1], false);
  assert.throws(() => F.addGoal(s, { id: 'g_x', name: 'Liburan' }, NOW), /sudah ada/);
  assert.throws(() => F.addGoal(s, { id: 'g_z', name: '  ' }, NOW), /wajib/);
  [-1, 1.5, NaN].forEach(t => assert.throws(() => F.addGoal(s, { id: 'g_z', name: 'Z', target: t }, NOW), /Target/));
  assert.throws(() => F.addGoal(s, { id: 'g_z', name: 'Z', deadline: '2027-02-30' }, NOW), /Batas waktu/);
  assert.equal(s.goals.length, 2); // state asal tidak berubah oleh pemanggilan yang ditolak
});

test('P2 updateGoal: ubah target, aktif, batas waktu; kosongkan batas waktu; validasi', () => {
  let s = F.addGoal(base(), { id: 'g_x', name: 'X', target: 100, deadline: '2027-01-01' }, NOW);
  s = F.updateGoal(s, 'g_x', { target: 900, active: false, deadline: '' });
  assert.deepEqual([s.goals[0].target, s.goals[0].active, 'deadline' in s.goals[0]], [900, false, false]);
  assert.throws(() => F.updateGoal(s, 'g_x', { target: -5 }), /Target/);
  assert.throws(() => F.updateGoal(s, 'tidak-ada', { target: 5 }), /tidak ditemukan/);
  assert.equal(s.goals[0].name, 'X');
});

test('P3 moveGoal: tukar urutan, nomor ulang 1..n, batas atas dan bawah tidak berubah', () => {
  let s = base();
  s.goals = [goal('a', 1, 0), goal('b', 2, 0), goal('c', 5, 0)]; // celah nomor
  s = F.moveGoal(s, 'c', -1);
  assert.deepEqual(F.sortedGoals(s).map(g => [g.id, g.priority]), [['a', 1], ['c', 2], ['b', 3]]);
  assert.equal(F.moveGoal(s, 'a', -1), s);   // sudah teratas
  assert.equal(F.moveGoal(s, 'b', 1), s);    // sudah terbawah
  assert.throws(() => F.moveGoal(s, 'zzz', 1), /tidak ditemukan/);
});

test('P4 goalProgress: saldo, sisa target, persentase dibatasi 0..100, urut prioritas', () => {
  let s = withSurplus(300000);
  s = F.applyAllocation(s, F.planAllocation(s, TODAY), 'x', TODAY, NOW);   // a 200000, b 100000
  const rows = F.goalProgress(s, TODAY);
  assert.deepEqual(rows.map(r => r.id), ['a', 'b', 'c']);
  const a = rows[0];
  assert.deepEqual([a.balance, a.remaining, a.pct], [200000, 0, 100]);
  assert.equal(rows[1].balance, 100000);
  assert.equal(rows[1].pct, 25);
});

test('P5 planAllocation: prioritas dulu, dibatasi target, tujuan nonaktif dilewati, ada sisa', () => {
  const plan = F.planAllocation(withSurplus(500000), TODAY);
  assert.deepEqual(plan.items, [{ goalId: 'a', amount: 200000 }, { goalId: 'b', amount: 300000 }]);
  assert.equal(plan.remaining, 0);
  const more = F.planAllocation(withSurplus(900000), TODAY);
  assert.deepEqual(more.items.map(i => i.amount), [200000, 400000]);
  assert.equal(more.remaining, 300000);           // c nonaktif: tidak ikut
  assert.deepEqual(F.planAllocation(withSurplus(1), TODAY).items, [{ goalId: 'a', amount: 1 }]);
});

test('P6 planAllocation: urutan mengikuti perpindahan prioritas dan target yang sudah terisi dilewati', () => {
  let s = F.moveGoal(withSurplus(500000), 'b', -1);   // b jadi prioritas 1
  assert.deepEqual(F.planAllocation(s, TODAY).items, [{ goalId: 'b', amount: 400000 }, { goalId: 'a', amount: 100000 }]);
  s = F.applyAllocation(s, F.planAllocation(s, TODAY), 'b1', TODAY, NOW);
  assert.deepEqual(F.planAllocation(s, TODAY).items, []);   // Dana Sisa habis
  assert.equal(F.planAllocation(s, TODAY).remaining, 0);
});

test('P7 applyAllocation: Dana Sisa turun, saldo tujuan naik, total tetap; entri tercatat per tujuan', () => {
  let s = withSurplus(500000);
  const before = F.balances(s, TODAY).total;
  s = F.applyAllocation(s, F.planAllocation(s, TODAY), 'al1', TODAY, NOW);
  const b = F.balances(s, TODAY);
  assert.deepEqual([b.surplus, b.goals.a, b.goals.b, b.total], [0, 200000, 300000, before]);
  const al = s.ledger.filter(e => e.kind === 'allocation');
  assert.deepEqual(al.map(e => [e.id, e.batchId, e.from, e.to, e.ref, e.amount]),
    [['al1:0', 'al1', 'surplus', 'goal:a', 'a', 200000], ['al1:1', 'al1', 'surplus', 'goal:b', 'b', 300000]]);
});

test('P8 applyAllocation ditolak: batch ganda, data berubah setelah pratinjau, hari tertunda', () => {
  const s0 = withSurplus(500000), plan = F.planAllocation(s0, TODAY);
  const s1 = F.applyAllocation(s0, plan, 'al1', TODAY, NOW);
  assert.throws(() => F.applyAllocation(s1, plan, 'al1', TODAY, NOW), /sudah diproses/);
  assert.throws(() => F.applyAllocation(s1, plan, 'al2', TODAY, NOW), /ulangi pratinjau/);
  const pend = F.activateBudget(s0, 3100000, '2026-12-10');
  assert.throws(() => F.applyAllocation(pend, F.planAllocation(pend, TODAY), 'al3', TODAY, NOW), /Tutup hari/);
  assert.equal(s0.ledger.length, 1);   // state asal tidak berubah
});

test('P9 hasil alokasi muncul di riwayat Dana Sisa sebagai pengeluaran dari Dana Sisa', () => {
  let s = withSurplus(500000);
  s = F.applyAllocation(s, F.planAllocation(s, TODAY), 'al1', TODAY, NOW);
  const h = F.surplusHistory(s);
  assert.deepEqual(h.map(r => [r.kind, r.delta, r.balance]), [['manual', 500000, 500000], ['allocation', -200000, 300000], ['allocation', -300000, 0]]);
});

test('P10 tarik dana dari tujuan ke Saldo Tersedia: dibatasi saldo tujuan', () => {
  let s = withSurplus(500000);
  s = F.applyAllocation(s, F.planAllocation(s, TODAY), 'al1', TODAY, NOW);
  const avail = F.balances(s, TODAY).available;
  s = F.transfer(s, { id: 'wd1', from: 'goal:b', to: 'available', amount: 100000 }, TODAY, NOW);
  assert.equal(F.balances(s, TODAY).goals.b, 200000);
  assert.equal(F.balances(s, TODAY).available, avail + 100000);
  assert.equal(s.ledger.at(-1).kind, 'withdraw');
  assert.throws(() => F.transfer(s, { id: 'wd2', from: 'goal:b', to: 'available', amount: 200001 }, TODAY, NOW), /tidak cukup/);
});

test('P11 saldo tujuan hasil alokasi ikut dipakai menutup belanja harian menurut prioritas terendah dulu', () => {
  let s = withSurplus(500000);
  s = F.applyAllocation(s, F.planAllocation(s, TODAY), 'al1', TODAY, NOW);   // a 200000, b 300000
  s = F.activateBudget(s, 3100000, '2026-12-10');
  s.transactions.push({ id: 'x', type: 'expense', category: 'Makanan', amount: 450000, date: '2026-12-10', name: 'x' }); // kelebihan 350000
  s = F.syncDays(s, '2026-12-11', NOW);
  const b = F.balances(s, '2026-12-11');
  assert.deepEqual([b.goals.b, b.goals.a], [0, 150000]);   // b (prioritas 2) habis dulu
  assert.equal(s.closedDays['2026-12-10'].coveredGoals, 350000);
});
