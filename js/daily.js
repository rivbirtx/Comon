/* daily.js - halaman Daily Budget: aktivasi, status hari ini, peringatan, riwayat harian.
   Logika hitung ada di Finance (js/finance.js); berkas ini hanya mengurus tampilan dan penyimpanan. */
const Daily = {
  // Tutup hari lampau dan sesuaikan hari tertutup yang belanjanya berubah. True bila ada yang berubah.
  sync() {
    const next = Finance.syncDays(Store.state, today());
    if (JSON.stringify(next) === JSON.stringify(Store.state)) return false;
    Store.state = next; Store.save();
    return true;
  },
  status(c) {
    if (c.open) return '<span class="pill daily-open">Berjalan</span>';
    if (c.uncovered > 0) return '<span class="pill daily-bad">Belum tertutup</span>';
    if (c.coveredGoals > 0) return '<span class="pill daily-warn">Ditutup tabungan</span>';
    if (c.covered > 0) return '<span class="pill daily-warn">Ditutup Dana Sisa</span>';
    if (c.surplusIn > 0) return '<span class="pill daily-ok">Sisa ke Dana Sisa</span>';
    return '<span class="pill">Pas</span>';
  },
  render() {
    const s = Store.state, t = today(), db = s.dailyBudget, on = !!db.startDate;
    const st = Finance.todayStatus(s, t), cur = Finance.monthlyFor(s, t);
    $('dbFormTitle').textContent = on ? 'Ubah Nominal Anggaran' : 'Aktifkan Anggaran Harian';
    $('dbSave').textContent = on ? 'Simpan Perubahan' : 'Aktifkan';
    $('dbMonthly').placeholder = on ? String(cur) : 'mis. 3000000';
    $('dbHint').textContent = on
      ? `Anggaran bulanan saat ini ${rp(cur)}, aktif sejak ${fmtDate(db.startDate)}. Perubahan berlaku mulai hari ini; hari yang sudah ditutup tidak berubah.`
      : `Mulai berlaku hari ini (${fmtDate(t)}). Jatah harian = anggaran bulanan dibagi jumlah hari pada bulan itu. Tagihan tidak dihitung sebagai pengeluaran harian.`;
    $('dbBody').hidden = !on;
    if (!on) return;

    const un = Finance.uncoveredSummary(s), alerts = [];
    if (st.level === 'over') alerts.push(['bad', `Pengeluaran hari ini melewati jatah sebesar ${rp(st.spent - st.budget)}.`]);
    else if (st.level === 'near') alerts.push(['warn', `Pengeluaran hari ini sudah ${Math.floor(st.pct)}% dari jatah harian.`]);
    if (un.fromGoals > 0) alerts.push(['warn', `Dana Sisa tidak cukup, sehingga saldo tabungan terpakai ${rp(un.fromGoals)} untuk menutup kelebihan belanja (lihat riwayat).`]);
    if (un.amount > 0) alerts.push(['bad', `Dana Sisa dan saldo tabungan tidak cukup menutup kelebihan belanja sebesar ${rp(un.amount)} pada ${un.days} hari (lihat riwayat). Kekurangan ini hanya dicatat.`]);
    $('dbAlerts').innerHTML = alerts.map(([k, m]) => `<div class="daily-alert ${k}" role="alert">${m}</div>`).join('');

    const surplus = Finance.balances(s, t).surplus;
    const cards = [['Jatah Hari Ini', st.budget, 'wallet', 'blue'], ['Pengeluaran Hari Ini', st.spent, 'up', 'red'],
      ['Sisa Hari Ini', st.left, 'down', st.left < 0 ? 'red' : 'green'], ['Dana Sisa', surplus, 'coin', 'amber']];
    $('dbCards').innerHTML = cards.map(([n, v, i, k]) => `<div class="card stat ${k}"><div class="ico"><i data-ic="${i}"></i></div><div><p>${n}</p><h2>${rp(v)}</h2></div></div>`).join('');
    const bar = st.level === 'over' ? 'bad' : st.level === 'near' ? 'warn' : '';
    $('dbBar').className = 'bar ' + bar;
    $('dbBar').firstElementChild.style.width = Math.min(100, st.pct) + '%';
    $('dbBarNote').textContent = st.budget ? `${st.pct.toFixed(0)}% dari jatah harian terpakai` : 'Jatah harian Rp0';

    const rows = Finance.dayHistory(s, t);
    $('dbHist').innerHTML = rows.length ? rows.map(c => `<tr><td>${fmtDate(c.date)}</td><td class="r">${rp(c.budget)}</td><td class="r">${rp(c.spent)}</td>
      <td class="r">${c.surplusIn ? rp(c.surplusIn) : '-'}</td><td class="r">${c.covered ? rp(c.covered) : '-'}</td><td class="r">${c.coveredGoals ? rp(c.coveredGoals) : '-'}</td><td class="r">${c.uncovered ? rp(c.uncovered) : '-'}</td><td>${this.status(c)}</td></tr>`).join('')
      : '<tr><td colspan="8" class="empty">Belum ada riwayat.</td></tr>';
    App.icons();
  },
  submit() {
    const v = Math.round(parseFloat($('dbMonthly').value));
    if (!(v > 0)) return App.toast('Masukkan nominal bulanan yang valid');
    const apply = () => {
      const on = !!Store.state.dailyBudget.startDate;
      try { Store.state = on ? Finance.changeBudget(Store.state, v, today()) : Finance.activateBudget(Store.state, v, today()); }
      catch (e) { return App.toast(e.message); }
      Store.save(); $('dbMonthly').value = ''; App.render();
      App.toast(on ? 'Nominal anggaran diperbarui' : 'Anggaran harian diaktifkan');
    };
    // Data demonstrasi harus hilang dulu, supaya tidak ikut dihitung sebagai belanja harian
    if (!Store.state.dailyBudget.startDate && Tx.all().some(x => x.demo)) {
      App.confirm('Data demonstrasi harus dihapus sebelum anggaran harian diaktifkan. Hapus data demonstrasi dan aktifkan sekarang?', () => { App.clearDemo(); apply(); });
    } else apply();
  },
  bind() {
    $('dbSave').onclick = () => this.submit();
    $('dbMonthly').addEventListener('keydown', e => { if (e.key === 'Enter') this.submit(); });
    // Tab yang dibiarkan terbuka melewati tengah malam: tutup hari saat kembali ke aplikasi
    document.addEventListener('visibilitychange', () => { if (!document.hidden && this.sync()) App.render(); });
  }
};
