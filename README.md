# My Khata

Khata book for shops: customer udhaar, stock, profit, finance, expenses, and a Share section
where customers buy shares of a store (approved by the store owner). Works offline on the phone and
syncs to Supabase.

## Pages

| File | Who uses it | What it does |
|---|---|---|
| `index.html` | Store owner | The full Khata app: Accounts, Inventory, Profit, Finance, Expense, **Share**. Subscription with transaction-ID payment. |
| `customer.html` | Customers | Login first. Products, Stores, and Share (buy / sell share requests). Settings: colour and light / dark mode. |
| `admin.html` | Admin only | Pending payments (approve / reject), all payments, find a user and set their plan. |

All three pages use the same login (Supabase account, username + password). Log in once and the
other pages recognise you.

## Setup (once)

1. **Supabase SQL.** Open Supabase > SQL Editor and run, in this order:
   - `sql/01-khata-base.sql` (plans, payment requests, customer limit)
   - `sql/02-share-customer-admin.sql` (share requests, customer settings, admin tools)

   Both files can be run again safely.
2. **Make yourself admin.** In the SQL editor:
   `update public.profiles set is_admin = true where id = 'YOUR-USER-UUID';`
   (Your user id is in Supabase > Authentication > Users.)
3. **Config.** `config.js` has your Supabase URL and publishable key. Replace them if you use another project.
4. **Host** the folder on any static host (Netlify, GitHub Pages, Vercel, or your own server over HTTPS).
   Service workers need HTTPS, except on `localhost`.

## How Share works

- Every store has **1000 shares**. Rate per share = store value / 1000. The store value is shown on the store card.
- A buyer taps **Buy shares**, enters the number of shares, and sends a request to the store owner.
- The store owner sees the request in **Share > Requests for your store** and taps **Approve** or **Reject**.
  The approval uses the owner's current rate, so the price is never set by the buyer.
- Approved requests are the only thing that changes holdings. Cash is recorded automatically in both
  ledgers (buyer pays, owner receives). Payment itself happens outside the app (cash, JazzCash, EasyPaisa).
- A buyer can ask to sell shares back. The owner approves in the same way.
- The server refuses requests that would push a store past 1000 shares, or sell shares the buyer does not have.

## How payments work

1. The owner opens **Subscription** in the app, chooses monthly or yearly, pays to the shown account, and
   enters the transaction ID.
2. The request is stored as *pending*.
3. An admin opens `admin.html`, checks the payment, and taps **Approve**. The plan and its expiry are set.
4. The owner reopens the app to see the active plan.

Free plan: up to 50 customers. Monthly Rs 79, yearly Rs 249 (prices are set in the SQL).

## Files

- `index.html`, `script.js`, `cloud.js`, `owner.js`: the owner app (`script.js` is the original minified app)
- `khata-share.js`: the Share section (used by `index.html` and `customer.html`)
- `billing.js`: transaction-ID form on the Subscription screen
- `customer.html`, `admin.html`, `portal.js`, `portal.css`: the customer portal and admin page
- `khata-ui.css`: the shared Khata look (used by the portal pages)
- `service-worker.js`, `manifest.json`, `icon*.png`, `icon.svg`: installable app and offline cache
- `sql/`: database setup

`train.jsonl`, `eval.jsonl`, `train_colab.py`, `generate_dataset.py`, `tools_*.json` are not used by the website.

## Notes

- Old local share deals (from before this update) are kept under **Old local deals** in the Share section
  and still count in Finance. They are not converted into server holdings.
- After changing files, bump `CACHE` in `service-worker.js` so phones fetch the new version.
