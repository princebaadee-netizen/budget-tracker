'use strict';
/* Pocket Ledger: income, spending, recurring bills and savings goals.
   Frontend only. Everything is kept in this browser's localStorage. */
(() => {
  const KEY = 'pocket-ledger-v1';
  const SAVE = 'Savings';
  const EXPENSE_CATS = ['Food', 'Rent', 'Transport', 'Airtime & Data', 'Electricity', 'Generator fuel', 'School', 'Health', 'Entertainment', 'Other'];
  const INCOME_CATS = ['Business', 'Salary', 'Freelance', 'Allowance', 'Other'];
  const DEFAULT_LIMITS = {
    'Food': 90000, 'Rent': 60000, 'Transport': 35000, 'Airtime & Data': 12000, 'Electricity': 20000,
    'Generator fuel': 25000, 'School': 25000, 'Health': 15000, 'Entertainment': 20000, 'Other': 15000,
  };
  const CURRENCIES = {
    NGN: ['Nigerian naira', 'en-NG'], GHS: ['Ghanaian cedi', 'en-GH'], KES: ['Kenyan shilling', 'en-KE'],
    ZAR: ['South African rand', 'en-ZA'], USD: ['US dollar', 'en-US'], GBP: ['British pound', 'en-GB'], EUR: ['Euro', 'en-IE'],
  };

  /* ---------- small helpers ---------- */
  const $ = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const r2 = (n) => Math.round(n * 100) / 100;
  const uid = () => 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const nums = (s) => s.split('-').map(Number);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const addMonths = (key, delta) => { const [y, m] = nums(key); return keyOf(new Date(y, m - 1 + delta, 1)); };
  const monthLong = (key) => { const [y, m] = nums(key); return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }); };
  const monthShort = (key) => { const [y, m] = nums(key); return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'short' }); };
  const dayLabel = (s) => { const [y, m, d] = nums(s); return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
  const dueDate = (bill, key) => { const [y, m] = nums(key); return new Date(y, m - 1, bill.day); };
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  /* ---------- money formatting ---------- */
  let nf0, nf2, cf, sym = '';
  function setFormats(cur) {
    const loc = CURRENCIES[cur][1];
    try {
      nf0 = new Intl.NumberFormat(loc, { style: 'currency', currency: cur, minimumFractionDigits: 0, maximumFractionDigits: 0 });
      nf2 = new Intl.NumberFormat(loc, { style: 'currency', currency: cur, minimumFractionDigits: 2, maximumFractionDigits: 2 });
      cf = new Intl.NumberFormat(loc, { notation: 'compact', maximumFractionDigits: 1 });
      sym = (nf0.formatToParts(0).find((p) => p.type === 'currency') || { value: cur }).value;
    } catch (e) {
      nf0 = nf2 = { format: (n) => `${cur} ${n}` };
      cf = { format: String };
      sym = cur;
    }
  }
  const money = (n) => { n = r2(n); return Number.isInteger(n) ? nf0.format(n) : nf2.format(n); };
  const signed = (n) => (n < 0 ? '−' + money(-n) : money(n));
  const compact = (n) => (n === 0 ? '0' : sym + cf.format(n));

  /* ---------- data: example set, validation, storage ---------- */
  function mulberry32(a) {
    return () => {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function seedState() {
    const now = new Date();
    const rng = mulberry32(2026);
    const tx = [];
    let n = 0;
    const add = (type, d, cat, amount, note, extra) => {
      if (d > now) return;
      tx.push({ id: 's' + (++n), type, date: ymd(d), cat, amount, note, s: 1, ...extra });
    };
    const pick = (a) => a[Math.floor(rng() * a.length)];
    const rnd = (a, b) => Math.round((a + rng() * (b - a)) / 500) * 500;

    for (let k = 5; k >= 0; k--) {
      const y = new Date(now.getFullYear(), now.getMonth() - k, 1);
      const day = (d) => new Date(y.getFullYear(), y.getMonth(), d);
      add('income', day(1), 'Business', 450000, 'Business income');
      if (k % 2 === 0) add('income', day(14), 'Freelance', rnd(60000, 120000), 'Freelance project');
      add('expense', day(2), 'Rent', 60000, 'Rent', { bill: 'sb1' });
      add('expense', day(5), 'Electricity', rnd(14000, 21000), 'Prepaid token');
      if (k === 5 || k === 2) add('expense', day(8), 'School', 25000, 'Course materials');
      add('saving', day(3), SAVE, 25000, 'Emergency fund', { goal: 'sg1' });
      if (k % 2 === 1) add('saving', day(10), SAVE, 40000, 'Laptop', { goal: 'sg2' });
      [
        ['Food', 7, 3500, 14000, ['Market run', 'Groceries', 'Lunch', 'Suya', 'Provisions']],
        ['Transport', 8, 1000, 4500, ['Ride', 'Bus fare', 'Keke']],
        ['Airtime & Data', 2, 3000, 6000, ['Data bundle', 'Airtime']],
        ['Generator fuel', 3, 6000, 9000, ['Petrol for generator']],
        ['Health', 1, 3000, 9000, ['Pharmacy']],
        ['Entertainment', 2, 4000, 12000, ['Cinema', 'Outing']],
        ['Other', 2, 2000, 6000, ['Haircut', 'Laundry']],
      ].forEach(([cat, count, lo, hi, notes]) => {
        for (let i = 0; i < count; i++) add('expense', day(1 + Math.floor(rng() * 27)), cat, rnd(lo, hi), pick(notes));
      });
    }

    const first = keyOf(new Date(now.getFullYear(), now.getMonth() - 5, 1));
    const thisMonth = keyOf(now);
    const bills = [
      { id: 'sb1', name: 'Rent', amount: 60000, cat: 'Rent', day: 2, from: first, s: 1 },
      { id: 'sb2', name: 'TV subscription', amount: 9000, cat: 'Entertainment', day: 15, from: thisMonth, s: 1 },
      { id: 'sb3', name: 'Internet plan', amount: 15000, cat: 'Airtime & Data', day: 20, from: thisMonth, s: 1 },
    ];
    const goals = [
      { id: 'sg1', name: 'Emergency fund', target: 300000, due: keyOf(new Date(now.getFullYear(), now.getMonth() + 6, 1)), s: 1 },
      { id: 'sg2', name: 'Laptop', target: 450000, due: keyOf(new Date(now.getFullYear(), now.getMonth() + 4, 1)), s: 1 },
    ];
    return { v: 2, currency: 'NGN', budgets: { ...DEFAULT_LIMITS }, tx, bills, goals, sample: true };
  }

  function sanitize(o) {
    if (!o || typeof o !== 'object' || !Array.isArray(o.tx)) return null;
    const tx = [];
    for (const t of o.tx) {
      if (!t || !['expense', 'income', 'saving'].includes(t.type)) continue;
      const amount = Number(t.amount);
      if (!isFinite(amount) || amount <= 0 || amount > 1e12) continue;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(t.date))) continue;
      const cats = t.type === 'income' ? INCOME_CATS : t.type === 'saving' ? [SAVE] : EXPENSE_CATS;
      const item = {
        id: String(t.id || uid()), type: t.type, date: t.date,
        cat: cats.includes(t.cat) ? t.cat : cats[cats.length - 1],
        amount: r2(amount), note: String(t.note || '').slice(0, 80),
      };
      if (t.bill) item.bill = String(t.bill);
      if (t.goal) item.goal = String(t.goal);
      if (t.s) item.s = 1;
      tx.push(item);
    }
    const bills = [];
    for (const b of Array.isArray(o.bills) ? o.bills : []) {
      const amount = Number(b && b.amount), day = Number(b && b.day);
      if (!b || !b.name || !isFinite(amount) || amount <= 0 || !Number.isInteger(day) || day < 1 || day > 28) continue;
      const bill = {
        id: String(b.id || uid()), name: String(b.name).slice(0, 40), amount: r2(amount),
        cat: EXPENSE_CATS.includes(b.cat) ? b.cat : 'Other', day,
        from: /^\d{4}-\d{2}$/.test(String(b.from)) ? b.from : keyOf(new Date()),
      };
      if (b.s) bill.s = 1;
      bills.push(bill);
    }
    const goals = [];
    for (const g of Array.isArray(o.goals) ? o.goals : []) {
      const target = Number(g && g.target);
      if (!g || !g.name || !isFinite(target) || target <= 0) continue;
      const goal = {
        id: String(g.id || uid()), name: String(g.name).slice(0, 40), target: r2(target),
        due: /^\d{4}-(0[1-9]|1[0-2])$/.test(String(g.due)) ? g.due : '',
      };
      if (g.s) goal.s = 1;
      goals.push(goal);
    }
    const budgets = { ...DEFAULT_LIMITS };
    if (o.budgets && typeof o.budgets === 'object') {
      for (const c of EXPENSE_CATS) { const v = Number(o.budgets[c]); if (isFinite(v) && v >= 0) budgets[c] = r2(v); }
    }
    const anySample = tx.some((t) => t.s) || bills.some((b) => b.s) || goals.some((g) => g.s);
    return { v: 2, currency: CURRENCIES[o.currency] ? o.currency : 'NGN', budgets, tx, bills, goals, sample: !!o.sample && anySample };
  }

  let storageOk = true;
  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) { const s = sanitize(JSON.parse(raw)); if (s) return s; }
    } catch (e) { /* storage blocked or corrupt: fall through */ }
    return null;
  }
  function persist() {
    state.v = 2;
    try { localStorage.setItem(KEY, JSON.stringify(state)); storageOk = true; } catch (e) { storageOk = false; }
    $('storageNote').hidden = storageOk;
  }

  /* ---------- state ---------- */
  let state = load() || seedState();
  let view = keyOf(new Date());
  let entryType = 'expense';
  let editingTx = null, editingBill = null, editingGoal = null;
  const filt = { type: 'all', cat: 'all', q: '' };
  setFormats(state.currency);

  const findBill = (id) => state.bills.find((b) => b.id === id);
  const findGoal = (id) => state.goals.find((g) => g.id === id);

  function clearSample() {
    state.tx = state.tx.filter((t) => !t.s);
    state.bills = state.bills.filter((b) => !b.s);
    state.goals = state.goals.filter((g) => !g.s);
    state.sample = false;
  }
  const clearSampleIfNeeded = () => { if (state.sample) clearSample(); };
  // Touching an example bill or goal turns it (and its entries) into the user's own.
  function adoptBill(b) { if (!b.s) return; delete b.s; state.tx.forEach((t) => { if (t.bill === b.id) delete t.s; }); }
  function adoptGoal(g) { if (!g.s) return; delete g.s; state.tx.forEach((t) => { if (t.goal === g.id) delete t.s; }); }

  /* ---------- calculations ---------- */
  function stats(key) {
    let inc = 0, exp = 0, sav = 0;
    const by = {};
    for (const t of state.tx) {
      if (!t.date.startsWith(key)) continue;
      if (t.type === 'income') inc += t.amount;
      else if (t.type === 'saving') sav += t.amount;
      else { exp += t.amount; by[t.cat] = (by[t.cat] || 0) + t.amount; }
    }
    return { inc: r2(inc), exp: r2(exp), sav: r2(sav), by };
  }
  const level = (pct) => (pct > 100 ? 'over' : pct >= 80 ? 'warn' : '');
  const goalSaved = (id) => r2(state.tx.reduce((s, t) => s + (t.type === 'saving' && t.goal === id ? t.amount : 0), 0));

  function billStatus(b, key) {
    const paid = state.tx.find((t) => t.bill === b.id && t.date.startsWith(key));
    if (paid) return { kind: 'paid', label: `Paid ${dayLabel(paid.date)}`, tx: paid };
    const cur = keyOf(new Date());
    const due = dueDate(b, key);
    if (key > cur) return { kind: 'up', label: `Due ${dayLabel(ymd(due))}` };
    if (key < cur) return { kind: 'late', label: 'Not paid' };
    const t0 = new Date(); t0.setHours(0, 0, 0, 0);
    const diff = Math.round((due - t0) / 86400000);
    if (diff < 0) return { kind: 'late', label: `${plural(-diff, 'day')} overdue` };
    if (diff === 0) return { kind: 'soon', label: 'Due today' };
    if (diff <= 3) return { kind: 'soon', label: `Due in ${plural(diff, 'day')}` };
    return { kind: 'up', label: `Due ${dayLabel(ymd(due))}` };
  }

  /* ---------- render: header, banner, summary ---------- */
  const billStart = () => { const cur = keyOf(new Date()); return view < cur ? view : cur; };
  function renderHead() {
    $('monthLabel').textContent = monthLong(view);
    $('today').hidden = view === keyOf(new Date());
    $('banner').hidden = !state.sample;
    $('amountLabel').textContent = `Amount (${sym})`;
    $('bAmountLabel').textContent = `Amount (${sym})`;
    $('gTargetLabel').textContent = `Target (${sym})`;
    $('bFrom').textContent = editingBill ? '' : `A new bill starts in ${monthLong(billStart())}.`;
  }

  function renderSummary() {
    const s = stats(view);
    const bal = r2(s.inc - s.exp - s.sav);
    let lim = 0, used = 0;
    for (const c of EXPENSE_CATS) {
      const l = state.budgets[c] || 0;
      if (l > 0) { lim += l; used += s.by[c] || 0; }
    }
    const pct = lim > 0 ? Math.round((used / lim) * 100) : null;
    $('summary').innerHTML = `
      <div class="stat"><span class="lbl">Balance this month</span>
        <span class="num big ${bal < 0 ? 'neg' : ''}">${signed(bal)}</span>
        <span class="sub">Income minus spending and savings</span></div>
      <div class="stat"><span class="lbl">Income</span><span class="num mid pos">${money(s.inc)}</span></div>
      <div class="stat"><span class="lbl">Spent</span><span class="num mid">${money(s.exp)}</span></div>
      <div class="stat"><span class="lbl">Saved</span><span class="num mid sv">${money(s.sav)}</span></div>
      <div class="stat"><span class="lbl">Limits used</span>${pct === null
        ? '<span class="num mid">–</span><span class="sub">No limits set</span>'
        : `<span class="num mid ${pct > 100 ? 'neg' : ''}">${pct}%</span>
           <div class="meter"><i class="${level(pct)}" style="width:${Math.min(pct, 100)}%"></i></div>
           <span class="sub">${money(used)} of ${money(lim)}</span>`}</div>`;
  }

  /* ---------- render: monthly limits ---------- */
  function rowInfo(spent, limit) {
    if (!(limit > 0)) return { pct: 0, cls: '', note: 'No limit set', over: false };
    const pct = (spent / limit) * 100;
    return { pct, cls: level(pct), over: spent > limit, note: spent > limit ? `${money(spent - limit)} over` : `${money(limit - spent)} left` };
  }
  function renderBudgets() {
    const s = stats(view);
    let html = '<div class="phead"><h2 id="budgetTitle">Monthly limits</h2><span class="hint">Limits repeat every month. Edit one to change it.</span></div>';
    for (const c of EXPENSE_CATS) {
      const spent = r2(s.by[c] || 0), lim = state.budgets[c] || 0, ri = rowInfo(spent, lim);
      html += `<div class="brow" data-cat="${esc(c)}">
        <div class="bhead"><span class="bname">${esc(c)}</span>
          <span class="bnums"><span class="sp">${money(spent)}</span> of
            <input class="limit" type="text" inputmode="decimal" autocomplete="off" value="${lim || ''}" placeholder="No limit" aria-label="${esc(c)} monthly limit in ${esc(state.currency)}"></span></div>
        <div class="bar"><i class="${ri.cls}" style="width:${Math.min(ri.pct, 100)}%"></i></div>
        <div class="bnote ${ri.over ? 'over' : ''}">${ri.note}</div></div>`;
    }
    $('budgets').innerHTML = html;
  }
  function paintBudget(cat) {
    const row = [...document.querySelectorAll('.brow')].find((r) => r.dataset.cat === cat);
    if (!row) return;
    const ri = rowInfo(r2(stats(view).by[cat] || 0), state.budgets[cat] || 0);
    const bar = row.querySelector('.bar i');
    bar.className = ri.cls; bar.style.width = `${Math.min(ri.pct, 100)}%`;
    const note = row.querySelector('.bnote');
    note.className = `bnote ${ri.over ? 'over' : ''}`; note.textContent = ri.note;
  }

  /* ---------- render: recurring bills ---------- */
  function renderBills() {
    const list = state.bills.filter((b) => b.from <= view).sort((a, b) => a.day - b.day || a.name.localeCompare(b.name));
    const cur = keyOf(new Date());
    let paidSum = 0, unpaidSum = 0;
    const rows = list.map((b) => {
      const st = billStatus(b, view);
      if (st.kind === 'paid') paidSum += st.tx.amount; else unpaidSum += b.amount;
      const pay = st.kind === 'paid'
        ? `<button class="link" type="button" data-bact="unpay" data-id="${esc(b.id)}" aria-label="Undo payment of ${esc(b.name)}">Undo</button>`
        : view <= cur ? `<button class="btn small" type="button" data-bact="pay" data-id="${esc(b.id)}" aria-label="Mark ${esc(b.name)} as paid">Mark paid</button>` : '';
      return `<div class="bill">
        <div class="bl"><span class="bname">${esc(b.name)}</span><span class="bsub">${esc(b.cat)} · due on day ${b.day}</span></div>
        <span class="bamt num">${money(b.amount)}</span>
        <div class="bmeta"><span class="chip ${st.kind}">${esc(st.label)}</span>
          <span class="bact">${pay}
            <button class="link" type="button" data-bact="edit" data-id="${esc(b.id)}" aria-label="Edit ${esc(b.name)}">Edit</button>
            <button class="link" type="button" data-bact="del" data-id="${esc(b.id)}" aria-label="Remove ${esc(b.name)}">Remove</button></span></div>
      </div>`;
    });
    $('billsList').innerHTML = rows.length ? rows.join('')
      : `<p class="empty">No bills for ${esc(monthLong(view))}. Add rent, subscriptions or anything that repeats.</p>`;
    $('billsHint').textContent = !rows.length ? '' : unpaidSum > 0 ? `${money(unpaidSum)} still to pay` : 'All paid';
  }

  /* ---------- render: savings goals ---------- */
  function goalNote(g, saved) {
    if (saved >= g.target) return { text: 'Goal reached', late: false };
    const out = [`${Math.min(Math.floor((saved / g.target) * 100), 99)}% saved`];
    let late = false;
    if (g.due) {
      const now = new Date();
      const [y, m] = nums(g.due);
      const left = (y * 12 + (m - 1)) - (now.getFullYear() * 12 + now.getMonth()) + 1;
      if (left <= 0) { out.push(`past the ${monthLong(g.due)} deadline`); late = true; }
      else out.push(`by ${monthLong(g.due)}`, `needs ${money(Math.ceil((g.target - saved) / left))} a month`);
    }
    return { text: out.join(' · '), late };
  }
  function renderGoals() {
    $('goalsList').innerHTML = state.goals.length ? state.goals.map((g) => {
      const saved = goalSaved(g.id), pct = Math.min((saved / g.target) * 100, 100), note = goalNote(g, saved);
      return `<div class="goal">
        <div class="bhead"><span class="bname">${esc(g.name)}</span>
          <span class="bnums"><span class="sp">${money(saved)}</span> of ${money(g.target)}</span></div>
        <div class="bar"><i class="${saved >= g.target ? 'done' : ''}" style="width:${pct}%"></i></div>
        <div class="bnote ${note.late ? 'over' : ''}">${esc(note.text)}</div>
        <form class="gadd" data-id="${esc(g.id)}">
          <input class="input num" inputmode="decimal" autocomplete="off" placeholder="Add money" aria-label="Amount to add to ${esc(g.name)}">
          <button class="btn ghost small" type="submit">Add</button>
          <span class="gact">
            <button class="link" type="button" data-gact="edit" data-id="${esc(g.id)}" aria-label="Edit ${esc(g.name)}">Edit</button>
            <button class="link" type="button" data-gact="del" data-id="${esc(g.id)}" aria-label="Remove ${esc(g.name)}">Remove</button></span>
        </form></div>`;
    }).join('') : '<p class="empty">No goals yet. Add one below to start tracking it.</p>';
  }

  /* ---------- render: six-month chart ---------- */
  function niceMax(v) {
    const p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 4 ? 4 : n <= 5 ? 5 : 10) * p;
  }
  function renderTrend() {
    const data = [];
    for (let i = 5; i >= 0; i--) { const k = addMonths(view, -i); const s = stats(k); data.push({ k, inc: s.inc, exp: s.exp }); }
    const peak = Math.max(...data.map((d) => Math.max(d.inc, d.exp)));
    const head = `<div class="phead"><h2 id="trendTitle">Last six months</h2>
      <div class="legend"><span><i class="i"></i>Income</span><span><i class="e"></i>Spent</span></div></div>`;
    if (!(peak > 0)) {
      $('trend').innerHTML = head + '<p class="empty">Nothing to chart yet. Add an entry and the months fill in here.</p>';
      return;
    }
    const max = niceMax(peak), W = 440, H = 214, L = 56, R = 6, T = 10, B = 26;
    const pw = W - L - R, ph = H - T - B, gw = pw / 6, bw = 19, gap = 3;
    const y = (v) => T + ph * (1 - v / max);
    let g = '';
    for (let i = 0; i <= 4; i++) {
      const v = (max * i) / 4, yy = y(v);
      g += `<line class="grid" x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}"/>
        <text class="ylab" x="${L - 6}" y="${yy + 4}" text-anchor="end">${compact(v)}</text>`;
    }
    data.forEach((d, idx) => {
      const cx = L + gw * idx + gw / 2, sel = d.k === view;
      const hi = d.inc > 0 ? Math.max((ph * d.inc) / max, 1.5) : 0;
      const he = d.exp > 0 ? Math.max((ph * d.exp) / max, 1.5) : 0;
      g += `<g class="grp${sel ? ' sel' : ''}" data-month="${d.k}" tabindex="0" role="button" aria-label="${esc(monthLong(d.k))}: income ${esc(money(d.inc))}, spent ${esc(money(d.exp))}">
        <rect class="hit" x="${L + gw * idx}" y="${T}" width="${gw}" height="${ph + B}"/>
        <rect class="bi" x="${cx - bw - gap / 2}" y="${T + ph - hi}" width="${bw}" height="${hi}" rx="2"/>
        <rect class="be" x="${cx + gap / 2}" y="${T + ph - he}" width="${bw}" height="${he}" rx="2"/>
        <text class="xlab${sel ? ' on' : ''}" x="${cx}" y="${H - 8}" text-anchor="middle">${monthShort(d.k)}</text></g>`;
    });
    $('trend').innerHTML = head +
      `<svg class="chart" viewBox="0 0 ${W} ${H}" role="group" aria-label="Income and spending for the last six months">${g}</svg>
       <p class="muted small" style="margin-top:6px">Select a month to open it.</p>`;
  }

  /* ---------- render: entries ---------- */
  function renderLedger() {
    const q = filt.q.trim().toLowerCase();
    const rows = state.tx.map((t, i) => ({ t, i })).filter(({ t }) => {
      if (!t.date.startsWith(view)) return false;
      if (filt.type !== 'all' && t.type !== filt.type) return false;
      if (filt.cat !== 'all' && t.cat !== filt.cat) return false;
      return !q || `${t.note} ${t.cat}`.toLowerCase().includes(q);
    }).sort((a, b) => (a.t.date < b.t.date ? 1 : a.t.date > b.t.date ? -1 : b.i - a.i));
    $('ledgerCount').textContent = plural(rows.length, 'entry').replace('entrys', 'entries');
    if (!rows.length) {
      const any = state.tx.some((t) => t.date.startsWith(view));
      $('txList').innerHTML = `<li class="empty">${any ? 'No entries match these filters.' : `No entries in ${esc(monthLong(view))} yet. Use the form to add one.`}</li>`;
      return;
    }
    $('txList').innerHTML = rows.map(({ t }) => {
      const isInc = t.type === 'income', isSav = t.type === 'saving';
      const goal = isSav && t.goal ? findGoal(t.goal) : null;
      const note = goal ? goal.name : t.note;
      const lbl = esc(`${t.cat} on ${dayLabel(t.date)}`);
      return `<li class="tx"><span class="d">${dayLabel(t.date)}</span>
        <span class="m"><span class="cat">${esc(t.cat)}</span>${note ? `<span class="nt">${esc(note)}</span>` : ''}</span>
        <span class="a ${isInc ? 'in' : isSav ? 'sv' : ''}">${isInc ? '+' : isSav ? '' : '−'}${money(t.amount)}</span>
        <span class="act">${isSav ? '' : `<button class="link" type="button" data-act="edit" data-id="${esc(t.id)}" aria-label="Edit ${lbl}">Edit</button>`}
          <button class="link" type="button" data-act="del" data-id="${esc(t.id)}" aria-label="Delete ${lbl}">Delete</button></span></li>`;
    }).join('');
  }
  function fillCatFilter() {
    const all = [...EXPENSE_CATS, ...INCOME_CATS.filter((c) => !EXPENSE_CATS.includes(c)), SAVE];
    $('catFilter').innerHTML = '<option value="all">All categories</option>' + all.map((c) => `<option>${esc(c)}</option>`).join('');
    $('catFilter').value = filt.cat;
  }
  function renderAll() { renderHead(); renderSummary(); renderBudgets(); renderBills(); renderGoals(); renderTrend(); renderLedger(); }

  /* ---------- shared UI helpers ---------- */
  function say(id, msg, focusId) { $(id).textContent = msg; if (focusId) $(focusId).focus(); }
  function toast(msg, undo) {
    const t = $('toast');
    t.textContent = '';
    const s = document.createElement('span'); s.textContent = msg; t.appendChild(s);
    if (undo) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Undo';
      b.onclick = () => { t.hidden = true; undo(); };
      t.appendChild(b);
    }
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { t.hidden = true; }, 6000);
  }
  function parseAmount(v) {
    const s = String(v).replace(/[^\d.]/g, '');
    if (!s || (s.match(/\./g) || []).length > 1) return NaN;
    return r2(Number(s));
  }
  const validAmount = (n) => n > 0 && n <= 1e12;

  /* ---------- entry form ---------- */
  function fillCats() {
    const list = entryType === 'income' ? INCOME_CATS : EXPENSE_CATS, cur = $('cat').value;
    $('cat').innerHTML = list.map((c) => `<option>${esc(c)}</option>`).join('');
    if (list.includes(cur)) $('cat').value = cur;
  }
  function setType(t) {
    entryType = t;
    document.querySelectorAll('[data-type]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.type === t)));
    fillCats();
    $('submitBtn').textContent = editingTx ? 'Save changes' : t === 'income' ? 'Add income' : 'Add spending';
  }
  function stopEditingTx() {
    editingTx = null;
    $('entryTitle').textContent = 'Add an entry';
    $('cancelEdit').hidden = true;
    $('amount').value = ''; $('note').value = '';
    setType(entryType);
  }
  $('form').addEventListener('submit', (e) => {
    e.preventDefault();
    const amount = parseAmount($('amount').value), date = $('date').value, cat = $('cat').value, note = $('note').value.trim().slice(0, 80);
    if (!validAmount(amount)) return say('formMsg', 'Enter an amount greater than zero.', 'amount');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return say('formMsg', 'Pick a date for this entry.', 'date');
    say('formMsg', '');
    if (editingTx) {
      const t = state.tx.find((x) => x.id === editingTx);
      if (t) { Object.assign(t, { type: entryType, amount, date, cat, note }); delete t.s; }
      toast('Changes saved');
      stopEditingTx();
    } else {
      clearSampleIfNeeded();
      state.tx.push({ id: uid(), type: entryType, date, cat, amount, note });
      toast(entryType === 'income' ? `Added income of ${money(amount)}` : `Added ${money(amount)} to ${cat}`);
      $('amount').value = ''; $('note').value = '';
      $('amount').focus();
    }
    view = date.slice(0, 7);
    persist(); renderAll();
  });
  $('cancelEdit').onclick = () => { stopEditingTx(); say('formMsg', ''); };
  document.querySelectorAll('[data-type]').forEach((b) => { b.onclick = () => setType(b.dataset.type); });

  /* ---------- monthly limits ---------- */
  $('budgets').addEventListener('input', (e) => {
    const inp = e.target.closest('.limit'); if (!inp) return;
    const cat = inp.closest('.brow').dataset.cat, raw = inp.value.replace(/[^\d.]/g, ''), v = raw === '' ? 0 : Number(raw);
    if (!isFinite(v)) return;
    state.budgets[cat] = r2(v);
    persist(); paintBudget(cat); renderSummary();
  });
  $('budgets').addEventListener('change', (e) => {
    const inp = e.target.closest('.limit'); if (!inp) return;
    const v = state.budgets[inp.closest('.brow').dataset.cat];
    inp.value = v > 0 ? v : '';
  });

  /* ---------- recurring bills ---------- */
  function fillBillControls() {
    $('bCat').innerHTML = EXPENSE_CATS.map((c) => `<option>${esc(c)}</option>`).join('');
    $('bDay').innerHTML = Array.from({ length: 28 }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('');
  }
  function stopEditingBill() {
    editingBill = null;
    $('bName').value = ''; $('bAmount').value = '';
    $('bSubmit').textContent = 'Add bill'; $('bCancel').hidden = true;
    say('bMsg', ''); renderHead();
  }
  $('billForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('bName').value.trim().slice(0, 40), amount = parseAmount($('bAmount').value);
    const cat = $('bCat').value, day = Number($('bDay').value);
    if (!name) return say('bMsg', 'Give the bill a name.', 'bName');
    if (!validAmount(amount)) return say('bMsg', 'Enter an amount greater than zero.', 'bAmount');
    say('bMsg', '');
    if (editingBill) {
      const b = findBill(editingBill);
      if (b) { adoptBill(b); Object.assign(b, { name, amount, cat, day }); }
      toast('Bill updated');
    } else {
      clearSampleIfNeeded();
      state.bills.push({ id: uid(), name, amount, cat, day, from: billStart() });
      toast(`${name} added`);
    }
    stopEditingBill(); persist(); renderAll();
  });
  $('bCancel').onclick = stopEditingBill;
  $('billsList').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-bact]'); if (!btn) return;
    const b = findBill(btn.dataset.id); if (!b) return;
    const act = btn.dataset.bact;
    if (act === 'pay') {
      const cur = keyOf(new Date());
      if (view > cur) return;
      adoptBill(b);
      const date = view === cur ? ymd(new Date()) : ymd(dueDate(b, view));
      state.tx.push({ id: uid(), type: 'expense', date, cat: b.cat, amount: b.amount, note: b.name, bill: b.id });
      persist(); renderAll(); toast(`${b.name} marked as paid`);
    } else if (act === 'unpay') {
      const st = billStatus(b, view);
      if (st.kind !== 'paid') return;
      state.tx = state.tx.filter((t) => t !== st.tx);
      persist(); renderAll(); toast('Payment removed');
    } else if (act === 'edit') {
      editingBill = b.id;
      $('bName').value = b.name; $('bAmount').value = String(b.amount); $('bCat').value = b.cat; $('bDay').value = String(b.day);
      $('bSubmit').textContent = 'Save bill'; $('bCancel').hidden = false;
      say('bMsg', ''); renderHead();
      $('billDetails').open = true;
      $('billDetails').scrollIntoView({ block: 'nearest' });
      $('bName').focus();
    } else if (act === 'del') {
      const idx = state.bills.indexOf(b);
      state.bills.splice(idx, 1);
      if (editingBill === b.id) stopEditingBill();
      persist(); renderAll();
      toast(`${b.name} removed`, () => { state.bills.splice(Math.min(idx, state.bills.length), 0, b); persist(); renderAll(); });
    }
  });

  /* ---------- savings goals ---------- */
  function stopEditingGoal() {
    editingGoal = null;
    $('gName').value = ''; $('gTarget').value = ''; $('gDue').value = '';
    $('gSubmit').textContent = 'Add goal'; $('gCancel').hidden = true;
    say('gMsg', '');
  }
  $('goalForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('gName').value.trim().slice(0, 40), target = parseAmount($('gTarget').value), due = $('gDue').value.trim();
    if (!name) return say('gMsg', 'Give the goal a name.', 'gName');
    if (!validAmount(target)) return say('gMsg', 'Enter a target greater than zero.', 'gTarget');
    if (due && !/^\d{4}-(0[1-9]|1[0-2])$/.test(due)) return say('gMsg', 'Write the deadline as a month like 2027-03, or leave it blank.', 'gDue');
    say('gMsg', '');
    if (editingGoal) {
      const g = findGoal(editingGoal);
      if (g) { adoptGoal(g); Object.assign(g, { name, target, due }); }
      toast('Goal updated');
    } else {
      clearSampleIfNeeded();
      state.goals.push({ id: uid(), name, target, due });
      toast(`${name} added`);
    }
    stopEditingGoal(); persist(); renderAll();
  });
  $('gCancel').onclick = stopEditingGoal;
  $('goalsList').addEventListener('submit', (e) => {
    const form = e.target.closest('.gadd'); if (!form) return;
    e.preventDefault();
    const g = findGoal(form.dataset.id); if (!g) return;
    const input = form.querySelector('input'), amount = parseAmount(input.value);
    if (!validAmount(amount)) { input.focus(); return toast('Enter an amount greater than zero'); }
    adoptGoal(g);
    state.tx.push({ id: uid(), type: 'saving', date: ymd(new Date()), cat: SAVE, amount, note: g.name, goal: g.id });
    persist(); renderAll();
    toast(goalSaved(g.id) >= g.target ? `${g.name}: goal reached` : `Added ${money(amount)} to ${g.name}`);
  });
  $('goalsList').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-gact]'); if (!btn) return;
    const g = findGoal(btn.dataset.id); if (!g) return;
    if (btn.dataset.gact === 'edit') {
      editingGoal = g.id;
      $('gName').value = g.name; $('gTarget').value = String(g.target); $('gDue').value = g.due || '';
      $('gSubmit').textContent = 'Save goal'; $('gCancel').hidden = false;
      say('gMsg', '');
      $('goalDetails').open = true;
      $('goalDetails').scrollIntoView({ block: 'nearest' });
      $('gName').focus();
    } else {
      const idx = state.goals.indexOf(g);
      state.goals.splice(idx, 1);
      if (editingGoal === g.id) stopEditingGoal();
      persist(); renderAll();
      toast(`${g.name} removed. Money already saved stays in your entries.`, () => { state.goals.splice(Math.min(idx, state.goals.length), 0, g); persist(); renderAll(); });
    }
  });

  /* ---------- month navigation and chart ---------- */
  $('prev').onclick = () => { view = addMonths(view, -1); renderAll(); };
  $('next').onclick = () => { view = addMonths(view, 1); renderAll(); };
  $('today').onclick = () => { view = keyOf(new Date()); renderAll(); };
  const openMonth = (el) => { const g = el.closest('[data-month]'); if (g) { view = g.dataset.month; renderAll(); } };
  $('trend').addEventListener('click', (e) => openMonth(e.target));
  $('trend').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openMonth(e.target); } });

  /* ---------- entries list ---------- */
  document.querySelectorAll('[data-f]').forEach((b) => {
    b.onclick = () => {
      filt.type = b.dataset.f;
      document.querySelectorAll('[data-f]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      renderLedger();
    };
  });
  $('catFilter').onchange = function () { filt.cat = this.value; renderLedger(); };
  $('search').oninput = function () { filt.q = this.value; renderLedger(); };
  $('txList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const idx = state.tx.findIndex((t) => t.id === b.dataset.id);
    if (idx < 0) return;
    const t = state.tx[idx];
    if (b.dataset.act === 'del') {
      state.tx.splice(idx, 1);
      if (editingTx === t.id) stopEditingTx();
      persist(); renderAll();
      toast('Entry deleted', () => { state.tx.splice(Math.min(idx, state.tx.length), 0, t); persist(); renderAll(); });
    } else {
      editingTx = t.id;
      $('entryTitle').textContent = 'Edit entry';
      $('cancelEdit').hidden = false;
      setType(t.type);
      $('amount').value = String(t.amount); $('date').value = t.date; $('cat').value = t.cat; $('note').value = t.note || '';
      say('formMsg', '');
      $('entry').scrollIntoView({ block: 'nearest' });
      $('amount').focus();
    }
  });

  /* ---------- banner, currency, backup, reset ---------- */
  $('clearSample').onclick = () => { clearSample(); persist(); renderAll(); toast('Examples cleared'); };
  $('currency').innerHTML = Object.keys(CURRENCIES).map((c) => `<option value="${c}">${c} · ${CURRENCIES[c][0]}</option>`).join('');
  $('currency').value = state.currency;
  $('currency').onchange = function () { state.currency = this.value; setFormats(state.currency); persist(); renderAll(); };

  const toolsMsg = (m) => { $('toolsMsg').textContent = m; };
  $('copyBackup').onclick = () => {
    const box = $('backupBox');
    box.value = JSON.stringify({ v: 2, currency: state.currency, budgets: state.budgets, tx: state.tx, bills: state.bills, goals: state.goals });
    box.focus(); box.select();
    const done = (ok) => toolsMsg(ok ? 'Backup copied. Paste it somewhere safe.' : 'Copying is blocked here. The backup text is selected, so press Ctrl+C (Cmd+C on Mac).');
    try { navigator.clipboard.writeText(box.value).then(() => done(true), () => done(false)); } catch (e) { done(false); }
  };
  function twoStep(btn, armedLabel, action) {
    let armed = false, timer;
    const orig = btn.textContent;
    const disarm = () => { armed = false; clearTimeout(timer); btn.textContent = orig; btn.classList.remove('danger'); };
    btn.addEventListener('click', () => {
      if (!armed) { armed = true; btn.textContent = armedLabel; btn.classList.add('danger'); timer = setTimeout(disarm, 4000); return; }
      disarm(); action();
    });
  }
  twoStep($('restoreBackup'), 'Replace my data?', () => {
    let s = null;
    try { s = sanitize(JSON.parse($('backupBox').value)); } catch (e) { /* not JSON */ }
    if (!s) return toolsMsg('That text is not a valid backup. Copy a backup first, then paste the whole text here.');
    state = s; setFormats(state.currency); $('currency').value = state.currency;
    persist(); renderAll();
    toolsMsg(`Backup restored: ${plural(s.tx.length, 'entry').replace('entrys', 'entries')}, ${plural(s.bills.length, 'bill')}, ${plural(s.goals.length, 'goal')}.`);
  });
  twoStep($('resetAll'), 'Delete everything?', () => {
    state = { v: 2, currency: state.currency, budgets: { ...DEFAULT_LIMITS }, tx: [], bills: [], goals: [], sample: false };
    $('backupBox').value = '';
    stopEditingBill(); stopEditingGoal(); stopEditingTx();
    persist(); renderAll(); toolsMsg('Everything removed.');
  });

  /* ---------- start ---------- */
  $('date').value = ymd(new Date());
  fillCatFilter();
  fillBillControls();
  setType('expense');
  persist();
  renderAll();
})();
