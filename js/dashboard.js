/* dashboard.js - ringkasan, grafik, tabungan, anggaran, laporan */
const COLORS = ['#2563EB', '#F59E0B', '#8B5CF6', '#EC4899', '#14B8A6', '#F97316', '#64748B', '#A3A3A3'];
const monthLabel = m => new Date(m + '-01T00:00:00').toLocaleDateString('id-ID', { month: 'short', year: 'numeric' });
const sum = l => l.reduce((s, t) => s + t.amount, 0);

const Dash = {
  cash: null, cat: null,
  inPeriod(p) { return Tx.all().filter(t => !p || t.date.slice(0, 7) === p); },
  upto(p) { return Tx.all().filter(t => !p || t.date.slice(0, 7) <= p); },
  summary(p) {
    const inc = sum(this.inPeriod(p).filter(t => t.type === 'income'));
    const exp = sum(this.inPeriod(p).filter(t => t.type === 'expense'));
    // Total Saldo = tersedia + Dana Sisa + saldo semua tujuan (tabungan tidak hilang dari total)
    const bal = Finance.balances(Store.state, p ? p + '-31' : '9999-12-31');
    const saving = Object.values(bal.goals).reduce((a, b) => a + b, 0);
    return { inc, exp, balance: bal.total, available: bal.available, saving };
  },
  months() { return [...new Set(Tx.all().map(t => t.date.slice(0, 7)))].sort(); },
  cards(s) {
    const c = [['Total Saldo', s.balance, 'wallet', 'blue', `Tersedia ${rp(s.available)}`], ['Total Pemasukan', s.inc, 'down', 'green'], ['Total Pengeluaran', s.exp, 'up', 'red'], ['Total Tabungan', s.saving, 'coin', 'amber']];
    $('cards').innerHTML = c.map(([n, v, i, k, sub]) => `<div class="card stat ${k}"><div class="ico"><i data-ic="${i}"></i></div><div><p>${n}</p><h2>${rp(v)}</h2>${sub ? `<p>${sub}</p>` : ''}</div></div>`).join('');
  },
  chartTheme() {
    const dark = document.documentElement.dataset.theme === 'dark';
    Chart.defaults.color = dark ? '#94A3B8' : '#64748B';
    Chart.defaults.borderColor = dark ? '#334155' : '#E2E8F0';
    Chart.defaults.font.family = 'Inter, sans-serif';
  },
  charts(p) {
    if (typeof Chart === 'undefined') {
      // Canvas disembunyikan (bukan dihapus) agar render berikutnya tidak error
      const c = $('cashChart');
      if (!c.hidden) { c.hidden = true; c.insertAdjacentHTML('afterend', '<p class="empty">Chart.js gagal dimuat (cek koneksi internet).</p>'); }
      return;
    }
    this.chartTheme();
    const ms = this.months().slice(-6);
    const inc = ms.map(m => sum(Tx.all().filter(t => t.type === 'income' && t.date.startsWith(m))));
    const exp = ms.map(m => sum(Tx.all().filter(t => t.type === 'expense' && t.date.startsWith(m))));
    const cd = { labels: ms.map(monthLabel), datasets: [{ label: 'Pemasukan', data: inc, backgroundColor: '#16A34A', borderRadius: 6 }, { label: 'Pengeluaran', data: exp, backgroundColor: '#DC2626', borderRadius: 6 }] };
    const opt = { responsive: true, maintainAspectRatio: false, plugins: { tooltip: { callbacks: { label: c => `${c.dataset.label}: ${rp(c.parsed.y)}` } } }, scales: { y: { ticks: { callback: v => 'Rp' + (v / 1e6) + ' jt' } } } };
    if (this.cash) { this.cash.destroy(); }
    this.cash = new Chart($('cashChart'), { type: 'bar', data: cd, options: opt });

    const ex = this.inPeriod(p).filter(t => t.type === 'expense');
    const cats = CATS.expense, vals = cats.map(c => sum(ex.filter(t => t.category === c))), total = vals.reduce((a, b) => a + b, 0);
    if (this.cat) this.cat.destroy();
    this.cat = new Chart($('catChart'), { type: 'doughnut', data: { labels: cats, datasets: [{ data: vals, backgroundColor: COLORS, borderWidth: 0 }] },
      options: { responsive: true, maintainAspectRatio: false, cutout: '65%', plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => `${c.label}: ${rp(c.parsed)} (${total ? (c.parsed / total * 100).toFixed(1) : 0}%)` } } } } });
    $('catLegend').innerHTML = cats.map((c, i) => `<li><span class="dot" style="background:${COLORS[i]}"></span>${c}<b>${rp(vals[i])}</b><em>${total ? (vals[i] / total * 100).toFixed(1) : '0.0'}%</em></li>`).join('');
  },
  savingBox(el, saving) {
    const tg = Store.state.settings.savingsTarget || 0, pct = tg ? Math.min(100, saving / tg * 100) : 0;
    el.innerHTML = `<div class="sv"><div><p class="muted">Total tabungan</p><h2>${rp(saving)}</h2></div><div class="r"><p class="muted">Target tabungan</p><h2>${tg ? rp(tg) : '-'}</h2></div></div>
      <div class="bar"><span style="width:${pct}%"></span></div><p class="muted">${tg ? `Tercapai ${(saving / tg * 100).toFixed(1)}%` : 'Belum ada target. Atur di menu Anggaran.'}${tg && saving >= tg ? ' - Target tercapai!' : ''}</p>`;
  },
  budgets(p) {
    const per = p || today().slice(0, 7);
    $('budNote').textContent = `Batas bulanan dibandingkan dengan pengeluaran bulan ${monthLabel(per)}.`;
    $('budGrid').innerHTML = CATS.expense.map(c => {
      const b = Store.state.budgets[c] || 0, sp = sum(Tx.all().filter(t => t.type === 'expense' && t.category === c && t.date.startsWith(per)));
      const pct = b ? sp / b * 100 : 0;
      return `<div class="bud"><div class="row-h"><b>${c}</b><span class="${pct > 100 ? 'over' : 'muted'}">${rp(sp)} / ${b ? rp(b) : 'belum diatur'}</span></div>
        <div class="bar ${pct > 100 ? 'bad' : pct > 80 ? 'warn' : ''}"><span style="width:${Math.min(100, pct)}%"></span></div>
        <input type="number" min="0" step="10000" value="${b || ''}" placeholder="Batas (Rp)" data-bud="${c}"></div>`;
    }).join('');
  },
  report() {
    const ms = this.months().reverse(); let ti = 0, te = 0, ts = 0;
    $('repBody').innerHTML = ms.length ? ms.map(m => {
      const l = Tx.all().filter(t => t.date.startsWith(m)), i = sum(l.filter(t => t.type === 'income')), e = sum(l.filter(t => t.type === 'expense')), s = sum(l.filter(t => t.type === 'saving'));
      ti += i; te += e; ts += s;
      return `<tr><td>${monthLabel(m)}</td><td class="r amt income">${rp(i)}</td><td class="r amt expense">${rp(e)}</td><td class="r"><b>${rp(i - e)}</b></td><td class="r">${rp(s)}</td></tr>`;
    }).join('') : '<tr><td colspan="5" class="empty">Belum ada data.</td></tr>';
    $('repFoot').innerHTML = ms.length ? `<tr><td><b>Total</b></td><td class="r amt income">${rp(ti)}</td><td class="r amt expense">${rp(te)}</td><td class="r"><b>${rp(ti - te)}</b></td><td class="r">${rp(ts)}</td></tr>` : '';
  },
  render(p, view) {
    const s = this.summary(p);
    this.cards(s);
    this.charts(p);
    this.savingBox($('saveBox'), s.saving);
    this.savingBox($('saveBox2'), s.saving);
    Tx.fill($('recentBody'), Tx.sorted(this.inPeriod(p)).slice(0, 5), 'Belum ada transaksi pada periode ini.');
    this.budgets(p); this.report(); Insights.render(p);
  }
};
