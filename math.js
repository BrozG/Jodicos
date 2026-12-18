// Jodicos math core. All money is integer paise. Shared by the page and node tests.
const JM = (() => {
  const P = r => Math.round(r * 100);                       // rupees -> paise
  const roundRupee = p => Math.sign(p) * Math.round(Math.abs(p) / 100) * 100; // half away from zero
  const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
  const isQty = n => Number.isInteger(n) && n >= 0;
  const isMoney = n => Number.isInteger(n) && n >= 0;

  // One bill at one shop. lines/damaged: [{pid, qty, rate}] (rate in paise, snapshot from the van load).
  // damaged = damaged/expired pieces the shop handed back, exchanged 1:1 for fresh pieces of the same item from the van.
  // offer = free pieces given with the order, out of the van. Neither changes the money.
  // discountPct is kept only for bills saved before offers replaced discounts.
  function bill({ lines = [], damaged = [], offer = [], discountPct = 0, duesBefore = 0, cash = 0, gpay = 0 }) {
    for (const l of [...lines, ...damaged, ...offer]) if (!isQty(l.qty)) throw new Error(`bad quantity ${l.qty}`);
    if (!isMoney(cash) || !isMoney(gpay)) throw new Error('payment must be whole paise, not negative');
    if (!(discountPct >= 0 && discountPct <= 100)) throw new Error('discount must be 0-100%');
    const gross = sum(lines, l => l.qty * l.rate);
    const damageCredit = 0;                                   // damaged goods are swapped for fresh van goods: no money
    const net = gross;
    const discount = roundRupee(net * discountPct / 100);    // rounded once per bill
    const total = net - discount;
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
      const exchanged = sum(bills.filter(b => b.exchange), b => sum((b.damaged || []).filter(l => l.pid === pid), l => l.qty));
      const offered = sum(bills, b => sum((b.offer || []).filter(l => l.pid === pid), l => l.qty));
      return { pid, rate, loaded, sold, exchanged, offered, returned: ret, damagedIn, missing: loaded - sold - exchanged - offered - ret };
    });
    const r = bills.map(b => b.result);
    const loadValue = sum(goods, g => g.loaded * g.rate);
    const returnValue = sum(goods, g => g.returned * g.rate);
    const soldFromLoad = loadValue - returnValue;
    const soldBilled = sum(r, x => x.gross);
    const damageCredit = sum(r, x => x.damageCredit);          // only bills from before the exchange rule
    const exchangeValue = sum(goods, g => g.exchanged * g.rate); // fresh goods given out, no money
    const offerValue = sum(goods, g => g.offered * g.rate);      // free offer pieces, no money
    const discount = sum(r, x => x.discount);
    const duesChange = sum(r, x => x.duesChange);
    const expectedCash = sum(r, x => x.cash), expectedGpay = sum(r, x => x.gpay);
    const expected = expectedCash + expectedGpay;
    const duesCollected = sum(r, x => x.duesPaid);          // old dues paid back today (incl. any advance)
    const billsCollected = expected - duesCollected;          // paid towards today's bills
    const newDues = duesChange + duesCollected;               // today's bills left unpaid
    const missingValue = soldFromLoad - soldBilled - exchangeValue - offerValue;
    return {
      goods, loadValue, returnValue, soldFromLoad, soldBilled, damageCredit, exchangeValue, offerValue, discount, duesChange,
      expectedCash, expectedGpay, expected, billsCollected, duesCollected, newDues, cashIn, gpayIn, handedIn: cashIn + gpayIn,
      cashDiff: cashIn - expectedCash, gpayDiff: gpayIn - expectedGpay,
      diff: cashIn + gpayIn - expected,                        // + excess, - deficit
      missingValue,
      // independent route to the same number; equal only when no goods are missing
      crossCheck: soldFromLoad - exchangeValue - offerValue - damageCredit - discount - duesChange,
      goodsOk: goods.every(g => g.missing === 0),
    };
  }


  // Match each GPay payment the driver saw on the phone to a bill.
  // received: [paise]; bills: [{no, gpay, unpaid}] (unpaid = bill left as dues, paid later by GPay counts as forDues).
  function matchGpay(received = [], bills = []) {
    const left = received.map(a => a);
    const take = amt => { const k = left.indexOf(amt); if (k < 0) return false; left.splice(k, 1); return true; };
    const matched = [], missing = [], forDues = [];
    for (const b of bills) if (b.gpay > 0) (take(b.gpay) ? matched : missing).push({ amount: b.gpay, no: b.no });
    for (const b of bills) if (b.unpaid > 0 && take(b.unpaid)) forDues.push({ amount: b.unpaid, no: b.no });
    return { matched, missing, forDues, extra: left, ok: !missing.length && !left.length };
  }

  // ---------- tests (run in node and in the page) ----------
  function runTests() {
    const out = [];
    const t = (name, fn) => { try { const d = fn(); out.push({ name, pass: true, detail: d || '' }); }
                              catch (e) { out.push({ name, pass: false, detail: e.message }); } };
    const eq = (a, b, what) => { if (a !== b) throw new Error(`${what}: expected ${b / 100}, got ${a / 100}`); };
    const R = { bread: P(40), bun: P(32) };
    const mk = (lines, damaged, o = {}) => ({ lines, damaged, offer: o.offer || [], exchange: true, result: bill({ lines, damaged, ...o }) });

    t('Worked example: two shops, damaged exchanged, dues, gpay only (with an old-style discount)', () => {
      const A = mk([{ pid: 'bread', qty: 25, rate: R.bread }, { pid: 'bun', qty: 15, rate: R.bun }],
                   [{ pid: 'bread', qty: 2, rate: R.bread }], { discountPct: 5, duesBefore: P(10000) });
      const B = mk([{ pid: 'bread', qty: 20, rate: R.bread }, { pid: 'bun', qty: 12, rate: R.bun }], [],
                   { duesBefore: P(2000), gpay: P(2184) });
      eq(A.result.gross, P(1480), 'A gross'); eq(A.result.damageCredit, 0, 'A damage money');
      eq(A.result.discount, P(74), 'A discount'); eq(A.result.total, P(1406), 'A bill');
      eq(A.result.duesAfter, P(11406), 'A dues'); eq(B.result.duesPaid, P(1000), 'B dues paid');
      eq(B.result.duesAfter, P(1000), 'B dues');
      // van: 50 bread = 25 + 20 sold + 2 exchanged + 3 unsold; 30 bun = 15 + 12 sold + 3 unsold
      const s = settle({ load: { bread: { qty: 50, rate: R.bread }, bun: { qty: 30, rate: R.bun } },
                         returned: { bread: 3, bun: 3 }, bills: [A, B], cashIn: 0, gpayIn: P(2184) });
      if (!s.goodsOk) throw new Error('goods should balance');
      eq(s.goods[0].exchanged, 2, 'bread exchanged');
      eq(s.expected, P(2184), 'expected'); eq(s.crossCheck, s.expected, 'cross-check');
      eq(s.diff, 0, 'excess/deficit');
      eq(s.billsCollected, P(1184), 'collected for bills'); eq(s.duesCollected, P(1000), 'old dues collected'); eq(s.newDues, P(1406), 'new dues');
      return 'Collected ₹1,184 for bills + ₹1,000 old dues = ₹2,184; ₹1,406 left as new dues';
    });
    t('Cash only, GPay only and split payments give the same total', () => {
      const L = [{ pid: 'bread', qty: 10, rate: R.bread }];
      for (const [c, g] of [[400, 0], [0, 400], [150, 250]]) {
        const x = bill({ lines: L, cash: P(c), gpay: P(g) });
        eq(x.paid, P(400), 'paid'); eq(x.duesAfter, 0, 'dues');
      }
    });
    t('Old bills: discount rounds to the nearest rupee, once per bill', () => {
      const x = bill({ lines: [{ pid: 'x', qty: 1, rate: P(333) }], discountPct: 5 }); // 16.65 -> 17
      eq(x.discount, P(17), 'discount'); eq(x.total, P(316), 'bill');
    });
    t('Damaged goods never change the bill or dues', () => {
      const L = [{ pid: 'bun', qty: 5, rate: R.bun }];
      const a = bill({ lines: L, duesBefore: P(500) });
      const b = bill({ lines: L, damaged: [{ pid: 'bread', qty: 3, rate: R.bread }], duesBefore: P(500) });
      eq(b.total, a.total, 'bill'); eq(b.duesAfter, a.duesAfter, 'dues'); eq(b.total, P(160), 'bill value');
    });
    t('Exchanged pieces count as goods out of the van: forgetting them shows as missing', () => {
      const A = mk([{ pid: 'bread', qty: 10, rate: R.bread }], [{ pid: 'bread', qty: 2, rate: R.bread }], { cash: P(400) });
      const ok = settle({ load: { bread: { qty: 15, rate: R.bread } }, returned: { bread: 3 }, bills: [A], cashIn: P(400) });
      if (!ok.goodsOk || ok.diff !== 0 || ok.crossCheck !== ok.expected) throw new Error('should balance');
      const bad = settle({ load: { bread: { qty: 15, rate: R.bread } }, returned: { bread: 5 }, bills: [A], cashIn: P(400) });
      if (bad.goods[0].missing !== -2) throw new Error('2 extra pieces should show');
      return '15 loaded = 10 sold + 2 exchanged + 3 unsold';
    });
    t('Offer pieces are free: bill and dues do not change', () => {
      const L = [{ pid: 'bread', qty: 10, rate: R.bread }];
      const a = bill({ lines: L, duesBefore: P(300) }), o = bill({ lines: L, offer: [{ pid: 'bread', qty: 1, rate: R.bread }], duesBefore: P(300) });
      eq(o.total, a.total, 'bill'); eq(o.duesAfter, a.duesAfter, 'dues'); eq(o.total, P(400), 'bill value');
    });
    t('Offer pieces come out of the van: loaded = sold + exchanged + offer + unsold', () => {
      const A = mk([{ pid: 'bread', qty: 10, rate: R.bread }], [{ pid: 'bread', qty: 2, rate: R.bread }], { cash: P(400), offer: [{ pid: 'bread', qty: 1, rate: R.bread }] });
      const ok = settle({ load: { bread: { qty: 16, rate: R.bread } }, returned: { bread: 3 }, bills: [A], cashIn: P(400) });
      if (!ok.goodsOk || ok.diff !== 0 || ok.crossCheck !== ok.expected) throw new Error('should balance');
      eq(ok.offerValue, P(40), 'offer value');
      const bad = settle({ load: { bread: { qty: 16, rate: R.bread } }, returned: { bread: 4 }, bills: [A], cashIn: P(400) });
      if (bad.goods[0].missing !== -1) throw new Error('forgotten offer piece should show');
      return '16 loaded = 10 sold + 2 exchanged + 1 offer + 3 unsold';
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
    t('GPay check: every payment on the phone must match a bill', () => {
      const bills = [{ no: 'J1', gpay: P(489) }, { no: 'J2', gpay: P(714) }, { no: 'J3', gpay: 0, unpaid: P(1040) }];
      const m = matchGpay([P(489), P(768), P(1040)], bills);
      if (m.ok) throw new Error('should not be ok');
      eq(m.matched.length, 1, 'matched'); eq(m.missing[0].amount, P(714), 'bill not found');
      eq(m.extra[0], P(768), 'payment with no bill'); eq(m.forDues[0].amount, P(1040), 'unpaid bill paid by GPay');
      if (!matchGpay([P(489), P(714)], bills.slice(0, 2)).ok) throw new Error('exact list should be ok');
      return '₹768 has no bill; bill J2 ₹714 not on the phone';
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
          const damaged = items.filter(() => rnd(3) === 0).map(i => { const q = rnd(Math.min(4, left[i.pid]) + 1); left[i.pid] -= q; return { pid: i.pid, qty: q, rate: i.rate }; });
          const offer = items.filter(() => rnd(3) === 0).map(i => { const q = rnd(Math.min(3, left[i.pid]) + 1); left[i.pid] -= q; return { pid: i.pid, qty: q, rate: i.rate }; });
          const gross = lines.reduce((t, l) => t + l.qty * l.rate, 0);
          const pay = rnd(gross + 1); const cash = rnd(pay + 1);
          bills.push(mk(lines, damaged, { offer, discountPct: rnd(4) ? 0 : [2, 5, 7.5][rnd(3)], duesBefore: P(rnd(20000)), cash, gpay: pay - cash }));
        }
        const st = settle({ load: Object.fromEntries(items.map(i => [i.pid, { qty: i.qty, rate: i.rate }])), returned: left, bills, cashIn: 0, gpayIn: 0 });
        if (!st.goodsOk) throw new Error('day ' + day + ' goods off');
        eq(st.crossCheck, st.expected, 'day ' + day);
        eq(st.billsCollected + st.duesCollected, st.expected, 'split day ' + day);
        eq(st.newDues - st.duesCollected, st.duesChange, 'dues day ' + day);
        if (st.billsCollected < 0 || st.billsCollected > st.soldBilled - st.discount) throw new Error('bills collected out of range day ' + day);
      }
      return 'no mismatches';
    });
    return out;
  }

  return { P, roundRupee, bill, settle, duesOf, matchGpay, runTests };
})();
if (typeof module !== 'undefined') module.exports = JM;
