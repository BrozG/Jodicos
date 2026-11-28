# Jodicos van billing (prototype)

Billing and end-of-day settlement for Jodicos Bakery's delivery van, Upper Syari, Gangtok.
One van for now. Starts empty: add the van details and products in **Setup**, shops in **Shops & dues**.

## Files

- `index.html` – the app (open it in a browser or host it)
- `math.js` – all money math, in whole paise, plus its tests
- `test.js` – run `node test.js` to check the math (same checks as the **Math check** tab)

## Math

Shop bill
```
goods        = Σ sold qty × rate
damage       = Σ damaged/expired qty × rate      (handed back by the shop)
discount     = (goods − damage) × bill %         (typed on the bill, rounded to ₹1 once)
today's bill = goods − damage − discount
paid         = cash + GPay                       (either can be 0)
dues after   = dues before + today's bill − paid
```

Van, end of day
```
per item: loaded + extra = sold + unsold back    (else: missing)
expected = Σ cash on bills + Σ GPay on bills
excess / deficit = (cash handed in + GPay received) − expected
cross-check: load − unsold − damage − discount − new dues = expected
```

## Hosting

Static files, no build. Upload the folder to Netlify, Cloudflare Pages or GitHub Pages.

## Data warning

Data is stored only in the browser of the device using it. Clearing browser data or changing phones deletes it,
and other devices do not see it. Use **Setup → Download backup** daily. A shared database (Supabase) is the next step.
