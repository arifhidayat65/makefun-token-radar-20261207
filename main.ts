// Token Launch Radar — a comps-calibrated implied-value board.
//
// The sealed snapshot is the only input. Protocols that already record a
// token (mcap present) form the calibration set: their market-cap / TVL
// ratios, grouped by category and shrunk toward the global median, price
// the protocols that record no token. Momentum, time tracked without a
// token, and chain breadth adjust each estimate. Nothing is hardcoded by
// name; every figure below is derived from the snapshot's own fields.

import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';

interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

const ROOT = dirname(fileURLToPath(import.meta.url));
const DAY = 86_400_000;

// Categories whose TVL is mostly someone else's token in another wrapper:
// a "launch" there would double-count an asset that already trades.
const WRAPPER_CATEGORIES = new Set([
  'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking',
  'Restaked BTC', 'CEX',
]);
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
const WRAPPER_WORD = /\b(wrapped|staked|staking)\b/i;
const VERSION_SUFFIX = /\s(v\d+(\.\d+)?|\d+\.0)$/i;

function recordsToken(p: Protocol): boolean {
  return p.gecko_id !== null || p.symbol !== null;
}

// The radar's universe: every protocol that records no token and is not a
// wrapped / staked / bridged product of one that trades. This mirrors the
// house watchlist rule without its $50M floor, so the board also catches
// the early protocols below the floor.
function isRadarSubject(p: Protocol): boolean {
  if (recordsToken(p)) return false;
  if (p.category !== null && WRAPPER_CATEGORIES.has(p.category)) return false;
  if (WRAPPER_WORD.test(p.name) || VERSION_SUFFIX.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  return p.tvl_usd > 0;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const next = sorted[Math.min(base + 1, sorted.length - 1)];
  return sorted[base] + rest * (next - sorted[base]);
}

interface Calibration {
  globalMedian: number;
  compCount: number;
  byCategory: Map<string, { n: number; median: number; multiple: number; p25: number; p75: number }>;
}

// Market-cap / TVL multiples from token-recording protocols. Ratios are
// winsorized so one memecoin outlier cannot price a whole category, and a
// category with few comps is shrunk toward the global median (k = 6
// pseudo-observations) instead of being trusted at face value.
function calibrate(protocols: Protocol[]): Calibration {
  const ratiosOf = (list: Protocol[]) =>
    list
      .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
      .map((p) => clamp((p.mcap_usd as number) / p.tvl_usd, 0.005, 5))
      .sort((a, b) => a - b);

  const all = ratiosOf(protocols);
  const globalMedian = quantile(all, 0.5);
  const groups = new Map<string, Protocol[]>();
  for (const p of protocols) {
    const key = p.category ?? 'Uncategorized';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(p);
  }

  const byCategory = new Map<string, { n: number; median: number; multiple: number; p25: number; p75: number }>();
  for (const [category, members] of groups) {
    const ratios = ratiosOf(members);
    if (ratios.length === 0) continue;
    const median = quantile(ratios, 0.5);
    const shrunk = Math.exp(
      (ratios.length * Math.log(median) + 6 * Math.log(globalMedian)) / (ratios.length + 6),
    );
    byCategory.set(category, {
      n: ratios.length,
      median,
      multiple: clamp(shrunk, 0.025, 1.35),
      p25: quantile(ratios, 0.25),
      p75: quantile(ratios, 0.75),
    });
  }
  return { globalMedian, compCount: all.length, byCategory };
}

function ageDays(p: Protocol, asOf: string): number | null {
  if (!p.listed_at) return null;
  const listed = Date.parse(p.listed_at + 'T00:00:00Z');
  const ref = Date.parse(asOf + 'T00:00:00Z');
  if (Number.isNaN(listed) || Number.isNaN(ref)) return null;
  return Math.max(0, Math.round((ref - listed) / DAY));
}

interface Valuation {
  implied: number;
  low: number;
  high: number;
  multiple: number;
  compN: number;
  momentum: number;
  maturity: number;
  breadth: number;
  score: number;
  tier: string;
}

// Implied launch value. TVL enters with a 0.94 exponent anchored at the
// $50M watchlist floor, so a $2.7B curator is worth more than a $60M one
// without being worth 45x as much. The category multiple prices it; 7-day
// momentum, years tracked with no token, and chain breadth adjust it.
function valueProtocol(p: Protocol, snap: Snapshot, cal: Calibration): Valuation {
  const category = p.category ?? 'Uncategorized';
  const comp = cal.byCategory.get(category);
  const multiple = comp ? comp.multiple : cal.globalMedian;
  const compN = comp ? comp.n : 0;

  const anchor = snap.floor_usd;
  const tvlBase = Math.pow(p.tvl_usd, 0.94) * Math.pow(anchor, 0.06);

  const change = p.change_7d === null ? 0 : clamp(p.change_7d, -25, 25);
  const momentum = clamp(Math.exp(0.012 * change), 0.74, 1.35);

  const age = ageDays(p, snap.as_of);
  const years = age === null ? null : age / 365.25;
  const maturity = years === null ? 0.95 : 0.82 + 0.07 * Math.min(years, 4);

  const breadth = clamp(0.92 + 0.03 * Math.log2(1 + p.chains.length), 0.92, 1.12);

  const implied = Math.max(1, Math.round(tvlBase * multiple * momentum * maturity * breadth));

  // Range from the category's own interquartile spread when comps exist,
  // widened when the comp set is thin or momentum is unreported.
  const spread = comp && comp.median > 0
    ? clamp(Math.sqrt(comp.p75 / Math.max(comp.p25, 0.005)), 1.35, 3.2)
    : 2.4;
  const thinness = compN >= 8 ? 1 : compN >= 3 ? 1.18 : 1.38;
  const band = spread * thinness * (p.change_7d === null ? 1.12 : 1);
  const low = Math.max(1, Math.round(implied / band));
  const high = Math.round(implied * band);

  // Radar score (0-100): how much attention the protocol earns, separate
  // from what a launch might be worth. Scale, momentum, staying power,
  // breadth and comp depth each contribute; watchlist members get a small
  // confirmation bonus because the house rule already screened them.
  const scalePts = 34 * clamp((Math.log10(p.tvl_usd) - 6.7) / 2.8, 0, 1);
  const momentumPts = 18 * clamp(0.5 + change / 40, 0, 1);
  const agePts = years === null ? 6 : 16 * clamp(years / 3.5, 0, 1);
  const breadthPts = 12 * clamp(Math.log2(1 + p.chains.length) / 4, 0, 1);
  const compPts = 12 * clamp(compN / 10, 0, 1);
  const watchPts = snap.watchlist.includes(p.slug) ? 8 : 0;
  const score = Math.round(clamp(scalePts + momentumPts + agePts + breadthPts + compPts + watchPts, 1, 100));
  const tier = score >= 66 ? 'Prime' : score >= 52 ? 'Strong' : score >= 40 ? 'Watch' : 'Early';

  return { implied, low, high, multiple, compN, momentum, maturity, breadth, score, tier };
}

// ---- Farm plans -----------------------------------------------------------
// Concrete, category-aware playbooks. Position sizes scale with the
// protocol's TVL tier; every plan states its cost, its cadence and its
// exit rule, and none of them promises a points program exists — the
// snapshot cannot know that, so each plan says to verify first.

function sizeBand(tvl: number): { test: string; core: string; weeks: string } {
  if (tvl >= 500_000_000) return { test: '$50', core: '$500-$2,000', weeks: '8-12 weeks' };
  if (tvl >= 100_000_000) return { test: '$25', core: '$250-$1,000', weeks: '6-10 weeks' };
  if (tvl >= 25_000_000) return { test: '$10', core: '$100-$500', weeks: '4-8 weeks' };
  return { test: '$5', core: '$50-$250', weeks: '4-6 weeks' };
}

const CATEGORY_ACTIONS: Record<string, string> = {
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

function farmPlan(p: Protocol, v: Valuation): string[] {
  const band = sizeBand(p.tvl_usd);
  const chain = p.chains[0] ?? 'its home chain';
  const action = CATEGORY_ACTIONS[p.category ?? '']
    ?? 'Use the core product with a real position and repeat the main action weekly so usage is attributable to your wallet';
  const momentumNote = p.change_7d === null
    ? 'TVL momentum is unreported in the snapshot, so re-check the live figure before sizing up'
    : p.change_7d < -8
      ? `TVL fell ${Math.abs(p.change_7d).toFixed(1)}% in seven days, so stage entries and wait for the decline to flatten`
      : p.change_7d > 5
        ? `TVL grew ${p.change_7d.toFixed(1)}% in seven days; enter in tranches instead of chasing the move`
        : 'TVL momentum is broadly flat, so a steady weekly cadence beats timing entries';

  return [
    `Verify first (15 min, $0): confirm ${p.name} records no token on its DefiLlama listing and find the official app and docs from that listing; never farm from a search-ad link.`,
    `Test transaction (${band.test}, ~10 min): bridge or buy a small balance on ${chain}, make one ${band.test} deposit, and confirm the position shows in the app before committing more.`,
    `Core position (${band.core}, held ${band.weeks}): ${action.charAt(0).toLowerCase()}${action.slice(1)}.`,
    `Cadence (10 min/week): repeat one genuine action weekly for ${band.weeks}, keep a dated log of balances, and check whether a points, quest or testnet program is live before assuming one exists.`,
    `Risk rule: ${momentumNote}; cap total exposure at an amount you can leave illiquid, and exit if TVL drops 35% from entry or the team goes silent for a month.`,
    `Launch readiness (30 min once): follow the official announcement channel, pre-register the farming wallet if a checker opens, and never sign a claim transaction from an unsolicited link.`,
  ];
}

// ---- Board assembly -------------------------------------------------------

interface Row {
  rank: number;
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  implied_value_usd: number;
  value_low_usd: number;
  value_high_usd: number;
  multiple: number;
  comp_count: number;
  momentum_factor: number;
  maturity_factor: number;
  breadth_factor: number;
  score: number;
  tier: string;
  farm_steps: string[];
}

function buildBoard(snap: Snapshot): { rows: Row[]; cal: Calibration } {
  const cal = calibrate(snap.protocols);
  const watch = new Set(snap.watchlist);
  const subjects = snap.protocols.filter(isRadarSubject);
  // The watchlist is a floor: guarantee coverage even if a future snapshot
  // names a protocol the universe filter would have screened out.
  const covered = new Set(subjects.map((p) => p.slug));
  for (const p of snap.protocols) {
    if (watch.has(p.slug) && !covered.has(p.slug)) subjects.push(p);
  }

  const valued = subjects.map((p) => ({ p, v: valueProtocol(p, snap, cal) }));
  valued.sort((a, b) => b.v.implied - a.v.implied || b.p.tvl_usd - a.p.tvl_usd || a.p.slug.localeCompare(b.p.slug));

  const rows: Row[] = valued.map(({ p, v }, i) => ({
    rank: i + 1,
    slug: p.slug,
    name: p.name,
    category: p.category ?? 'Uncategorized',
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    listed_at: p.listed_at,
    age_days: ageDays(p, snap.as_of),
    watchlist: watch.has(p.slug),
    implied_value_usd: v.implied,
    value_low_usd: v.low,
    value_high_usd: v.high,
    multiple: Number(v.multiple.toFixed(4)),
    comp_count: v.compN,
    momentum_factor: Number(v.momentum.toFixed(4)),
    maturity_factor: Number(v.maturity.toFixed(4)),
    breadth_factor: Number(v.breadth.toFixed(4)),
    score: v.score,
    tier: v.tier,
    farm_steps: farmPlan(p, v),
  }));
  return { rows, cal };
}

// Compact dashboard payload: rows as arrays against shared dictionaries so
// data.js plus the page source stays inside the dossier's 64 KB text cap.
function dashboardData(snap: Snapshot, rows: Row[], cal: Calibration): string {
  const categories = [...new Set(rows.map((r) => r.category))].sort();
  const catIndex = new Map(categories.map((c, i) => [c, i]));
  const tiers = ['Prime', 'Strong', 'Watch', 'Early'];
  const compact = rows.map((r) => [
    r.rank, r.name, r.slug, catIndex.get(r.category), r.tvl_usd,
    r.change_7d === null ? null : Number(r.change_7d.toFixed(2)),
    r.age_days, r.chains.length, r.implied_value_usd, r.value_low_usd,
    r.value_high_usd, r.score, tiers.indexOf(r.tier), r.watchlist ? 1 : 0,
    Number(r.multiple.toFixed(3)), r.comp_count, r.chains.slice(0, 4).join(', '),
    Number(r.momentum_factor.toFixed(3)), Number(r.maturity_factor.toFixed(3)),
    Number(r.breadth_factor.toFixed(3)),
  ]);
  const calibration = [...cal.byCategory.entries()]
    .map(([category, c]) => [category, c.n, Number(c.median.toFixed(3)), Number(c.multiple.toFixed(3))])
    .sort((a, b) => (b[1] as number) - (a[1] as number));
  const payload = {
    asOf: snap.as_of,
    source: snap.source,
    floor: snap.floor_usd,
    protocolCount: snap.protocols.length,
    watchlistCount: snap.watchlist.length,
    compCount: cal.compCount,
    globalMedian: Number(cal.globalMedian.toFixed(3)),
    categories,
    tiers,
    calibration,
    rows: compact,
  };
  return 'window.RADAR=' + JSON.stringify(payload) + ';\n';
}

function parseArgs(argv: string[]): { input: string; output: string } {
  let input = '/input/snapshot.json';
  let output = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--input' && argv[i + 1]) input = argv[++i];
    if (argv[i] === '--output' && argv[i + 1]) output = argv[++i];
  }
  return { input, output };
}

function main(): void {
  const { input, output } = parseArgs(process.argv.slice(2));
  const snap = JSON.parse(readFileSync(input, 'utf8')) as Snapshot;
  const { rows, cal } = buildBoard(snap);

  mkdirSync(output, { recursive: true });
  const board = {
    as_of: snap.as_of,
    source: snap.source,
    floor_usd: snap.floor_usd,
    method: 'Category mcap/TVL multiples from token-recording protocols in the same snapshot, shrunk toward the global median; TVL^0.94 anchored at the floor; momentum, maturity and breadth adjustments. Implied value is a model estimate, not a prediction that a token will launch.',
    calibration: {
      comp_count: cal.compCount,
      global_median_multiple: Number(cal.globalMedian.toFixed(4)),
    },
    rows,
  };
  writeFileSync(join(output, 'board.json'), JSON.stringify(board, null, 1) + '\n');

  cpSync(join(ROOT, 'dashboard'), join(output, 'dashboard'), { recursive: true });
  cpSync(join(ROOT, 'screenshots'), join(output, 'screenshots'), { recursive: true });
  writeFileSync(join(output, 'dashboard', 'data.js'), dashboardData(snap, rows, cal));
  writeFileSync(join(output, 'dossier.json'), buildDossier(output, { text_max_bytes: 65536 }));

  const watchCovered = rows.filter((r) => r.watchlist).length;
  console.log(`board: ${rows.length} rows, watchlist covered ${watchCovered}/${snap.watchlist.length}, comps ${cal.compCount}`);
  console.log(`top: ${rows[0].name} $${rows[0].implied_value_usd.toLocaleString('en-US')}`);
}

main();
