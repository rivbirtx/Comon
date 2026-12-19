/* goals.js - halaman Priority Goals: daftar tujuan, urutan prioritas, alokasi Dana Sisa dengan pratinjau.
   Logika hitung ada di Finance (js/finance.js); berkas ini hanya mengurus tampilan dan penyimpanan. */
const Goals = {
  plan: null,     // hasil pratinjau yang menunggu konfirmasi
  editing: null,  // id tujuan yang sedang diubah
  render() {
    const s = Store.state, t = today(), rows = Finance.goalProgress(s, t), bal = Finance.balances(s, t);
    const held = rows.reduce((a, r) => a + r.balance, 0), lack = rows.filter(r => r.active).reduce((a, r) => a + r.remaining, 0);
    const cards = [['Dana Sisa', bal.surplus, 'coin', 'amber'], ['Saldo Semua Tujuan', held, 'wallet', 'blue'],
      ['Tujuan Aktif', rows.filter(r => r.active).length, 'layers', 'green'], ['Kekurangan Target', lack, 'up', 'red']];
    $('glCards').innerHTML = cards.map(([n, v, i, k]) => `<div class="card stat ${k}"><div class="ico"><i data-ic="${i}"></i></div><div><p>${n}</p><h2>${n === 'Tujuan Aktif' ? v : rp(v)}</h2></div></div>`).join('');
    $('glBody').innerHTML = rows.length ? rows.map((r, i) => `<tr>
      <td>${r.priority}</td><td>${esc(r.name)}</td><td class="r">${rp(r.balance)}</td><td class="r">${r.target ? rp(r.target) : '-'}</td>
      <td class="goal-prog">${r.target ? `<div class="bar"><span style="width:${r.pct}%"></span></div>${r.pct.toFixed(0)}%` : '-'}</td>
      <td>${r.deadline ? fmtDate(r.deadline) : '-'}</td>
      <td><span class="pill ${r.active ? 'goal-on' : 'goal-off'}">${r.active ? 'Aktif' : 'Nonaktif'}</span></td>
      <td class="acts"><button class="icon-btn" data-up="${r.id}" title="Naikkan prioritas" ${i === 0 ? 'disabled' : ''}>&uarr;</button><button class="icon-btn" data-down="${r.id}" title="Turunkan prioritas" ${i === rows.length - 1 ? 'disabled' : ''}>&darr;</button><button class="icon-btn" data-edit="${r.id}" title="Ubah"><i data-ic="edit"></i></button></td></tr>`).join('')
      : '<tr><td colspan="8" class="empty">Belum ada tujuan. Tambahkan di bawah, atau catat transaksi tabungan.</td></tr>';
    const withdrawable = rows.filter(r => r.balance > 0);
    $('glWFrom').innerHTML = withdrawable.length ? withdrawable.map(r => `<option value="${esc(r.id)}">${esc(r.name)} (${rp(r.balance)})</option>`).join('') : '<option value="">Belum ada saldo tujuan</option>';
    $('glFormTitle').textContent = this.editing ? 'Ubah Tujuan' : 'Tambah Tujuan';
    $('glName').disabled = !!this.editing; $('glCancel').hidden = !this.editing;
    $('glSave').textContent = this.editing ? 'Simpan Perubahan' : 'Tambah Tujuan';
    if (this.plan && JSON.stringify(Finance.planAllocation(s, t)) !== JSON.stringify(this.plan)) this.plan = null; // data berubah: pratinjau lama tidak berlaku
    this.showPlan();
    App.icons();
  },
  showPlan() {
    const box = $('glPlan');
    box.hidden = !this.plan;
    if (!this.plan) return;
    const s = Store.state, t = today(), bal = Finance.balances(s, t), items = this.plan.items;
    const name = id => { const g = s.goals.find(x => x.id === id); return g ? g : { name: id, priority: '-' }; };
    $('glPlanBody').innerHTML = items.length ? items.map(it => { const g = name(it.goalId);
      return `<tr><td>${g.priority}</td><td>${esc(g.name)}</td><td class="r amt income">+${rp(it.amount)}</td><td class="r">${rp((bal.goals[it.goalId] || 0) + it.amount)}</td></tr>`; }).join('')
      : `<tr><td colspan="4" class="empty">${bal.surplus > 0 ? 'Tidak ada tujuan aktif dengan target yang belum terpenuhi.' : 'Dana Sisa kosong.'}</td></tr>`;
    $('glPlanRest').textContent = `Sisa Dana Sisa setelah alokasi: ${rp(this.plan.remaining)}`;
    $('glApply').hidden = !items.length;
  },
  preview() { Daily.sync(); this.plan = Finance.planAllocation(Store.state, today()); this.showPlan(); },
  apply() {
    Daily.sync();
    try { Store.state = Finance.applyAllocation(Store.state, this.plan, 'al' + Date.now() + Math.random().toString(36).slice(2, 6), today()); }
    catch (e) { this.plan = null; this.showPlan(); return App.toast(e.message); }
    this.plan = null; Store.save(); App.render(); App.toast('Dana Sisa dialokasikan ke tujuan');
  },
  resetForm() { this.editing = null; ['glName', 'glTarget', 'glDeadline'].forEach(id => { $(id).value = ''; }); $('glActive').value = '1'; },
  edit(id) {
    const g = Store.state.goals.find(x => x.id === id); if (!g) return;
    this.editing = id; $('glName').value = g.name; $('glTarget').value = g.target || ''; $('glDeadline').value = g.deadline || ''; $('glActive').value = g.active ? '1' : '0';
    this.render(); $('glTarget').focus();
  },
  save() {
    const target = $('glTarget').value === '' ? 0 : Math.round(parseFloat($('glTarget').value)), deadline = $('glDeadline').value, active = $('glActive').value === '1';
    try {
      if (this.editing) {
        Store.state = Finance.updateGoal(Store.state, this.editing, { target, active, deadline });
        if (this.editing === Store.goalIdFor('Tabungan')) Store.state.settings.savingsTarget = target; // tetap sama dengan Target Tabungan di menu Anggaran
      } else {
        const name = $('glName').value.trim();
        Store.state = Finance.addGoal(Store.state, { id: Store.goalIdFor(name), name, target, deadline, active });
      }
    } catch (e) { return App.toast(e.message); }
    const was = this.editing; this.resetForm(); Store.save(); App.render(); App.toast(was ? 'Tujuan diperbarui' : 'Tujuan ditambahkan');
  },
  move(id, dir) { try { Store.state = Finance.moveGoal(Store.state, id, dir); } catch (e) { return App.toast(e.message); } Store.save(); App.render(); },
  withdraw() {
    const id = $('glWFrom').value, v = Math.round(parseFloat($('glWAmt').value));
    if (!id) return App.toast('Belum ada saldo tujuan untuk ditarik');
    if (!(v > 0)) return App.toast('Masukkan nominal yang valid');
    Daily.sync();
    try { Store.state = Finance.transfer(Store.state, { id: 'wd' + Date.now() + Math.random().toString(36).slice(2, 6), from: 'goal:' + id, to: 'available', amount: v }, today()); }
    catch (e) { return App.toast(e.message); }
    Store.save(); $('glWAmt').value = ''; App.render(); App.toast('Dana ditarik ke Saldo Tersedia');
  },
  bind() {
    $('glPreview').onclick = () => this.preview();
    $('glApply').onclick = () => this.apply();
    $('glPlanCancel').onclick = () => { this.plan = null; this.showPlan(); };
    $('glSave').onclick = () => this.save();
    $('glCancel').onclick = () => { this.resetForm(); this.render(); };
    $('glWBtn').onclick = () => this.withdraw();
    $('glBody').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b || b.disabled) return;
      if (b.dataset.up) this.move(b.dataset.up, -1); else if (b.dataset.down) this.move(b.dataset.down, 1); else if (b.dataset.edit) this.edit(b.dataset.edit);
    });
  }
};
