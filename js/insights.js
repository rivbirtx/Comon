/* insights.js - wawasan keuangan otomatis dari data transaksi */
const Insights = {
  render(p) {
    const l = Dash.inPeriod(p), inc = sum(l.filter(t => t.type === 'income')), ex = l.filter(t => t.type === 'expense'),
      exp = sum(ex), sav = sum(l.filter(t => t.type === 'saving'));
    const dates = l.map(t => t.date).sort();
    let days = 1;
    // Bulan berjalan: bagi dengan hari yang sudah lewat, bukan sebulan penuh
    if (p) days = p === today().slice(0, 7) ? new Date().getDate() : new Date(+p.slice(0, 4), +p.slice(5), 0).getDate();
    else if (dates.length) days = Math.max(1, Math.round((new Date(dates[dates.length - 1]) - new Date(dates[0])) / 864e5) + 1);
    const top = CATS.expense.map(c => [c, sum(ex.filter(t => t.category === c))]).sort((a, b) => b[1] - a[1])[0];
    const rate = inc ? sav / inc * 100 : 0, ratio = inc ? exp / inc * 100 : 0;
    const per = p || today().slice(0, 7);
    const over = CATS.expense.filter(c => { const b = Store.state.budgets[c]; return b && sum(Tx.all().filter(t => t.type === 'expense' && t.category === c && t.date.startsWith(per))) > b; });
    const status = !inc ? ['Belum ada data', ''] : ratio <= 70 ? ['Sehat', 'good'] : ratio <= 100 ? ['Waspada', 'warn'] : ['Defisit', 'bad'];
    const box = (t, v, s, k = '') => `<div class="ins ${k}"><p>${t}</p><h4>${v}</h4><small>${s}</small></div>`;
    $('insights').innerHTML = [
      box('Status keuangan', status[0], inc ? `Pengeluaran ${ratio.toFixed(0)}% dari pemasukan` : 'Tambahkan pemasukan', status[1]),
      box('Rasio menabung', rate.toFixed(1) + '%', 'Tabungan terhadap pemasukan', rate >= 20 ? 'good' : rate >= 10 ? 'warn' : ''),
      box('Rata-rata pengeluaran harian', rp(exp / days), `Dihitung dari ${days} hari`),
      box('Kategori terbesar', top && top[1] ? top[0] : '-', top && top[1] ? rp(top[1]) : 'Belum ada pengeluaran'),
      box('Anggaran terlampaui', over.length + ' kategori', over.length ? over.join(', ') : 'Semua masih aman', over.length ? 'bad' : 'good')
    ].join('');
  }
};
