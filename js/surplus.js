/* surplus.js - halaman Dana Sisa: saldo, perpindahan manual, riwayat mutasi.
   Logika hitung ada di Finance (js/finance.js); berkas ini hanya mengurus tampilan dan penyimpanan. */
const Surplus = {
  KIND: {
    day_close: 'Sisa jatah harian', cover: 'Menutup kelebihan belanja', correction: 'Koreksi',
    allocation: 'Alokasi ke tujuan', manual: 'Perpindahan manual', withdraw: 'Penarikan dari tujuan'
  },
  place(k) {
    if (k === 'available') return 'Saldo Tersedia';
    if (k.startsWith('goal:')) { const g = Store.state.goals.find(x => x.id === k.slice(5)); return esc(g ? g.name : k.slice(5)); }
    return 'Dana Sisa';
  },
  render() {
    const s = Store.state, t = today(), bal = Finance.balances(s, t), rows = Finance.surplusHistory(s);
    const inn = rows.filter(r => r.delta > 0).reduce((a, r) => a + r.delta, 0), out = rows.filter(r => r.delta < 0).reduce((a, r) => a - r.delta, 0);
    const cards = [['Dana Sisa', bal.surplus, 'coin', 'amber'], ['Total Masuk', inn, 'down', 'green'], ['Total Keluar', out, 'up', 'red'], ['Saldo Tersedia', bal.available, 'wallet', 'blue']];
    $('sfCards').innerHTML = cards.map(([n, v, i, k]) => `<div class="card stat ${k}"><div class="ico"><i data-ic="${i}"></i></div><div><p>${n}</p><h2>${rp(v)}</h2></div></div>`).join('');
    $('sfHint').textContent = `Saldo Tersedia ${rp(bal.available)}, Dana Sisa ${rp(bal.surplus)}. Dana Sisa terisi dari sisa jatah harian setelah hari berakhir (aktifkan di menu Daily Budget).`;
    $('sfHist').innerHTML = rows.length ? [...rows].reverse().map(r => {
      const day = Finance.isValidDate(r.ref) ? ` - ${fmtDate(r.ref)}` : '';
      const who = r.delta > 0 ? 'dari ' + this.place(r.from) : 'ke ' + this.place(r.to);
      return `<tr><td>${fmtDate(r.date)}</td><td>${esc(this.KIND[r.kind] || r.kind)}${day}</td><td>${who}</td>
        <td class="r amt ${r.delta > 0 ? 'income' : 'expense'}">${r.delta > 0 ? '+' : '-'}${rp(Math.abs(r.delta))}</td><td class="r">${rp(r.balance)}</td></tr>`;
    }).join('') : '<tr><td colspan="5" class="empty">Belum ada mutasi Dana Sisa.</td></tr>';
    App.icons();
  },
  submit() {
    const v = Math.round(parseFloat($('sfAmount').value));
    if (!(v > 0)) return App.toast('Masukkan nominal yang valid');
    Daily.sync(); // pastikan hari lampau sudah ditutup sebelum memindahkan dana
    const [from, to] = $('sfDir').value === 'in' ? ['available', 'surplus'] : ['surplus', 'available'];
    try {
      Store.state = Finance.transfer(Store.state, { id: 'tf' + Date.now() + Math.random().toString(36).slice(2, 6), from, to, amount: v }, today());
    } catch (e) { return App.toast(e.message); }
    Store.save(); $('sfAmount').value = ''; App.render(); App.toast('Perpindahan dicatat');
  },
  bind() {
    $('sfSave').onclick = () => this.submit();
    $('sfAmount').addEventListener('keydown', e => { if (e.key === 'Enter') this.submit(); });
  }
};
