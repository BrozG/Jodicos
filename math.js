// Jodicos math core. All money is integer paise. Shared by the page and node tests.
const JM = (() => {
  const P = r => Math.round(r * 100);                       // rupees -> paise
  const roundRupee = p => Math.sign(p) * Math.round(Math.abs(p) / 100) * 100; // half away from zero
  const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
  const isQty = n => Number.isInteger(n) && n >= 0;
  const isMoney = n => Number.isInteger(n) && n >= 0;

  // One bill at one shop. lines/damaged: [{pid, qty, rate}] (rate in paise, snapshot from the van load)
  function bill({ lines = [], damaged = [], discountPct = 0, duesBefore = 0, cash = 0, gpay = 0 }) {
    for (const l of [...lines, ...damaged]) if (!isQty(l.qty)) throw new Error(`bad quantity ${l.qty}`);
    if (!isMoney(cash) || !isMoney(gpay)) throw new Error('payment must be whole paise, not negative');
    if (!(discountPct >= 0 && discountPct <= 100)) throw new Error('discount must be 0-100%');
    const gross = sum(lines, l => l.qty * l.rate);
    const damageCredit = sum(damaged, l => l.qty * l.rate);
    const net = gross - damageCredit;
    const discount = roundRupee(net * discountPct / 100);    // rounded once per bill
    const total = net - discount;                             // can be negative: credit to the shop
    const paid = cash + gpay;
    const duesAfter = duesBefore + total - paid;
    const duesPaid = Math.max(0, paid - Math.max(0, total));  // part of payment that cleared old dues
    return { gross, damageCredit, net, discount, total, paid, cash, gpay, duesBefore, duesAfter,
             duesPaid, advance: Math.max(0, -duesAfter), duesChange: total - paid };
  }

  // Dues are a ledger per shop; balance = sum of entries. Entry kinds: opening, bill, adjust
  const duesOf = (ledger, shopId) => sum(ledger.filter(e => e.shopId === shopId), e => e.amount);

  // End of day for one van. load: {pid: {qty, rate}} incl. extras; returned: {pid: qty} unsold goods counted back
  function settle({ load = {}, returned = {}, bills = [], cashIn = 0, gpayIn = 0 }) {
    const pids = [...new Set([...Object.keys(load), ...Object.keys(returned)])];
    const goods = pids.map(pid => {
      const loaded = load[pid]?.qty || 0, rate = load[pid]?.rate || 0;
      const sold = sum(bills, b => sum(b.lines.filter(l => l.pid === pid), l => l.qty));
      const ret = returned[pid] || 0;
      const damagedIn = sum(bills, b => sum((b.damaged || []).filter(l => l.pid === pid), l => l.qty));
      return { pid, rate, loaded, sold, returned: ret, damagedIn, missing: loaded - sold - ret };
    });
    const r = bills.map(b => b.result);
    const loadValue = sum(goods, g => g.loaded * g.rate);
    const returnValue = sum(goods, g => g.returned * g.rate);
    const soldFromLoad = loadValue - returnValue;
    const soldBilled = sum(r, x => x.gross);
    const damageCredit = sum(r, x => x.damageCredit);
    const discount = sum(r, x => x.discount);
    const duesChange = sum(r, x => x.duesChange);
    const expectedCash = sum(r, x => x.cash), expectedGpay = sum(r, x => x.gpay);
    const expected = expectedCash + expectedGpay;
    const missingValue = soldFromLoad - soldBilled;
    return {
      goods, loadValue, returnValue, soldFromLoad, soldBilled, damageCredit, discount, duesChange,
      expectedCash, expectedGpay, expected, cashIn, gpayIn, handedIn: cashIn + gpayIn,
      cashDiff: cashIn - expectedCash, gpayDiff: gpayIn - expectedGpay,
      diff: cashIn + gpayIn - expected,                        // + excess, - deficit
      missingValue,
      // independent route to the same number; equal only when no goods are missing
      crossCheck: soldFromLoad - damageCredit - discount - duesChange,
      goodsOk: goods.every(g => g.missing === 0),
    };
  }

  // ---------- tests (run in node and in the page) ----------
  function runTests() {
    const out = [];
    const t = (name, fn) => { try { const d = fn(); out.push({ name, pass: true, detail: d || '' }); }
                              catch (e) { out.push({ name, pass: false, detail: e.message }); } };
    const eq = (a, b, what) => { if (a !== b) throw new Error(`${what}: expected ${b / 100}, got ${a / 100}`); };
    const R = { bread: P(40), bun: P(32) };
    const mk = (lines, damaged, o) => ({ lines, damaged, result: bill({ lines, damaged, ...o }) });

    t('Worked example: two shops, discount, damage, dues, gpay only', () => {
      const A = mk([{ pid: 'bread', qty: 25, rate: R.bread }, { pid: 'bun', qty: 15, rate: R.bun }],
                   [{ pid: 'bread', qty: 2, rate: R.bread }], { discountPct: 5, duesBefore: P(10000) });
      const B = mk([{ pid: 'bread', qty: 20, rate: R.bread }, { pid: 'bun', qty: 12, rate: R.bun }], [],
                   { duesBefore: P(2000), gpay: P(2184) });
      eq(A.result.gross, P(1480), 'A gross'); eq(A.result.damageCredit, P(80), 'A damage');
      eq(A.result.discount, P(70), 'A discount'); eq(A.result.total, P(1330), 'A bill');
      eq(A.result.duesAfter, P(11330), 'A dues'); eq(B.result.duesPaid, P(1000), 'B dues paid');
      eq(B.result.duesAfter, P(1000), 'B dues');
      const s = settle({ load: { bread: { qty: 50, rate: R.bread }, bun: { qty: 30, rate: R.bun } },
                         returned: { bread: 5, bun: 3 }, bills: [A, B], cashIn: 0, gpayIn: P(2184) });
      if (!s.goodsOk) throw new Error('goods should balance');
      eq(s.expected, P(2184), 'expected'); eq(s.crossCheck, s.expected, 'cross-check');
      eq(s.diff, 0, 'excess/deficit'); return 'Expected ₹2,184, handed in ₹2,184, difference ₹0';
    });
    t('Cash only, GPay only and split payments give the same total', () => {
      const L = [{ pid: 'bread', qty: 10, rate: R.bread }];
      for (const [c, g] of [[400, 0], [0, 400], [150, 250]]) {
        const x = bill({ lines: L, cash: P(c), gpay: P(g) });
        eq(x.paid, P(400), 'paid'); eq(x.duesAfter, 0, 'dues');
      }
    });
    t('Discount rounds to the nearest rupee, once per bill', () => {
      const x = bill({ lines: [{ pid: 'x', qty: 1, rate: P(333) }], discountPct: 5 }); // 16.65 -> 17
      eq(x.discount, P(17), 'discount'); eq(x.total, P(316), 'bill');
    });
    t('Damage worth more than today\'s purchase becomes a credit against dues', () => {
      const x = bill({ lines: [{ pid: 'bun', qty: 1, rate: R.bun }], damaged: [{ pid: 'bread', qty: 3, rate: R.bread }], duesBefore: P(500) });
      eq(x.total, P(-88), 'bill'); eq(x.duesAfter, P(412), 'dues');
    });
    t('Unpaid bill adds to dues; part payment adds only the rest', () => {
      const L = [{ pid: 'bread', qty: 125, rate: R.bread }]; // 5000
      eq(bill({ lines: L, duesBefore: P(10000) }).duesAfter, P(15000), 'unpaid');
      eq(bill({ lines: L, duesBefore: P(10000), cash: P(3000) }).duesAfter, P(12000), 'part');
    });
    t('Missing goods are caught by both checks', () => {
      const A = mk([{ pid: 'bread', qty: 44, rate: R.bread }], [], { cash: P(1760) });
      const s = settle({ load: { bread: { qty: 50, rate: R.bread } }, returned: { bread: 5 }, bills: [A], cashIn: P(1760) });
      if (s.goodsOk || s.goods[0].missing !== 1) throw new Error('1 bread should be missing');
      eq(s.missingValue, P(40), 'missing value'); eq(s.crossCheck - s.expected, P(40), 'cross-check gap');
      return '1 big bread missing = ₹40 gap';
    });
    t('Short cash shows as a deficit on the cash side only', () => {
      const A = mk([{ pid: 'bread', qty: 30, rate: R.bread }], [], { cash: P(1000), gpay: P(200) });
      const s = settle({ load: { bread: { qty: 30, rate: R.bread } }, bills: [A], cashIn: P(966), gpayIn: P(200) });
      eq(s.diff, P(-34), 'deficit'); eq(s.cashDiff, P(-34), 'cash diff'); eq(s.gpayDiff, 0, 'gpay diff');
    });
    t('Paying more than bill + dues is flagged as advance', () => {
      const x = bill({ lines: [{ pid: 'bread', qty: 1, rate: R.bread }], duesBefore: P(100), cash: P(200) });
      eq(x.duesAfter, P(-60), 'dues'); eq(x.advance, P(60), 'advance');
    });
    t('Dues ledger: opening, admin add/remove, bills', () => {
      const L = [{ shopId: 's', amount: P(10000) }, { shopId: 's', amount: P(500) }, { shopId: 's', amount: P(-200) },
                 { shopId: 'o', amount: P(999) }, { shopId: 's', amount: P(1330) }];
      eq(duesOf(L, 's'), P(11630), 'balance');
    });
    t('Bad input is refused', () => {
      for (const bad of [{ lines: [{ qty: -1, rate: 100 }] }, { lines: [{ qty: 1.5, rate: 100 }] }, { cash: -5 }, { discountPct: 120 }]) {
        let threw = false; try { bill(bad); } catch { threw = true; }
        if (!threw) throw new Error('accepted ' + JSON.stringify(bad));
      }
    });
    t('2,000 random van days: both routes to the expected total always agree', () => {
      let s = 12345; const rnd = n => (s = s * 16807 % 2147483647) % n;
      for (let day = 0; day < 2000; day++) {
        const items = ['a', 'b', 'c', 'd'].map(pid => ({ pid, rate: P(20 + rnd(90)), qty: 20 + rnd(80) }));
        const left = Object.fromEntries(items.map(i => [i.pid, i.qty]));
        const bills = [];
        for (let k = 0; k < 1 + rnd(6); k++) {
          const lines = items.map(i => { const q = rnd(left[i.pid] + 1); left[i.pid] -= q; return { pid: i.pid, qty: q, rate: i.rate }; });
          const damaged = items.filter(() => rnd(3) === 0).map(i => ({ pid: i.pid, qty: rnd(4), rate: i.rate }));
          const gross = lines.reduce((t, l) => t + l.qty * l.rate, 0);
          const pay = rnd(gross + 1); const cash = rnd(pay + 1);
          bills.push(mk(lines, damaged, { discountPct: [0, 2, 5, 7.5, 10][rnd(5)], duesBefore: P(rnd(20000)), cash, gpay: pay - cash }));
        }
        const st = settle({ load: Object.fromEntries(items.map(i => [i.pid, { qty: i.qty, rate: i.rate }])), returned: left, bills, cashIn: 0, gpayIn: 0 });
        if (!st.goodsOk) throw new Error('day ' + day + ' goods off');
        eq(st.crossCheck, st.expected, 'day ' + day);
      }
      return 'no mismatches';
    });
    return out;
  }

  return { P, roundRupee, bill, settle, duesOf, runTests };
})();
if (typeof module !== 'undefined') module.exports = JM;
