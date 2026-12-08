/* My Khata · Share (shares of stores)
 * Used by index.html (the store owner's app) and customer.html (the customer portal).
 *
 * Rules (the server enforces them, see sql/02-share-customer-admin.sql):
 *   - Every store has 1000 shares. Rate per share = store value / 1000.
 *   - A buyer sends a request (buy or sell). The store owner approves or rejects it.
 *   - Only APPROVED requests change holdings. The approval price is the owner's live rate.
 *   - index.html writes the cash effect into the owner's and buyer's ledger once a request
 *     is approved on the server (works across devices, and is recorded only once).
 *
 * Exposes:
 *   window.KHShareUI.setContext(ctx)  -> give the module its page-specific helpers
 *   window.KHShareUI.screen()         -> root element for the Share section
 *   window.KHShareUI.refresh()        -> reload every open Share section
 *   window.KHShareUI.modal(pre, close)-> buy / sell request dialog (returns an overlay element)
 *   window.KHShareUI.badgeHtml()      -> small pending-count badge for the Share tab
 *   window.KHShareUI.mountIndex()     -> index.html wiring (called once at boot)
 */
(function () {
  'use strict';

  const TOTAL = 1000;
  const S = { shops: [], reqs: [], out: {}, err: '', loaded: false, pending: 0 };
  let CTX = null;

  // ---------- helpers ----------
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const lower = s => String(s == null ? '' : s).toLowerCase();
  const up = s => String(s == null ? '' : s).toUpperCase();
  const num = n => Number(n) || 0;
  const r2 = n => Math.round(num(n) * 100) / 100;
  const rs = n => 'Rs ' + r2(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const when = v => { const t = typeof v === 'number' ? v : Date.parse(v); return isFinite(t) ? new Date(t).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : ''; };
  const rateOf = shop => (shop ? num(shop.value) / TOTAL : 0);
  const shopOf = u => S.shops.find(x => lower(x.username) === lower(u)) || null;
  const shopName = u => { const s = shopOf(u); return s ? s.shop_name : up(u); };
  const availOf = u => Math.max(0, TOTAL - (S.out[lower(u)] || 0));
  const toast = m => (CTX && CTX.toast ? CTX.toast(m) : window.alert(m));
  const roots = () => Array.prototype.slice.call(document.querySelectorAll('.kh-share'));

  const ERR = {
    LOGIN_REQUIRED: 'Pehle login karein.',
    BAD_KIND: 'Galat request type.',
    BAD_QTY: 'Shares 1 ya zyada poore number mein likhein.',
    BAD_RATE: 'Is store ki value abhi 0 hai. Pehle cash ya stock add karein.',
    NO_STORE: 'Ye store nahi mila.',
    OWN_STORE: 'Apne store ke shares khud nahi kharid sakte.',
    TOO_MANY_PENDING: 'Aap ki 20 requests pending hain. Pehle inka jawab aane dein.',
    SHARES_SOLD_OUT: 'Itne shares available nahi hain.',
    NOT_ENOUGH_SHARES: 'Aap ke itne shares nahi hain.',
    NOT_YOURS: 'Ye request aap ke store ki nahi hai.',
    NOT_PENDING: 'Ye request pehle hi decide ho chuki hai.',
    NOT_FOUND: 'Request nahi mili.',
    BUYER_SHORT: 'Buyer ke itne shares nahi bache.'
  };
  function errText(e) {
    const m = String((e && (e.message || e.hint)) || '');
    for (const k in ERR) if (m.indexOf(k) > -1) return ERR[k];
    return m || 'Kuch masla hua. Dobara koshish karein.';
  }
  async function q(fn, args) {
    const r = await CTX.rpc(fn, args);
    if (r && r.error) throw r.error;
    return r ? r.data : null;
  }

  // ---------- holdings (avg cost, from approved requests where I am the buyer) ----------
  function holdings() {
    const m = new Map();
    S.reqs.filter(r => r.status === 'approved' && !r.i_am_store)
      .sort((a, b) => (Date.parse(a.decided_at) || 0) - (Date.parse(b.decided_at) || 0))
      .forEach(r => {
        const k = lower(r.store_username);
        const h = m.get(k) || { store: k, qty: 0, cost: 0, realized: 0 };
        m.set(k, h);
        const qty = num(r.qty), amt = num(r.amount);
        if (r.kind === 'buy') { h.qty += qty; h.cost += amt; }
        else {
          const avg = h.qty ? h.cost / h.qty : 0, sq = Math.min(qty, h.qty);
          h.realized += amt - avg * sq; h.cost -= avg * sq; h.qty -= sq;
        }
      });
    return [...m.values()].filter(h => h.qty > 1e-6);
  }
  const heldIn = u => { const h = holdings().find(x => lower(x.store) === lower(u)); return h ? h.qty : 0; };
  const otherShops = () => { const me = lower(CTX ? CTX.me().username : ''); return S.shops.filter(x => lower(x.username) !== me); };

  // ---------- ledger sync (index.html only): approved requests -> local cash entries, once ----------
  function syncDeals() {
    if (!CTX || !CTX.syncLedger) return false;
    return CTX.syncLedger(S.reqs.filter(r => r.status === 'approved'));
  }

  // ---------- rendering ----------
  function sec(t) { return '<div class="section-title">' + esc(t) + '</div>'; }
  function box(html) { return '<div class="ledger-list">' + html + '</div>'; }

  function paint(root) {
    if (!root) return;
    const me = CTX.me();
    const guest = CTX.guest && CTX.guest();
    const hs = holdings();
    const incoming = S.reqs.filter(r => r.i_am_store);
    const mine = S.reqs.filter(r => !r.i_am_store);
    const ownName = CTX.ownStoreName ? CTX.ownStoreName() : '';
    const ownRate = ownName ? r2(CTX.myRate()) : 0;
    const legacy = CTX.legacy ? CTX.legacy() : [];
    let h = '';

    h += '<div class="ow-note" style="margin:0 0 12px">Har store ke ' + TOTAL + ' shares hain. Rate per share = store value ÷ ' + TOTAL + '. ' +
         'Buy ya Sell request store owner ko jaati hai. Owner approve kare to shares aap ke account mein aate hain.</div>';

    if (guest) {
      h += box('<div class="no-results">Share ke liye account login chahiye.</div>');
      root.innerHTML = h;
      return;
    }

    h += '<div class="btn-row"><button class="add-btn blue" data-act="buy" style="margin-bottom:12px">+ Buy shares</button>' +
         '<button class="add-btn secondary" data-act="sell" style="margin-bottom:12px">+ Sell shares</button></div>';
    if (S.err) h += '<div class="no-results" style="padding:10px 0">' + esc(S.err) + '</div>';

    // 1) my holdings
    h += sec('Your shares');
    if (!hs.length) h += box('<div class="no-results">Abhi koi share nahi. "Buy shares" dabayein.</div>');
    else hs.forEach(x => {
      const cur = rateOf(shopOf(x.store));
      const worth = cur > 0 ? x.qty * cur : x.cost;
      const pl = worth - x.cost + x.realized;
      h += '<div class="stock-card" style="margin-bottom:8px">' +
           '<div class="stock-name">' + esc(shopName(x.store)) + '</div>' +
           '<div class="stock-meta">' + r2(x.qty) + ' shares · invested ' + rs(x.cost) + ' · worth now ' + rs(worth) + '</div>' +
           '<span class="stock-badge ' + (pl >= 0 ? 'ok' : 'fail') + '">P/L: ' + (pl >= 0 ? '+' : '-') + rs(Math.abs(pl)) + '</span>' +
           '<div style="margin-top:8px"><button class="back-btn" data-act="sell" data-store="' + esc(x.store) + '">Sell shares</button></div>' +
           '</div>';
    });

    // 2) my own store (who bought from me)
    if (ownName) {
      const sold = S.out[lower(me.username)] || 0;
      h += sec('Your store shares');
      h += '<div class="stock-card" style="margin-bottom:8px">' +
           '<div class="stock-name">' + esc(ownName) + '</div>' +
           '<div class="stock-meta">Sold: ' + r2(sold) + ' of ' + TOTAL + ' · Aap ke paas: ' + r2(TOTAL - sold) + '</div>' +
           '<span class="stock-badge ok">Rs ' + r2(ownRate) + ' per share (abhi)</span></div>';
    }

    // 3) requests that arrived at my store
    if (incoming.length) {
      const pend = incoming.filter(r => r.status === 'pending');
      h += sec('Requests for your store' + (pend.length ? ' (' + pend.length + ' pending)' : ''));
      incoming.slice(0, 50).forEach(r => {
        const isPend = r.status === 'pending';
        const label = r.kind === 'buy' ? 'wants to buy' : 'wants to sell back';
        h += '<div class="stock-card ' + (isPend ? 'restock' : '') + '" style="margin-bottom:8px">' +
             '<div class="stock-name">' + esc(up(r.buyer_username)) + ' ' + label + ' ' + r2(r.qty) + ' shares</div>' +
             '<div class="stock-meta">Unki request ka rate ' + rs(r.rate) + ' · total ' + rs(num(r.qty) * num(r.rate)) + ' · ' + when(r.created_at) + '</div>' +
             (r.status === 'approved' ? '<span class="stock-badge ok">Approved at ' + rs(r.final_rate) + ' · ' + rs(r.amount) + '</span>' :
              r.status === 'rejected' ? '<span class="stock-badge fail">Rejected</span>' :
              r.status === 'cancelled' ? '<span class="stock-badge fail">Cancelled</span>' :
              '<div class="btn-row" style="margin-top:8px"><button class="add-btn secondary" style="margin-bottom:0" data-act="approve" data-id="' + r.id + '">Approve</button>' +
              '<button class="add-btn" style="margin-bottom:0;background:#7a1010" data-act="reject" data-id="' + r.id + '">Reject</button></div>') +
             '</div>';
      });
    }

    // 4) my requests (I am the buyer)
    h += sec('Your requests');
    if (!mine.length) h += box('<div class="no-results">Abhi koi request nahi bheji.</div>');
    else mine.slice(0, 50).forEach(r => {
      const badge = r.status === 'approved' ? 'ok' : r.status === 'pending' ? 'restock' : 'fail';
      const stxt = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected', cancelled: 'Cancelled' }[r.status] || r.status;
      const money = r.status === 'approved' ? ' · ' + rs(r.amount) + ' (at ' + rs(r.final_rate) + ')' : ' · at ' + rs(r.rate);
      h += '<div class="ledger-line"><div class="l-desc"><div class="l-name"><span class="cat-badge ' + (r.kind === 'buy' ? 'business' : 'personal') + '">' +
           (r.kind === 'buy' ? 'Buy' : 'Sell') + '</span>' + esc(shopName(r.store_username)) + '</div>' +
           '<div class="l-meta">' + r2(r.qty) + ' shares' + esc(money) + ' · ' + when(r.created_at) + '</div></div>' +
           '<div style="display:flex;align-items:center;gap:6px"><span class="stock-badge ' + badge + '">' + stxt + '</span>' +
           (r.status === 'pending' ? '<button class="back-btn" data-act="cancel" data-id="' + r.id + '">Cancel</button>' : '') + '</div></div>';
    });

    // 5) stores I can invest in
    h += sec('Stores you can invest in');
    const others = otherShops();
    if (S.err && !S.shops.length) h += box('<div class="no-results">Stores load nahi ho sake.</div>');
    else if (!others.length) h += box('<div class="no-results">Abhi koi aur store register nahi hua.</div>');
    else others.forEach(s => {
      const rt = rateOf(s), av = availOf(s.username);
      h += '<div class="stock-card" style="margin-bottom:8px">' +
           '<div class="stock-name">' + esc(s.shop_name) + '</div>' +
           '<div class="stock-meta">' + esc(up(s.username)) + ' · ' + esc([s.city, s.country].filter(Boolean).join(', ') || 'Location unknown') + '</div>' +
           '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:4px">' +
           '<span class="stock-badge ok">' + rs(rt) + ' per share</span>' +
           '<span class="stock-badge ' + (av > 0 ? 'ok' : 'fail') + '">' + av + ' available</span>' +
           '<button class="back-btn" data-act="buy" data-store="' + esc(s.username) + '" style="margin-left:auto">Buy</button></div></div>';
    });

    // 6) old local deals (before the approval system). Only index.html has these.
    if (legacy.length) {
      h += sec('Old local deals (purane)');
      h += box(legacy.slice().sort((a, b) => b.time - a.time).map(d =>
        '<div class="ledger-line"><div class="l-desc"><div class="l-name"><span class="cat-badge ' + (d.type === 'buy' ? 'business' : 'personal') + '">' +
        (d.type === 'buy' ? 'Bought' : 'Sold') + '</span>' + esc(d.store) + '</div>' +
        '<div class="l-meta">' + r2(d.qty) + ' shares × ' + rs(d.rate) + ' · ' + when(d.time) + '</div></div>' +
        '<div style="display:flex;align-items:center;gap:6px"><div class="l-amt" style="white-space:nowrap">' + (d.type === 'buy' ? '-' : '+') + rs(d.amount) + '</div>' +
        '<button class="back-btn" data-act="dellegacy" data-id="' + esc(d.id) + '">Delete</button></div></div>').join(''));
    }

    root.innerHTML = h;
  }

  // ---------- actions ----------
  async function decide(id, approve) {
    const r = S.reqs.find(x => String(x.id) === String(id));
    if (!r) return;
    if (approve) {
      const rate = r2(CTX.myRate());
      if (!(rate > 0)) return toast('Aap ke store ki value abhi 0 hai. Pehle cash ya stock add karein.');
      const total = r2(num(r.qty) * rate);
      const what = r.kind === 'buy'
        ? up(r.buyer_username) + ' aap se ' + r.qty + ' shares kharidna chahte hain. Aap ko cash milega.'
        : up(r.buyer_username) + ' aap ko ' + r.qty + ' shares wapas bech rahe hain. Cash aap ke haath se jaayega.';
      if (!window.confirm(what + '\n\nRate (abhi ka): ' + rs(rate) + ' per share\nTotal: ' + rs(total) + '\n\nApprove karein?')) return;
      const res = await CTX.rpc('share_request_decide', { p_id: Number(id), p_approve: true, p_rate: rate });
      if (res.error) return toast(errText(res.error));
      toast('Approve ho gaya');
    } else {
      if (!window.confirm('Ye request reject karein?')) return;
      const res = await CTX.rpc('share_request_decide', { p_id: Number(id), p_approve: false, p_rate: 0 });
      if (res.error) return toast(errText(res.error));
      toast('Request reject ho gayi');
    }
    refresh();
  }

  async function cancel(id) {
    if (!window.confirm('Ye request cancel karein?')) return;
    const res = await CTX.rpc('share_request_cancel', { p_id: Number(id) });
    if (res.error) return toast(errText(res.error));
    toast('Request cancel ho gayi');
    refresh();
  }

  function onRootClick(e) {
    const b = e.target.closest && e.target.closest('[data-act]');
    if (!b) return;
    const a = b.getAttribute('data-act'), id = b.getAttribute('data-id'), st = b.getAttribute('data-store') || '';
    if (a === 'buy' || a === 'sell') return CTX.openModal({ kind: a, sid: st });
    if (a === 'approve') return decide(id, true);
    if (a === 'reject') return decide(id, false);
    if (a === 'cancel') return cancel(id);
    if (a === 'dellegacy' && CTX.deleteLegacy && window.confirm('Ye purana local deal delete karein? Cash bhi badlega.')) {
      CTX.deleteLegacy(id); paintAll();
    }
  }

  // ---------- data loading ----------
  function paintAll() { roots().forEach(paint); badge(); }

  function badge() {
    S.pending = S.reqs.filter(r => r.i_am_store && r.status === 'pending').length;
    if (CTX && CTX.onBadge) CTX.onBadge(S.pending);
  }

  async function load() {
    if (!CTX) return;
    if (CTX.guest && CTX.guest()) { S.err = 'Share ke liye account login chahiye.'; S.loaded = true; paintAll(); return; }
    const grab = async fn => { try { return await fn(); } catch (e) { S.err = errText(e); return null; } };
    const [shops, reqs, st] = await Promise.all([
      grab(() => CTX.shops()),
      grab(() => q('my_share_requests')),
      grab(() => q('public_share_status'))
    ]);
    if (shops) { S.shops = shops; }
    if (reqs) { S.reqs = reqs; }
    if (st) { S.out = {}; st.forEach(x => { S.out[lower(x.username)] = num(x.outstanding); }); }
    if (shops || reqs || st) S.err = '';
    S.loaded = true;
    if (reqs && syncDeals() && CTX.afterSync) CTX.afterSync();
    paintAll();
  }

  function refresh() { return load(); }

  // ---------- dialog: buy / sell request ----------
  function buildModal(pre, close) {
    const kind = pre && pre.kind === 'sell' ? 'sell' : 'buy';
    const ov = document.createElement('div');
    ov.className = 'modal-overlay';
    const box = document.createElement('div');
    box.className = 'modal';
    ov.appendChild(box);
    box.addEventListener('click', e => e.stopPropagation());
    ov.addEventListener('click', e => { if (e.target === ov) close(); });

    const opts = kind === 'buy'
      ? otherShops().map(x => ({ v: x.username, t: x.shop_name + ' · ' + rs(rateOf(x)) + ' per share · ' + availOf(x.username) + ' available' }))
      : holdings().map(x => ({ v: x.store, t: shopName(x.store) + ' · ' + r2(x.qty) + ' shares' }));

    box.innerHTML =
      '<h3>' + (kind === 'buy' ? 'Buy shares' : 'Sell shares') + '</h3>' +
      '<div class="field"><label>' + (kind === 'buy' ? 'Store' : 'Holding') + '</label><select id="sh-pick"></select></div>' +
      '<div class="field"><label>Shares kitne? (poora number)</label><input id="sh-qty" type="number" inputmode="numeric" min="1" step="1" placeholder="e.g. 10"></div>' +
      '<div class="calc-preview" id="sh-prev"></div>' +
      '<div class="ow-note" style="margin:0 0 6px">' + (kind === 'buy'
        ? 'Ye request store owner ko jaayegi. Owner approve karega to shares aap ke Share account mein aa jaayenge. Payment owner ko direct karein.'
        : 'Ye request store owner ko jaayegi. Approve hone par shares wapas hongi aur amount aap ko milega.') + '</div>' +
      '<div class="modal-actions"><button class="cancel" type="button">Cancel</button>' +
      '<button class="confirm blue" id="sh-go" type="button"' + (opts.length ? '' : ' disabled') + '>' +
      (kind === 'buy' ? 'Request bhejein' : 'Sell request bhejein') + '</button></div>';

    const sel = box.querySelector('#sh-pick'), qEl = box.querySelector('#sh-qty'),
          prev = box.querySelector('#sh-prev'), go = box.querySelector('#sh-go');
    if (!opts.length) {
      sel.innerHTML = '<option value="">' + (kind === 'buy' ? 'Abhi koi store nahi' : 'Aap ke paas koi share nahi') + '</option>';
    } else opts.forEach(o => {
      const op = document.createElement('option');
      op.value = o.v; op.textContent = o.t;
      if (pre && pre.sid && lower(pre.sid) === lower(o.v)) op.selected = true;
      sel.appendChild(op);
    });
    box.querySelector('.cancel').onclick = close;

    const cur = () => {
      const sid = sel.value;
      if (kind === 'buy') return { sid, rate: rateOf(shopOf(sid)), avail: availOf(sid) };
      return { sid, rate: rateOf(shopOf(sid)), held: heldIn(sid) };
    };
    const update = () => {
      const c = cur(), n = Number(qEl.value) || 0;
      if (!opts.length) { prev.textContent = ''; return; }
      if (!(c.rate > 0)) { prev.textContent = 'Is store ki value abhi 0 hai. Request nahi ja sakti.'; return; }
      prev.textContent = kind === 'buy'
        ? n + ' × ' + rs(c.rate) + ' = ' + rs(n * c.rate) + ' · Available: ' + c.avail
        : n + ' × ' + rs(c.rate) + ' (approx) = ' + rs(n * c.rate) + ' · Aap ke shares: ' + r2(c.held);
    };
    sel.onchange = update;
    qEl.oninput = update;
    update();

    go.onclick = async () => {
      if (!opts.length) return;
      const sid = sel.value, n = Number(qEl.value);
      if (!sid) return toast('Pehle store chunein.');
      if (!(n >= 1) || n !== Math.floor(n) || n > TOTAL) return toast('Shares 1 ya zyada poore number mein likhein.');
      const c = cur();
      if (!(c.rate > 0)) return toast('Is store ki value abhi 0 hai.');
      if (kind === 'buy' && n > c.avail) return toast('Sirf ' + c.avail + ' shares available hain.');
      if (kind === 'sell' && n > c.held + 1e-6) return toast('Aap ke sirf ' + r2(c.held) + ' shares hain.');
      go.disabled = true;
      const res = await CTX.rpc('share_request_create', { p_store: sid, p_kind: kind, p_qty: n, p_rate: c.rate });
      go.disabled = false;
      if (res.error) return toast(errText(res.error));
      toast('Request store owner ko bhej di gayi. Approve hone par shares aap ke account mein aayenge.');
      close();
      refresh();
    };
    return ov;
  }

  // ---------- public API ----------
  const CSS = '.sh-badge{display:inline-block;margin-left:6px;background:var(--ledger-red,#8B2635);color:var(--bg,#fff);font-size:11px;font-weight:700;padding:1px 7px;border-radius:99px;vertical-align:middle}' +
              '.kh-share .stock-card{position:relative}';
  function injectCss() {
    if (document.getElementById('kh-share-css')) return;
    const s = document.createElement('style'); s.id = 'kh-share-css'; s.textContent = CSS; document.head.appendChild(s);
  }

  function setContext(ctx) {
    CTX = ctx;
    injectCss();
  }

  // A new Share section root. It paints from the shared state at once, then loads fresh data.
  function screen() {
    const root = document.createElement('div');
    root.className = 'kh-share';
    root.addEventListener('click', onRootClick);
    if (!CTX) { root.innerHTML = '<div class="no-results">Share load nahi hua.</div>'; return root; }
    paint(root);
    load();
    return root;
  }

  function mountIndex() {
    const ks = window.__ks, kd = window.__kd;
    if (!ks || !kd) return;
    const ledgerNow = () => kd.get();

    setContext({
      rpc: (fn, args) => Promise.resolve(ks.rpc(fn, args)).then(r => r || { data: null, error: null }, e => ({ data: null, error: e })),
      shops: () => ks.publicShops(),
      me: () => ({ username: lower(ks.username), uid: ks.userId ? ks.userId() : '' }),
      guest: () => !!ks.guest,
      myRate: () => rateOf({ value: kd.snapshot().value }),
      ownStoreName: () => (ledgerNow().shop ? kd.snapshot().shop : ''),
      legacy: () => (ledgerNow().shareDeals || []).filter(d => d.req == null),
      deleteLegacy: id => {
        const D = ledgerNow();
        D.shareDeals = (D.shareDeals || []).filter(x => String(x.id) !== String(id));
        kd.save();
      },
      syncLedger: reqs => {
        const D = ledgerNow();
        D.shareDeals = D.shareDeals || [];
        const have = new Set(D.shareDeals.filter(d => d.req != null).map(d => d.role + ':' + d.req));
        const me = lower(ks.username), shop = ledgerNow().shop ? kd.snapshot().shop : '';
        let added = 0;
        reqs.forEach(r => {
          const role = r.i_am_store ? 'owner' : 'buyer';
          if (have.has(role + ':' + r.id)) return;
          const mine = role === 'owner';
          // owner gets cash on a buy request, pays cash on a sell request. The buyer is the opposite.
          const type = (r.kind === 'buy') === mine ? 'sell' : 'buy';
          D.shareDeals.push({
            id: 'r' + r.id + role.charAt(0), req: r.id, role, type,
            sid: mine ? me : lower(r.store_username),
            store: mine ? shop : shopName(r.store_username),
            qty: num(r.qty), rate: num(r.final_rate), amount: num(r.amount),
            time: Date.parse(r.decided_at) || Date.now(),
            with: mine ? lower(r.buyer_username) : lower(r.store_username)
          });
          have.add(role + ':' + r.id);
          added++;
        });
        if (added) kd.save();
        return added > 0;
      },
      afterSync: () => {
        // only redraw the whole app while the Share tab is open and no dialog is up
        if (kd.screen() === 'share' && !kd.hasModal()) kd.render();
      },
      openModal: pre => kd.openModal(Object.assign({ type: 'share' }, pre)),
      toast: m => kd.toast(m),
      onBadge: () => updateTabBadge()
    });

    window.KHShare = {
      screen: screen,
      modal: pre => buildModal(pre, () => kd.closeModal()),
      badgeHtml: badgeHtml,
      refresh: refresh
    };

    // keep the badge and the ledger current even if the Share tab is not open
    setTimeout(() => load(), 2500);
    setInterval(() => { if (!document.hidden && !(ks.guest)) load(); }, 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  }

  function badgeHtml() { return S.pending ? '<span class="sh-badge">' + S.pending + '</span>' : ''; }
  function updateTabBadge() {
    const b = document.getElementById('tab-share-b');
    if (b) b.innerHTML = badgeHtml();
  }

  window.KHShareUI = { setContext, screen, refresh, modal: buildModal, badgeHtml, mountIndex, holdings, rateOf, shopOf, availOf, errText, rs, r2, TOTAL, S };
})();
