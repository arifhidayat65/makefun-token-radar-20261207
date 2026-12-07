'use strict';
/* Token Launch Radar dashboard.
   Data arrives as compact arrays in data.js (window.RADAR), written by
   main.ts from the sealed snapshot. Column order:
   rank, name, slug, categoryIdx, tvl, change7d, ageDays, chainCount,
   implied, low, high, score, tierIdx, watchlist, multiple, compCount,
   chains, momentum, maturity, breadth. */
const D = window.RADAR;
const $ = (id) => document.getElementById(id);
const rows = D.rows.map((r) => ({
  rank: r[0], name: r[1], slug: r[2], category: D.categories[r[3]], tvl: r[4],
  change: r[5], ageDays: r[6], chainCount: r[7], implied: r[8], low: r[9],
  high: r[10], score: r[11], tier: D.tiers[r[12]], watch: r[13] === 1,
  multiple: r[14], comps: r[15], chains: r[16], momentum: r[17],
  maturity: r[18], breadth: r[19],
}));
const bySlug = new Map(rows.map((r) => [r.slug, r]));
const maxImplied = Math.max(...rows.map((r) => r.implied));

function money(v) {
  if (v >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
  if (v >= 1e6) return '$' + (v / 1e6).toFixed(v >= 1e8 ? 0 : 1) + 'M';
  if (v >= 1e3) return '$' + (v / 1e3).toFixed(0) + 'K';
  return '$' + Math.round(v);
}
function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function ageLabel(days) {
  if (days === null) return 'tracking date n/a';
  if (days < 60) return days + 'd tracked';
  if (days < 730) return (days / 30.44).toFixed(0) + 'mo tracked';
  return (days / 365.25).toFixed(1) + 'y tracked';
}
function changeCell(v) {
  if (v === null) return '<span class="flat">n/a</span>';
  const cls = v > 0.05 ? 'pos' : v < -0.05 ? 'neg' : 'flat';
  return '<span class="' + cls + '">' + (v > 0 ? '+' : '') + v.toFixed(1) + '%</span>';
}

/* ---------- header, KPIs, method ---------- */
function renderHeader() {
  $('snapshotMeta').innerHTML =
    'Sealed snapshot <b>' + esc(D.asOf) + '</b> · ' + esc(D.source) +
    '<br>Watchlist floor ' + money(D.floor) + ' TVL · no network, renders offline';
  const watchTvl = rows.filter((r) => r.watch).reduce((s, r) => s + r.tvl, 0);
  const boardTvl = rows.reduce((s, r) => s + r.tvl, 0);
  const prime = rows.filter((r) => r.tier === 'Prime').length;
  const kpis = [
    ['Radar universe', rows.length, 'pre-token protocols ranked', 'amber'],
    ['Watchlist covered', D.watchlistCount + '/' + D.watchlistCount, money(watchTvl) + ' TVL above the floor', 'teal'],
    ['Board TVL', money(boardTvl), 'across ' + rows.length + ' protocols', ''],
    ['Token comps', D.compCount, 'global median ' + D.globalMedian.toFixed(2) + '× TVL', ''],
    ['Prime signals', prime, 'score 66+ of 100', 'amber'],
    ['Top implied', money(rows[0].implied), esc(rows[0].name), 'teal'],
  ];
  $('kpis').innerHTML = kpis.map(([label, value, sub, cls]) =>
    '<div class="kpi"><div class="label">' + label + '</div><div class="value ' + cls + '">' +
    value + '</div><div class="sub">' + sub + '</div></div>').join('');
  $('methodUniverse').textContent =
    D.protocolCount + ' snapshot protocols → ' + rows.length +
    ' that record no token and are not wrapped, staked, bridged or CEX products';
  $('methodCalibration').textContent =
    D.compCount + ' token-recording protocols price each category by mcap/TVL, ' +
    'winsorized and shrunk toward the ' + D.globalMedian.toFixed(2) + '× global median';
  $('boardSubtitle').textContent =
    rows.length + ' protocols ranked by implied launch value · click a row for its valuation bridge and farm plan';
}

/* ---------- board table ---------- */
const state = { search: '', category: '', tier: '', minTvl: 0, watchOnly: false, sort: 'rank', dir: 1 };
const SORT_KEYS = {
  rank: (r) => r.rank, name: (r) => r.name.toLowerCase(), tvl: (r) => r.tvl,
  change: (r) => (r.change === null ? -999 : r.change),
  implied: (r) => r.implied, score: (r) => r.score,
};

function filteredRows() {
  const q = state.search.trim().toLowerCase();
  const out = rows.filter((r) =>
    (!q || r.name.toLowerCase().includes(q) || r.slug.includes(q)) &&
    (!state.category || r.category === state.category) &&
    (!state.tier || r.tier === state.tier) &&
    r.tvl >= state.minTvl &&
    (!state.watchOnly || r.watch));
  const key = SORT_KEYS[state.sort];
  out.sort((a, b) => {
    const va = key(a), vb = key(b);
    const cmp = va < vb ? -1 : va > vb ? 1 : a.rank - b.rank;
    return cmp * state.dir;
  });
  return out;
}

function renderBoard() {
  const list = filteredRows();
  $('boardEmpty').hidden = list.length > 0;
  $('boardBody').innerHTML = list.map((r) => {
    const width = Math.max(2, Math.round(100 * Math.log10(r.implied + 1) / Math.log10(maxImplied + 1)));
    return '<tr data-slug="' + esc(r.slug) + '"' + (r.watch ? ' class="watch-row"' : '') + '>' +
      '<td class="num rank">' + r.rank + '</td>' +
      '<td class="proto"><b>' + esc(r.name) + '</b>' +
      (r.watch ? '<span class="watch-badge">WATCHLIST</span>' : '') +
      '<span class="meta">' + esc(r.category) + ' · ' + r.chainCount + ' chain' + (r.chainCount === 1 ? '' : 's') +
      ' · ' + ageLabel(r.ageDays) + '</span></td>' +
      '<td class="num">' + money(r.tvl) + '</td>' +
      '<td class="num">' + changeCell(r.change) + '</td>' +
      '<td class="num value-cell"><span class="amount">' + money(r.implied) + '</span>' +
      '<span class="value-bar"><i style="width:' + width + '%"></i></span></td>' +
      '<td class="num score">' + r.score + '</td>' +
      '<td><span class="tier ' + r.tier + '">' + r.tier + '</span></td></tr>';
  }).join('');
  document.querySelectorAll('#boardBody tr').forEach((tr) => {
    tr.addEventListener('click', () => openDetail(tr.dataset.slug));
  });
  document.querySelectorAll('#board th.sortable').forEach((th) => {
    th.classList.toggle('sorted-desc', th.dataset.sort === state.sort && state.dir === -1);
    th.classList.toggle('sorted-asc', th.dataset.sort === state.sort && state.dir === 1);
  });
}

function bindFilters() {
  const cat = $('fCategory');
  D.categories.forEach((c) => {
    const opt = document.createElement('option');
    opt.value = c; opt.textContent = c; cat.appendChild(opt);
  });
  $('fSearch').addEventListener('input', (e) => { state.search = e.target.value; renderBoard(); });
  cat.addEventListener('change', (e) => { state.category = e.target.value; renderBoard(); });
  $('fTier').addEventListener('change', (e) => { state.tier = e.target.value; renderBoard(); });
  $('fTvl').addEventListener('change', (e) => { state.minTvl = Number(e.target.value); renderBoard(); });
  $('fWatch').addEventListener('change', (e) => { state.watchOnly = e.target.checked; renderBoard(); });
  $('fReset').addEventListener('click', () => {
    Object.assign(state, { search: '', category: '', tier: '', minTvl: 0, watchOnly: false, sort: 'rank', dir: 1 });
    $('filters').reset(); renderBoard();
  });
  document.querySelectorAll('#board th.sortable').forEach((th) => {
    th.addEventListener('click', () => {
      const key = th.dataset.sort;
      if (state.sort === key) state.dir *= -1;
      else { state.sort = key; state.dir = key === 'name' || key === 'rank' ? 1 : -1; }
      renderBoard();
    });
  });
}

/* ---------- scatter + calibration + signals ---------- */
function renderScatter() {
  const W = 360, H = 240, padL = 44, padB = 26, padT = 10, padR = 8;
  const xs = rows.map((r) => Math.log10(r.tvl));
  const ys = rows.map((r) => Math.log10(r.implied));
  const x0 = Math.floor(Math.min(...xs)), x1 = Math.ceil(Math.max(...xs));
  const y0 = Math.floor(Math.min(...ys)), y1 = Math.ceil(Math.max(...ys));
  const X = (v) => padL + (v - x0) / (x1 - x0) * (W - padL - padR);
  const Y = (v) => H - padB - (v - y0) / (y1 - y0) * (H - padB - padT);
  let svg = '';
  for (let gx = x0; gx <= x1; gx++) {
    svg += '<line x1="' + X(gx) + '" y1="' + padT + '" x2="' + X(gx) + '" y2="' + (H - padB) + '" stroke="#1d2a3d"/>' +
      '<text x="' + X(gx) + '" y="' + (H - 8) + '" fill="#64788f" font-size="9" text-anchor="middle">' + money(Math.pow(10, gx)) + '</text>';
  }
  for (let gy = y0; gy <= y1; gy++) {
    svg += '<line x1="' + padL + '" y1="' + Y(gy) + '" x2="' + (W - padR) + '" y2="' + Y(gy) + '" stroke="#1d2a3d"/>' +
      '<text x="' + (padL - 5) + '" y="' + (Y(gy) + 3) + '" fill="#64788f" font-size="9" text-anchor="end">' + money(Math.pow(10, gy)) + '</text>';
  }
  // Parity line: implied value equals TVL.
  const lo = Math.max(x0, y0), hi = Math.min(x1, y1);
  svg += '<line x1="' + X(lo) + '" y1="' + Y(lo) + '" x2="' + X(hi) + '" y2="' + Y(hi) +
    '" stroke="#f5b544" stroke-dasharray="4 4" opacity=".65"/>' +
    '<text x="' + (padL + 4) + '" y="' + (Y(lo) - 6) + '" fill="#f5b544" font-size="9">implied = TVL</text>';
  for (const r of rows) {
    svg += '<circle cx="' + X(Math.log10(r.tvl)).toFixed(1) + '" cy="' + Y(Math.log10(r.implied)).toFixed(1) +
      '" r="' + (r.watch ? 3.4 : 2.4) + '" fill="' + (r.watch ? '#f5b544' : '#2dd4bf') +
      '" opacity="' + (r.watch ? '.95' : '.55') + '"><title>' + esc(r.name) + ' · TVL ' + money(r.tvl) +
      ' · implied ' + money(r.implied) + '</title></circle>';
  }
  const top = rows[0];
  svg += '<text x="' + (W - padR - 4) + '" y="' + (Y(Math.log10(top.implied)) - 8) +
    '" fill="#e8eef6" font-size="10" font-weight="700" text-anchor="end">' + esc(top.name) + '</text>';
  $('scatter').innerHTML = svg;
  const above = rows.filter((r) => r.implied > r.tvl).length;
  $('scatterNote').textContent = above + ' of ' + rows.length +
    ' protocols price above their TVL; the rest sit below parity, where a launch would need growth to clear its own deposit base.';
}

function renderCalibration() {
  const top = D.calibration.slice(0, 10);
  const max = Math.max(...top.map((c) => c[3]));
  $('calibration').innerHTML = top.map(([cat, n, median, multiple]) =>
    '<div class="cal-row"><span class="cat">' + esc(cat) + ' <small>n=' + n + ' · raw ' + median.toFixed(2) + '×</small></span>' +
    '<span class="cal-bar"><i style="width:' + Math.round(100 * multiple / max) + '%"></i></span>' +
    '<span class="mult">' + multiple.toFixed(2) + '×</span></div>').join('') +
    '<p class="footnote">Raw category median → multiple actually used, after shrinkage toward the ' +
    D.globalMedian.toFixed(2) + '× global median. Thin comp sets move least.</p>';
}

function renderSignals() {
  const top = [...rows].sort((a, b) => b.score - a.score || a.rank - b.rank).slice(0, 7);
  $('signals').innerHTML = top.map((r) =>
    '<li data-slug="' + esc(r.slug) + '"><span><b>' + esc(r.name) + '</b>' +
    '<span class="sig-meta">#' + r.rank + ' · ' + esc(r.category) + ' · implied ' + money(r.implied) + '</span></span>' +
    '<span class="sig-score">' + r.score + '</span></li>').join('');
  document.querySelectorAll('#signals li').forEach((li) => {
    li.addEventListener('click', () => openDetail(li.dataset.slug));
  });
}

/* ---------- farm plan (mirrors main.ts) ---------- */
const CATEGORY_ACTIONS = {
  'Risk Curators': 'Deposit into one curated vault and keep the receipt position open; curators reward sticky, sized deposits over churn',
  'Onchain Capital Allocator': 'Allocate into a managed vault strategy and let it compound; record the vault share balance weekly',
  'Dexs': 'Provide liquidity in a core pair and route a few real swaps through the venue each week',
  'Lending': 'Supply a blue-chip asset, borrow a small amount against it, and repay on schedule to build a usage history',
  'Yield': 'Enter the flagship yield vault with a stablecoin position and auto-compound rather than harvesting weekly',
  'Yield Aggregator': 'Deposit into the aggregator vault instead of the underlying farm so the position is attributable to this protocol',
  'RWA': 'Hold the tokenized-asset position through a full yield cycle and complete any KYC the issuer requires early',
  'Derivatives': 'Trade small perpetuals positions weekly and keep margin posted; volume history is the usual eligibility signal',
  'CDP': 'Mint a modest stablecoin position against over-collateralized collateral and keep the ratio comfortably above liquidation',
  'Basis Trading': 'Hold the delta-neutral vault position through funding cycles instead of entering and exiting around announcements',
  'Restaking': 'Restake through the protocol and delegate to an operator, then leave the position untouched between reviews',
  'Staking Pool': 'Stake in the main pool and claim rewards on a monthly cadence so the staking history is continuous',
  'Prediction Market': 'Place small real trades across several markets each week; breadth of markets matters more than one large bet',
  'Payments': 'Route a few genuine payments through the network monthly and keep the receiving balance non-zero',
  'Chain': 'Bridge a working balance in, use two or three native apps, and keep activity spread across separate weeks',
  'Insurance': 'Buy a small cover policy or supply underwriting capital for one full policy period',
  'Liquidity Manager': 'Deposit into a managed liquidity vault and let the manager rebalance; check the position weekly',
  'Collateral Markets': 'Post collateral in the flagship market and maintain the position through at least one market drawdown',
  'Governance Incentives': 'Lock or stake the governance position for the longest reasonable term and vote when proposals open',
  'CeDeFi': 'Keep a funded account balance and use the yield product continuously rather than depositing once',
  'Stablecoin Wrapper': 'Hold the wrapped stablecoin as your working stable balance and use it in one partner protocol',
  'CDP Manager': 'Open a managed CDP position and let the automation defend it; review the collateral ratio weekly',
};

function farmPlan(r) {
  const band = r.tvl >= 5e8 ? ['$50', '$500-$2,000', '8-12 weeks']
    : r.tvl >= 1e8 ? ['$25', '$250-$1,000', '6-10 weeks']
    : r.tvl >= 25e6 ? ['$10', '$100-$500', '4-8 weeks']
    : ['$5', '$50-$250', '4-6 weeks'];
  const chain = (r.chains.split(',')[0] || 'its home chain').trim();
  const action = CATEGORY_ACTIONS[r.category] ||
    'Use the core product with a real position and repeat the main action weekly so usage is attributable to your wallet';
  const risk = r.change === null
    ? 'TVL momentum is unreported in the snapshot, so re-check the live figure before sizing up'
    : r.change < -8
      ? 'TVL fell ' + Math.abs(r.change).toFixed(1) + '% in seven days, so stage entries and wait for the decline to flatten'
      : r.change > 5
        ? 'TVL grew ' + r.change.toFixed(1) + '% in seven days; enter in tranches instead of chasing the move'
        : 'TVL momentum is broadly flat, so a steady weekly cadence beats timing entries';
  return [
    '<b>Verify first (15 min, $0):</b> confirm ' + esc(r.name) + ' records no token on its DefiLlama listing and find the official app and docs from that listing; never farm from a search-ad link.',
    '<b>Test transaction (' + band[0] + ', ~10 min):</b> bridge or buy a small balance on ' + esc(chain) + ', make one ' + band[0] + ' deposit, and confirm the position shows in the app before committing more.',
    '<b>Core position (' + band[1] + ', held ' + band[2] + '):</b> ' + esc(action.charAt(0).toLowerCase() + action.slice(1)) + '.',
    '<b>Cadence (10 min/week):</b> repeat one genuine action weekly for ' + band[2] + ', keep a dated log of balances, and check whether a points, quest or testnet program is live before assuming one exists.',
    '<b>Risk rule:</b> ' + esc(risk) + '; cap total exposure at an amount you can leave illiquid, and exit if TVL drops 35% from entry or the team goes silent for a month.',
    '<b>Launch readiness (30 min once):</b> follow the official announcement channel, pre-register the farming wallet if a checker opens, and never sign a claim transaction from an unsolicited link.',
  ];
}

/* ---------- detail drawer ---------- */
function openDetail(slug) {
  const r = bySlug.get(slug);
  if (!r) return;
  const logMin = Math.log10(Math.min(...rows.map((x) => x.low)));
  const logMax = Math.log10(Math.max(...rows.map((x) => x.high)));
  const pct = (v) => Math.round(100 * (Math.log10(v) - logMin) / (logMax - logMin));
  $('drawerBody').innerHTML =
    '<h2>' + esc(r.name) + (r.watch ? '<span class="watch-badge">WATCHLIST</span>' : '') + '</h2>' +
    '<p class="sub">Rank #' + r.rank + ' · ' + esc(r.category) + ' · records no token in the ' + esc(D.asOf) +
    ' snapshot · ' + ageLabel(r.ageDays) + '</p>' +
    '<div class="detail-kpis">' +
    '<div class="kpi"><div class="label">Implied value</div><div class="value amber">' + money(r.implied) + '</div><div class="sub">range ' + money(r.low) + ' – ' + money(r.high) + '</div></div>' +
    '<div class="kpi"><div class="label">TVL</div><div class="value">' + money(r.tvl) + '</div><div class="sub">7d ' + (r.change === null ? 'n/a' : (r.change > 0 ? '+' : '') + r.change.toFixed(1) + '%') + '</div></div>' +
    '<div class="kpi"><div class="label">Radar score</div><div class="value teal">' + r.score + ' · ' + r.tier + '</div><div class="sub">' + r.chainCount + ' chains</div></div></div>' +
    '<h3>Valuation bridge</h3><dl class="bridge">' +
    '<dt>Category multiple (' + esc(r.category) + ', ' + r.comps + ' token comps)</dt><dd>' + r.multiple.toFixed(2) + '× TVL</dd>' +
    '<dt>TVL base, 0.94 exponent anchored at ' + money(D.floor) + '</dt><dd>' + money(Math.pow(r.tvl, 0.94) * Math.pow(D.floor, 0.06)) + '</dd>' +
    '<dt>Momentum factor (7-day TVL change)</dt><dd>×' + r.momentum.toFixed(2) + '</dd>' +
    '<dt>Maturity factor (time tracked, no token)</dt><dd>×' + r.maturity.toFixed(2) + '</dd>' +
    '<dt>Breadth factor (' + r.chainCount + ' chains)</dt><dd>×' + r.breadth.toFixed(2) + '</dd>' +
    '<dt>Implied launch value</dt><dd>' + money(r.implied) + '</dd></dl>' +
    '<div class="range-track"><span class="range-fill" style="left:' + pct(r.low) + '%;width:' + Math.max(2, pct(r.high) - pct(r.low)) + '%"></span></div>' +
    '<div class="range-labels"><span>' + money(r.low) + '</span><span>comp-spread range</span><span>' + money(r.high) + '</span></div>' +
    '<h3>Chains</h3><p class="sub">' + esc(r.chains) + (r.chainCount > 4 ? ' +' + (r.chainCount - 4) + ' more' : '') + '</p>' +
    '<h3>Farm plan</h3><ol class="plan">' + farmPlan(r).map((s) => '<li>' + s + '</li>').join('') + '</ol>' +
    '<p class="footnote">Estimate only: the snapshot records no token for this protocol; that is not proof none exists, and no launch is predicted.</p>';
  $('drawer').hidden = false;
  $('drawerBackdrop').hidden = false;
}
function closeDetail() {
  $('drawer').hidden = true;
  $('drawerBackdrop').hidden = true;
}
$('drawerClose').addEventListener('click', closeDetail);
$('drawerBackdrop').addEventListener('click', closeDetail);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDetail(); });

/* ---------- boot + screenshot states via hash ---------- */
renderHeader();
bindFilters();
renderBoard();
renderScatter();
renderCalibration();
renderSignals();

const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
if (hash.get('detail')) openDetail(hash.get('detail'));
if (hash.get('category')) {
  state.category = hash.get('category');
  $('fCategory').value = state.category;
  if (hash.get('watch') === '1') { state.watchOnly = true; $('fWatch').checked = true; }
  renderBoard();
}
