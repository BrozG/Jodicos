# Jodicos van billing (prototype)

Billing and end-of-day settlement for Jodicos Bakery's delivery van, Upper Syari, Gangtok.
One van for now, made for phones. Starts empty: add products in **Setup** and shops in **Shops**.

The day is three steps on the **Today** screen: **Load van** → **Make a bill** at each shop (pick shop, tap + for goods, damaged exchange, offer (free pieces), cash/GPay) → **Close day** (blind count of fresh unsold and damaged pieces, every GPay payment as it shows on the phone, cash; the app shows what it expected only after **Check count**). Loose sales go on a **Cash sale** bill (paid in full, no shop). **Report** shows each day in full: where every loaded piece went (sold, damaged swap, offer, unsold back, missing) as a bar per item, the load list with rates, an item count table, money by cash/GPay/unpaid, every bill with its items, and damaged and unsold lists for all items; **Setup** has products, backup and the math checks, and is locked with a PIN (only its SHA-256 hash is in the code; it locks again when you leave Setup).

## Files

- `index.html` – the app (open it in a browser or host it)
- `math.js` – all money math, in whole paise, plus its tests
- `vendors.js` – the printed shop list SK/01/T/8190 (119 rows), added once on a new phone; each shop has its own Delete button in Shops
- `test.js` – run `node test.js` to check the math (same checks as **Setup → Run math checks**)

## Math

Shop bill
```
goods        = Σ sold qty × rate
damaged      = shown on the bill in pieces only   (swapped 1:1 for fresh pieces from the van, no money)
offer        = free pieces with the order, out of the van, no money
today's bill = goods                             (discounts are gone; old bills keep theirs)
paid         = cash + GPay                       (either can be 0)
dues after   = dues before + today's bill − paid
```

Van, end of day
```
per item: loaded + extra = sold + exchanged for damaged + offer + unsold back    (else: missing)
expected = Σ cash on bills + Σ GPay on bills
excess / deficit = (cash handed in + GPay received) − expected
expected = collected for today's bills + old dues collected   (shown separately)
cross-check: load − unsold − exchanged goods − offer goods − new dues + old dues collected = expected
damaged check: damaged pieces counted in van = damaged on bills, per item
GPay check: each payment on the phone = one bill's GPay amount (or an unpaid bill's amount, paid later); leftovers are flagged
```

## Hosting

Static files, no build. Upload the folder to Netlify, Cloudflare Pages or GitHub Pages.

## Data warning

Data is stored only in the browser of the device using it. Clearing browser data or changing phones deletes it,
and other devices do not see it. Use **Setup → Save backup** every evening. A shared database (Supabase) is the next step.
