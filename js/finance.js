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
      const budget = budgetFor(s, date), spent = dailySpent(s, date), bal = balances(s, date);
      const day = { budget, spent, surplusIn: 0, covered: 0, uncovered: 0 };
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

  const Finance = { isValidDate, dailyAllowance, budgetFor, balances, dailySpent, pendingDates, closeDays, reconcileDays, planAllocation, applyAllocation, transfer };
  if (typeof module !== 'undefined') module.exports = Finance;
  else root.Finance = Finance;
})(this);
