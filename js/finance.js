/* finance.js - logika keuangan murni (tanpa DOM). Semua nominal integer Rupiah.
   Fungsi tidak mengubah state masukan; yang mengubah data mengembalikan state baru. */
(function (root) {
  'use strict';

  const pad = n => String(n).padStart(2, '0');
  const utc = s => new Date(s + 'T00:00:00Z');

  // Tanggal harus benar-benar ada di kalender
  const isValidDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    !isNaN(utc(s)) && utc(s).toISOString().slice(0, 10) === s;

  const nextDay = s => { const d = utc(s); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };

  // Jatah harian: sisa pembagian diberikan Rp1 ke tanggal-tanggal awal
  function dailyAllowance(monthly, date) {
    const [y, m, d] = date.split('-').map(Number);
    const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return Math.floor(monthly / days) + (d <= monthly % days ? 1 : 0);
  }

  // Jatah pada suatu tanggal menurut riwayat anggaran
  function budgetFor(state, date) {
    const h = state.dailyBudget.history.filter(x => x.from <= date).sort((a, b) => a.from.localeCompare(b.from)).pop();
    return h ? dailyAllowance(h.monthly, date) : 0;
  }

  // upto membatasi transaksi; ledger selalu dihitung penuh karena ditulis berurutan
  function balances(state, upto) {
    const b = { available: state.settings.initialBalance, surplus: 0, goals: {} };
    const add = (key, v) => {
      if (key.startsWith('goal:')) { const id = key.slice(5); b.goals[id] = (b.goals[id] || 0) + v; }
      else b[key] += v;
    };
    state.transactions.filter(t => t.date <= upto).forEach(t => {
      if (t.type === 'income') add('available', t.amount);
      else if (t.type === 'expense') add('available', -t.amount);
      else if (t.type === 'saving') { add('available', -t.amount); add('goal:' + (t.goalId || t.category), t.amount); }
    });
    state.ledger.forEach(e => { add(e.from, -e.amount); add(e.to, e.amount); });
    b.total = b.available + b.surplus + Object.values(b.goals).reduce((s, v) => s + v, 0);
    return b;
  }

  function dailySpent(state, date) {
    const skip = state.dailyBudget.nonDailyCategories;
    return state.transactions
      .filter(t => t.type === 'expense' && t.date === date && t.daily !== false && !skip.includes(t.category))
      .reduce((s, t) => s + t.amount, 0);
  }

  function pendingDates(state, today) {
    const out = [], start = state.dailyBudget.startDate;
    if (!start) return out;
    for (let d = start; d < today; d = nextDay(d)) if (!state.closedDays[d]) out.push(d);
    return out;
  }

  function entry(state, fields, now) {
    state.ledger.push({ createdAt: now, ...fields });
  }

  // Urutan pengambilan dari tujuan tabungan: prioritas paling rendah (angka terbesar) lebih dulu
  function drawFromGoals(state, goalBal, need) {
    const meta = id => state.goals.find(g => g.id === id) || { priority: 0, createdAt: '' };
    const order = Object.keys(goalBal).filter(id => goalBal[id] > 0)
      .sort((a, b) => meta(b).priority - meta(a).priority || meta(b).createdAt.localeCompare(meta(a).createdAt) || a.localeCompare(b));
    const items = []; let rest = need;
    order.forEach(id => { const amount = Math.min(rest, goalBal[id]); if (amount > 0) { items.push({ goalId: id, amount }); rest -= amount; } });
    return { items, total: need - rest };
  }

  // Tutup semua hari lampau, berurutan. Aman dipanggil berkali-kali.
  // Belanja melewati jatah ditutup dari Dana Sisa, lalu dari saldo tujuan tabungan; sisanya dicatat uncovered.
  function closeDays(state, today, now = new Date().toISOString()) {
    const s = structuredClone(state);
    pendingDates(s, today).forEach(date => {
      const budget = budgetFor(s, date), spent = dailySpent(s, date), prefix = 'close:' + date;
      const day = { budget, spent, surplusIn: 0, covered: 0, coveredGoals: 0, uncovered: 0 };
      const done = s.ledger.filter(e => e.id === prefix || e.id.startsWith(prefix + ':'));
      if (done.length) { // penutupan sudah ada di ledger (mis. dari impor): pakai ulang, jangan menambah entri
        const sumOf = k => done.filter(e => e.kind === k).reduce((a, e) => a + e.amount, 0);
        day.surplusIn = sumOf('day_close'); day.covered = sumOf('cover'); day.coveredGoals = sumOf('cover_goal');
        day.uncovered = Math.max(0, spent - budget - day.covered - day.coveredGoals);
        s.closedDays[date] = day;
        return;
      }
      const bal = balances(s, date);
      if (spent <= budget) {
        day.surplusIn = Math.max(0, Math.min(budget - spent, bal.available));
        if (day.surplusIn) entry(s, { id: prefix, date, amount: day.surplusIn, kind: 'day_close', ref: date, from: 'available', to: 'surplus' }, now);
      } else {
        const need = spent - budget;
        day.covered = Math.min(need, bal.surplus);
        if (day.covered) entry(s, { id: prefix, date, amount: day.covered, kind: 'cover', ref: date, from: 'surplus', to: 'available' }, now);
        const draw = drawFromGoals(s, bal.goals, need - day.covered);
        draw.items.forEach(it => entry(s, {
          id: `${prefix}:${it.goalId}`, date, amount: it.amount, kind: 'cover_goal', ref: date, from: 'goal:' + it.goalId, to: 'available'
        }, now));
        day.coveredGoals = draw.total;
        day.uncovered = need - day.covered - draw.total;
      }
      s.closedDays[date] = day;
    });
    return s;
  }

  const DAY_KINDS = ['day_close', 'cover', 'cover_goal', 'correction'];

  // Bila belanja pada hari tertutup berubah, hitung ulang hasil penutupan hari itu dan tambahkan
  // entri koreksi untuk selisihnya (ledger lama tidak diubah).
  function reconcileDays(state, today, now = new Date().toISOString()) {
    const s = structuredClone(state);
    Object.keys(s.closedDays).sort().forEach(date => {
      const day = s.closedDays[date], spent = dailySpent(s, date);
      if (spent === day.spent) return;
      // Efek hari ini pada tiap wadah (surplus, goal:<id>) menurut ledger
      const cur = {};
      s.ledger.filter(e => e.ref === date && DAY_KINDS.includes(e.kind)).forEach(e => {
        [[e.from, -e.amount], [e.to, e.amount]].forEach(([k, v]) => { if (k !== 'available') cur[k] = (cur[k] || 0) + v; });
      });
      const bal = balances(s, today);
      const have = k => k === 'surplus' ? bal.surplus : bal.goals[k.slice(5)] || 0;
      const base = k => have(k) - (cur[k] || 0); // saldo wadah tanpa efek hari ini
      const baseAvail = bal.available + Object.values(cur).reduce((a, b) => a + b, 0);
      const want = {};
      if (spent <= day.budget) want.surplus = Math.max(0, Math.min(day.budget - spent, baseAvail));
      else {
        const need = spent - day.budget, fromS = Math.min(need, Math.max(0, base('surplus')));
        want.surplus = -fromS;
        const gb = {}; Object.keys(bal.goals).forEach(id => { gb[id] = Math.max(0, base('goal:' + id)); });
        drawFromGoals(s, gb, need - fromS).items.forEach(it => { want['goal:' + it.goalId] = -it.amount; });
      }
      const keys = [...new Set([...Object.keys(cur), ...Object.keys(want)])];
      const diffs = keys.map(k => [k, (want[k] || 0) - (cur[k] || 0)]).filter(([, d]) => d).sort((a, b) => a[1] - b[1]);
      let avail = bal.available; const net = { ...cur };
      diffs.forEach(([k, d]) => { // selisih negatif (mengembalikan ke available) dikerjakan dulu
        const amount = d > 0 ? Math.min(d, Math.max(0, avail)) : Math.min(-d, Math.max(0, have(k)));
        if (!amount) return;
        entry(s, {
          id: `corr:${date}:${s.ledger.length}`, date: today, amount, kind: 'correction', ref: date,
          from: d > 0 ? 'available' : k, to: d > 0 ? k : 'available'
        }, now);
        avail += d > 0 ? -amount : amount; net[k] = (net[k] || 0) + (d > 0 ? amount : -amount);
      });
      const ns = net.surplus || 0, ng = -Object.keys(net).filter(k => k.startsWith('goal:')).reduce((a, k) => a + net[k], 0);
      Object.assign(day, {
        spent, surplusIn: Math.max(0, ns), covered: Math.max(0, -ns), coveredGoals: Math.max(0, ng),
        uncovered: Math.max(0, spent - day.budget - Math.max(0, -ns) - Math.max(0, ng))
      });
    });
    return s;
  }

  // Tutup hari lampau, lalu sesuaikan hari tertutup yang belanjanya berubah. Mengembalikan state baru.
  function syncDays(state, today, now = new Date().toISOString()) {
    return reconcileDays(closeDays(state, today, now), today, now);
  }

  // Nominal bulanan yang berlaku pada suatu tanggal (0 bila belum aktif)
  function monthlyFor(state, date) {
    const h = state.dailyBudget.history.filter(x => x.from <= date).sort((a, b) => a.from.localeCompare(b.from)).pop();
    return h ? h.monthly : 0;
  }

  const checkMonthly = m => { if (!Number.isSafeInteger(m) || m <= 0) throw new Error('Nominal bulanan harus bilangan bulat di atas nol'); };

  // Aktifkan anggaran harian; berlaku sejak today
  function activateBudget(state, monthly, today) {
    checkMonthly(monthly);
    if (!isValidDate(today)) throw new Error('Tanggal tidak valid');
    if (state.dailyBudget.startDate) throw new Error('Anggaran harian sudah aktif');
    const s = structuredClone(state);
    s.dailyBudget.startDate = today;
    s.dailyBudget.history = [{ from: today, monthly }];
    return s;
  }

  // Ubah nominal: berlaku mulai today; hari yang sudah ditutup tidak berubah (menyimpan budget-nya sendiri)
  function changeBudget(state, monthly, today) {
    checkMonthly(monthly);
    if (!isValidDate(today)) throw new Error('Tanggal tidak valid');
    if (!state.dailyBudget.startDate) throw new Error('Anggaran harian belum aktif');
    if (monthlyFor(state, today) === monthly) throw new Error('Nominal sama dengan yang sedang berlaku');
    const s = structuredClone(state), h = s.dailyBudget.history, same = h.find(x => x.from === today);
    if (same) same.monthly = monthly; else h.push({ from: today, monthly });
    h.sort((a, b) => a.from.localeCompare(b.from));
    return s;
  }

  // Status hari berjalan. level: ok | near (>=80% jatah) | over (melewati jatah)
  function todayStatus(state, date) {
    const db = state.dailyBudget;
    if (!db.startDate || date < db.startDate) return { active: false, budget: 0, spent: 0, left: 0, pct: 0, level: 'ok' };
    const budget = budgetFor(state, date), spent = dailySpent(state, date);
    const level = spent > budget ? 'over' : budget > 0 && spent * 100 >= budget * 80 ? 'near' : 'ok';
    return { active: true, budget, spent, left: budget - spent, pct: budget ? spent / budget * 100 : 0, level };
  }

  // Riwayat harian terbaru dulu: hari tertutup (closedDays) + hari berjalan (open: true)
  function dayHistory(state, today) {
    const rows = Object.keys(state.closedDays).map(date => ({ date, open: false, ...state.closedDays[date] }));
    const st = todayStatus(state, today);
    if (st.active && !state.closedDays[today]) rows.push({ date: today, open: true, budget: st.budget, spent: st.spent, surplusIn: 0, covered: 0, uncovered: 0 });
    return rows.sort((a, b) => b.date.localeCompare(a.date));
  }

  // Mutasi Dana Sisa menurut urutan ledger, dengan saldo Dana Sisa setelah tiap mutasi.
  // delta > 0: masuk ke Dana Sisa; delta < 0: keluar dari Dana Sisa.
  function surplusHistory(state) {
    let balance = 0;
    const rows = [];
    state.ledger.forEach(e => {
      const delta = (e.to === 'surplus' ? e.amount : 0) - (e.from === 'surplus' ? e.amount : 0);
      if (!delta) return;
      balance += delta;
      rows.push({ id: e.id, date: e.date, kind: e.kind, ref: e.ref, from: e.from, to: e.to, delta, balance });
    });
    return rows;
  }

  // Belanja berlebih yang tidak tertutup (Dana Sisa dan tabungan habis) + jumlah hari, dan total yang diambil dari tabungan
  function uncoveredSummary(state) {
    const days = Object.values(state.closedDays).filter(d => d.uncovered > 0);
    return {
      amount: days.reduce((s, d) => s + d.uncovered, 0), days: days.length,
      fromGoals: Object.values(state.closedDays).reduce((s, d) => s + (d.coveredGoals || 0), 0)
    };
  }

  // Urutan tujuan: angka prioritas kecil = lebih penting
  const byPriority = (a, b) => a.priority - b.priority || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
  const sortedGoals = state => [...state.goals].sort(byPriority);

  // Tujuan beserta saldo dan progress, urut prioritas
  function goalProgress(state, today) {
    const bal = balances(state, today);
    return sortedGoals(state).map(g => {
      const balance = bal.goals[g.id] || 0;
      return {
        id: g.id, name: g.name, category: g.category, priority: g.priority, active: g.active, target: g.target,
        deadline: g.deadline || '', balance, remaining: Math.max(0, g.target - balance),
        pct: g.target > 0 ? Math.max(0, Math.min(100, balance / g.target * 100)) : 0
      };
    });
  }

  // Progress tabungan dari tujuan aktif. Hanya tujuan aktif yang punya target (> 0) masuk hitungan persen;
  // `outside` = saldo tujuan lain (nonaktif atau tanpa target) yang tidak ikut dihitung. goals = tujuan aktif, urut prioritas.
  function savingsProgress(state, upto) {
    const all = goalProgress(state, upto), active = all.filter(g => g.active), measured = active.filter(g => g.target > 0);
    const balance = measured.reduce((s, g) => s + g.balance, 0), target = measured.reduce((s, g) => s + g.target, 0);
    return {
      balance, target, pct: target > 0 ? Math.max(0, Math.min(100, balance / target * 100)) : 0,
      reached: target > 0 && balance >= target, outside: all.reduce((s, g) => s + g.balance, 0) - balance, goals: active
    };
  }

  // Ringkasan per bulan (YYYY-MM, urut naik) untuk laporan.
  // surplusIn/surplusOut: mutasi Dana Sisa dari ledger (tanggal entri, sama dengan riwayat Dana Sisa).
  // coveredGoals/uncovered: dari closedDays menurut tanggal hari yang ditutup (sudah termasuk koreksi).
  function monthlyFlow(state) {
    const by = {}, row = m => by[m] || (by[m] = { month: m, surplusIn: 0, surplusOut: 0, coveredGoals: 0, uncovered: 0 });
    surplusHistory(state).forEach(r => { const x = row(String(r.date).slice(0, 7)); if (r.delta > 0) x.surplusIn += r.delta; else x.surplusOut -= r.delta; });
    Object.keys(state.closedDays).forEach(date => {
      const d = state.closedDays[date], cg = d.coveredGoals || 0, un = d.uncovered || 0;
      if (!cg && !un) return;
      const x = row(date.slice(0, 7)); x.coveredGoals += cg; x.uncovered += un;
    });
    const months = Object.values(by).sort((a, b) => a.month.localeCompare(b.month));
    const totals = months.reduce((t, m) => ({
      surplusIn: t.surplusIn + m.surplusIn, surplusOut: t.surplusOut + m.surplusOut,
      coveredGoals: t.coveredGoals + m.coveredGoals, uncovered: t.uncovered + m.uncovered
    }), { surplusIn: 0, surplusOut: 0, coveredGoals: 0, uncovered: 0 });
    return { months, totals };
  }

  const checkTarget = t => { if (!Number.isSafeInteger(t) || t < 0) throw new Error('Target harus bilangan bulat, nol atau lebih'); };
  const checkDeadline = d => { if (d && !isValidDate(d)) throw new Error('Batas waktu tidak valid'); };

  // Tujuan baru ditaruh di prioritas paling bawah
  function addGoal(state, { id, name, target = 0, deadline = '', active = true }, now = new Date().toISOString()) {
    name = String(name || '').trim();
    if (!name) throw new Error('Nama tujuan wajib diisi');
    if (!id || state.goals.some(g => g.id === id)) throw new Error('Tujuan dengan nama itu sudah ada; ubah lewat tombol Edit');
    checkTarget(target); checkDeadline(deadline);
    const s = structuredClone(state);
    const g = { id, name, category: name, priority: s.goals.reduce((m, x) => Math.max(m, x.priority), 0) + 1, target, active: !!active, createdAt: now };
    if (deadline) g.deadline = deadline;
    s.goals.push(g);
    return s;
  }

  // Ubah target, status aktif, dan batas waktu ('' menghapus batas waktu)
  function updateGoal(state, id, patch) {
    if (!state.goals.some(g => g.id === id)) throw new Error('Tujuan tidak ditemukan');
    if (patch.target !== undefined) checkTarget(patch.target);
    if (patch.deadline !== undefined) checkDeadline(patch.deadline);
    const s = structuredClone(state), g = s.goals.find(x => x.id === id);
    if (patch.target !== undefined) g.target = patch.target;
    if (patch.active !== undefined) g.active = !!patch.active;
    if (patch.deadline !== undefined) { if (patch.deadline) g.deadline = patch.deadline; else delete g.deadline; }
    return s;
  }

  // Geser satu langkah: dir -1 = lebih penting, +1 = kurang penting. Prioritas dinomori ulang 1..n.
  function moveGoal(state, id, dir) {
    const order = sortedGoals(state).map(g => g.id), i = order.indexOf(id), j = i + (dir < 0 ? -1 : 1);
    if (i < 0) throw new Error('Tujuan tidak ditemukan');
    if (j < 0 || j >= order.length) return state;
    [order[i], order[j]] = [order[j], order[i]];
    const s = structuredClone(state);
    s.goals.forEach(g => { g.priority = order.indexOf(g.id) + 1; });
    return s;
  }

  function planAllocation(state, today) {
    const bal = balances(state, today);
    let rest = bal.surplus;
    const items = [];
    state.goals.filter(g => g.active)
      .sort(byPriority)
      .forEach(g => {
        const amount = Math.min(rest, g.target - (bal.goals[g.id] || 0));
        if (amount > 0) { items.push({ goalId: g.id, amount }); rest -= amount; }
      });
    return { items, remaining: rest };
  }

  // plan = hasil pratinjau; ditolak bila data sudah berubah atau batch sudah diproses
  function applyAllocation(state, plan, batchId, today, now = new Date().toISOString()) {
    if (state.ledger.some(e => e.batchId === batchId)) throw new Error('Alokasi ini sudah diproses');
    if (pendingDates(state, today).length) throw new Error('Tutup hari tertunda terlebih dahulu');
    if (JSON.stringify(planAllocation(state, today)) !== JSON.stringify(plan)) throw new Error('Data berubah, ulangi pratinjau');
    const s = structuredClone(state);
    plan.items.forEach((it, i) => entry(s, {
      id: `${batchId}:${i}`, batchId, date: today, amount: it.amount, kind: 'allocation',
      from: 'surplus', to: 'goal:' + it.goalId, ref: it.goalId
    }, now));
    return s;
  }

  // Perpindahan manual antar wadah, tidak boleh membuat wadah asal negatif
  function transfer(state, { id, from, to, amount }, today, now = new Date().toISOString()) {
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('Nominal harus bilangan bulat di atas nol');
    if (state.ledger.some(e => e.id === id)) throw new Error('Perpindahan ini sudah diproses');
    const bal = balances(state, today);
    const have = from.startsWith('goal:') ? bal.goals[from.slice(5)] || 0 : bal[from];
    if (amount > have) throw new Error('Saldo tidak cukup');
    const s = structuredClone(state);
    entry(s, { id, date: today, from, to, amount, kind: from.startsWith('goal:') ? 'withdraw' : 'manual' }, now);
    return s;
  }

  const Finance = { isValidDate, dailyAllowance, budgetFor, balances, dailySpent, pendingDates, closeDays, reconcileDays, syncDays, monthlyFor, activateBudget, changeBudget, todayStatus, dayHistory, uncoveredSummary, surplusHistory, sortedGoals, goalProgress, savingsProgress, monthlyFlow, addGoal, updateGoal, moveGoal, planAllocation, applyAllocation, transfer };
  if (typeof module !== 'undefined') module.exports = Finance;
  else root.Finance = Finance;
})(this);
