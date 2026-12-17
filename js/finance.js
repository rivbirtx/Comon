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

  // Tutup semua hari lampau, berurutan. Aman dipanggil berkali-kali.
  function closeDays(state, today, now = new Date().toISOString()) {
    const s = structuredClone(state);
    pendingDates(s, today).forEach(date => {
      const budget = budgetFor(s, date), spent = dailySpent(s, date);
      const day = { budget, spent, surplusIn: 0, covered: 0, uncovered: 0 };
      const done = s.ledger.find(e => e.id === 'close:' + date);
      if (done) { // entri penutupan sudah ada (mis. dari impor): pakai ulang, jangan menambah entri
        day.surplusIn = done.kind === 'day_close' ? done.amount : 0;
        day.covered = done.kind === 'cover' ? done.amount : 0;
        day.uncovered = Math.max(0, spent - budget - day.covered);
        s.closedDays[date] = day;
        return;
      }
      const bal = balances(s, date);
      if (spent <= budget) day.surplusIn = Math.max(0, Math.min(budget - spent, bal.available));
      else {
        day.covered = Math.min(spent - budget, bal.surplus);
        day.uncovered = spent - budget - day.covered; // tindak lanjut: keputusan 4
      }
      const amount = day.surplusIn || day.covered;
      if (amount) entry(s, {
        id: 'close:' + date, date, amount, kind: day.surplusIn ? 'day_close' : 'cover', ref: date,
        from: day.surplusIn ? 'available' : 'surplus', to: day.surplusIn ? 'surplus' : 'available'
      }, now);
      s.closedDays[date] = day;
    });
    return s;
  }

  // Bila belanja pada hari tertutup berubah, tambahkan entri koreksi (ledger lama tidak diubah)
  function reconcileDays(state, today, now = new Date().toISOString()) {
    const s = structuredClone(state);
    Object.keys(s.closedDays).sort().forEach(date => {
      const day = s.closedDays[date], spent = dailySpent(s, date);
      if (spent === day.spent) return;
      const moved = day.surplusIn - day.covered; // neto available ke surplus yang sudah terjadi
      const bal = balances(s, today);
      let delta = (day.budget - spent) - moved;
      delta = delta > 0 ? Math.min(delta, Math.max(0, bal.available)) : Math.max(delta, -bal.surplus);
      const net = moved + delta;
      if (delta) entry(s, {
        id: `corr:${date}:${s.ledger.length}`, date: today, amount: Math.abs(delta), kind: 'correction', ref: date,
        from: delta > 0 ? 'available' : 'surplus', to: delta > 0 ? 'surplus' : 'available'
      }, now);
      Object.assign(day, {
        spent, surplusIn: Math.max(0, net), covered: Math.max(0, -net),
        uncovered: Math.max(0, spent - day.budget - Math.max(0, -net))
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

  // Total belanja berlebih yang tidak tertutup Dana Sisa, dan jumlah harinya
  function uncoveredSummary(state) {
    const days = Object.values(state.closedDays).filter(d => d.uncovered > 0);
    return { amount: days.reduce((s, d) => s + d.uncovered, 0), days: days.length };
  }

  function planAllocation(state, today) {
    const bal = balances(state, today);
    let rest = bal.surplus;
    const items = [];
    state.goals.filter(g => g.active)
      .sort((a, b) => a.priority - b.priority || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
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

  const Finance = { isValidDate, dailyAllowance, budgetFor, balances, dailySpent, pendingDates, closeDays, reconcileDays, syncDays, monthlyFor, activateBudget, changeBudget, todayStatus, dayHistory, uncoveredSummary, planAllocation, applyAllocation, transfer };
  if (typeof module !== 'undefined') module.exports = Finance;
  else root.Finance = Finance;
})(this);
