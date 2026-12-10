/* Oongalee planner: recommendation engine.
   Pure functions only. No DOM, no network. Works in the browser (window.OongaleePlanner) and in Node (module.exports).
   Stage 1 (strategy) decides an appropriate investment range. Stage 2 (commercial) checks it against thresholds,
   quoted pricing and confirmed inventory. Nothing here invents rates, inventory, reach or share of voice:
   anything not supplied stays null and is reported as information still needed. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OongaleePlanner = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------------- configuration (edit here, not in the UI) ---------------- */
  const CONFIG = {
    /* Proposed internal planning guidelines: share of the relevant OOH budget. Not industry benchmarks. */
    allocation: {
      awareness:     { label: 'Broad awareness',         range: [0.05, 0.10], role: 'adds a seated, social occasion to the reach of the wider OOH plan' },
      reinforcement: { label: 'Contextual reinforcement', range: [0.08, 0.12], role: 'repeats the campaign message in a relevant occasion, at arm’s length' },
      consideration: { label: 'Product consideration',   range: [0.10, 0.15], role: 'gives guests the time to read, compare and consider the product' },
      engagement:    { label: 'Consumer engagement',     range: [0.15, 0.25], role: 'turns exposure into an optional interaction the table can play with' },
      mobile:        { label: 'Mobile response',         range: [0.10, 0.20], role: 'hands the message to the guest’s phone with a tagged next step' },
      sponsorship:   { label: 'Contextual sponsorship',  range: [0.20, 0.35], role: 'owns a defined moment, such as game time or the bill' }
    },
    suitability: {
      strong:   { label: 'Strong',   note: 'The category and objective fit the dining and social occasion well.' },
      moderate: { label: 'Moderate', note: 'Relevant, but the occasion is not central to the purchase: the range is held to its lower half.' },
      limited:  { label: 'Limited',  note: 'The occasion is a weak fit for this brief: a smaller test is recommended, or a different format may serve the brief better.' }
    },
    audiences: {
      family:   { label: 'Family decision-makers',        occasion: 'family dinners and weekend meals',          note: 'Parents choosing for the household.' },
      sportfam: { label: 'Community sports families',     occasion: 'team meals after practices and games',      note: 'Minor-sports families and coaches.' },
      fans:     { label: 'Passionate sports fans',        occasion: 'game nights watched together',              note: 'Fans who come for the whole game.' },
      social:   { label: 'Socially connected adults',     occasion: 'after-work drinks and group nights out',    note: 'Friends meeting up and sharing plans.' },
      regional: { label: 'Suburban and regional consumers', occasion: 'the local go-to restaurant outside the core', note: 'Strong in markets other media under-serve.' },
      value:    { label: 'Value-conscious shoppers',      occasion: 'deal nights and casual family meals',       note: 'Responsive to offers and rewards.' }
    },
    /* Strategic planning recommendations, not measured consumer affinities. */
    categories: {
      retail:    { label: 'Retail',                     suit: 'strong',   audiences: ['family', 'value'],      objectives: ['reinforcement', 'consideration', 'mobile'], products: ['motion', 'qr'],            timing: 'seasonal retail moments: back to school, holiday, spring', creative: 'Seasonal picks in motion with a QR to the collection or the nearest store.', measure: 'Store visits or sales only when the advertiser shares data.' },
      finance:   { label: 'Financial services',         suit: 'strong',   audiences: ['family', 'social'],     objectives: ['consideration', 'sponsorship', 'mobile'],   products: ['motion', 'qr', 'checkout'], timing: 'rewards and card-acquisition windows; RRSP and tax season', creative: 'Rewards education in rotation, then the points the bill would have earned at checkout.', measure: 'Applications or sign-ups when the advertiser shares data.' },
      sports:    { label: 'Sports CPG and beverage',     suit: 'strong',   audiences: ['fans', 'sportfam'],     objectives: ['sponsorship', 'engagement', 'awareness'],   products: ['motion', 'sports', 'interactive'], timing: 'league seasons, playoffs and tentpole games', creative: 'Game-day pack shot, score celebrations and a table vote. Alcohol brands follow provincial rules.', measure: 'Plays in game windows; entries and votes.' },
      tech:      { label: 'Technology and AI',           suit: 'moderate', audiences: ['social'],               objectives: ['consideration', 'engagement'],               products: ['motion', 'interactive', 'qr'], timing: 'launch windows and holiday gifting', creative: 'A short product demo the table can try, with a QR to learn more.', measure: 'Interactions and tagged visits.' },
      ent:       { label: 'Entertainment',               suit: 'strong',   audiences: ['social', 'family'],     objectives: ['awareness', 'mobile', 'consideration'],      products: ['motion', 'qr'],            timing: 'release weekends and tune-in nights', creative: 'Sound-off trailer motion with a QR to local showtimes.', measure: 'QR scans and tagged showtime visits.' },
      auto:      { label: 'Automotive',                  suit: 'moderate', audiences: ['regional', 'family'],   objectives: ['consideration', 'mobile'],                    products: ['motion', 'qr'],            timing: 'model launches and dealer event months', creative: 'Feature-led model film with a dealer-locator QR.', measure: 'Tagged dealer-locator visits; leads when the advertiser shares data.' },
      ecom:      { label: 'E-commerce',                  suit: 'moderate', audiences: ['value', 'social'],      objectives: ['mobile', 'consideration'],                    products: ['social', 'qr'],            timing: 'sale events and holiday gifting', creative: 'The brand’s social creative adapted for the table, with a QR to shop.', measure: 'Tagged visits and orders when the advertiser shares data.' },
      ride:      { label: 'Ride-sharing and delivery',   suit: 'strong',   audiences: ['social', 'fans'],       objectives: ['mobile', 'reinforcement'],                    products: ['motion', 'qr'],            timing: 'evenings, game nights and holidays', creative: 'End-of-night ride-home message with a tagged booking link.', measure: 'Tagged app opens and bookings when the advertiser shares data.' },
      other:     { label: 'Other',                       suit: 'moderate', audiences: ['family'],               objectives: ['awareness', 'reinforcement'],                 products: ['static', 'motion'],        timing: 'the brand’s own seasonal peaks', creative: 'Standard media from existing campaign creative.', measure: 'Delivery by market and daypart.' }
    },
    objectives: {
      awareness:     { products: ['static', 'motion'],  measure: ['Logged plays and estimated impressions by market', 'Brand lift study, if commissioned (to be scoped)'] },
      reinforcement: { products: ['motion'],            measure: ['Logged plays by market and daypart', 'Alignment with the wider OOH flight'] },
      consideration: { products: ['motion', 'qr'],      measure: ['Logged plays and estimated impressions', 'QR scans and tagged visits'] },
      engagement:    { products: ['interactive'],       measure: ['Starts, completions, votes and entries', 'Tagged visits after play'] },
      mobile:        { products: ['qr'],                measure: ['QR scans and tagged visits', 'Conversions when the advertiser shares data'] },
      sponsorship:   { products: ['sports'],            measure: ['Plays in the sponsored moments', 'Sponsorship recall study, if commissioned (to be scoped)'] }
    },
    products: {
      static:      { label: 'Standard static media',        kind: 'media' },
      motion:      { label: 'Standard motion media',        kind: 'media' },
      social:      { label: 'Social creative adaptation',   kind: 'creative', needsAssets: true, costs: ['creative'] },
      qr:          { label: 'Mobile discovery and QR handoff', kind: 'option' },
      interactive: { label: 'Interactive experience',       kind: 'upgrade', costs: ['interactive'], premium: true, custom: true, caveat: 'Subject to technical feasibility, venue eligibility and commercial approval.' },
      sports:      { label: 'Live sports moments',          kind: 'sponsorship', costs: ['sponsorship'], minimum: true, caveat: 'Minimum investment applies; eligible markets and game schedule to confirm.' },
      checkout:    { label: 'Checkout sponsorship',         kind: 'sponsorship', costs: ['sponsorship', 'interactive'], premium: true, pilot: true, caveat: 'Piloting in select locations; availability and commercial approval required.' },
      custom:      { label: 'Custom creative',              kind: 'creative', costs: ['interactive'], custom: true, caveat: 'Production scoped separately.' }
    },
    /* Proposed commercial planning guidance, subject to management approval. Not guaranteed packages. */
    thresholds: {
      pilot:      { label: 'Market-specific pilot',          min: 15000, max: 25000 },
      national:   { label: 'Integrated or national campaign', min: 25000, max: 75000 },
      custom:     { label: 'Custom interactive campaign',    min: 75000 },
      annual:     { label: 'Annual partnership',             min: 100000 }
    },
    annualWeeks: 39,
    /* Campaign weight must map to verified rotation, delivery or share-of-voice parameters. None are supplied yet. */
    weights: {
      presence:      { label: 'Presence',      definition: null },
      reinforcement: { label: 'Reinforcement', definition: null },
      high:          { label: 'High impact',   definition: null }
    },
    venues: { any: 'All eligible venues', casual: 'Casual dining', sportsbar: 'Sports bars', family: 'Family dining' },
    dayparts: { lunch: 'Lunch', afterwork: 'After work', dinner: 'Dinner', late: 'Late night', weekend: 'Weekends', game: 'Game windows' },
    scopes: { national: 'National', regional: 'Regional', multi: 'Multi-market', single: 'Single market' },
    /* Approved inventory and pricing. Leave null until Oongalee confirms them. */
    inventory: { approvedLocations: null, historicalInstalled: 432 },
    pricing: { weeklyRate: null, cpm: null, availableImpressions: null },
    costLines: {
      creative:    'Creative adaptation',
      interactive: 'Interactive or custom development',
      sponsorship: 'Sponsorship or integration fees',
      measurement: 'Measurement studies',
      other:       'Other applicable costs'
    },
    funding: { digital: 'Digital', experiential: 'Experiential', shopper: 'Shopper marketing', sponsorship: 'Sponsorship' },
    mixFormats: { large: 'Large format', transit: 'Transit', street: 'Street furniture', place: 'Place-based', other: 'Other OOH' }
  };

  /* ---------------- helpers ---------------- */
  const num = v => (typeof v === 'number' && isFinite(v)) ? v : (typeof v === 'string' && v.trim() !== '' && isFinite(+v) ? +v : null);
  const pos = v => { const n = num(v); return n != null && n > 0 ? n : null; };
  const nonneg = v => { const n = num(v); return n != null && n >= 0 ? n : null; };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  /* Planning figures are rounded so they never look more precise than they are. */
  function roundPlan(n) {
    if (!isFinite(n) || n <= 0) return 0;
    const step = n < 10000 ? 500 : n < 100000 ? 1000 : 5000;
    return Math.max(step, Math.round(n / step) * step);
  }
  const money = n => '$' + Math.round(n).toLocaleString('en-CA');
  const moneyK = n => n >= 1000 ? '$' + (Math.round(n / 100) / 10).toLocaleString('en-CA').replace(/\.0$/, '') + 'K' : money(n);
  const pctTxt = p => (Math.round(p * 1000) / 10).toString().replace(/\.0$/, '') + '%';
  const sum = o => Object.values(o || {}).reduce((s, v) => s + (nonneg(v) || 0), 0);

  /* ---------------- defaults ---------------- */
  function defaultBrief() {
    return {
      advertiser: 'Northpoint Outfitters', hypothetical: true,
      category: 'retail', planType: 'ooh', budget: 300000, budgetBasis: 'media', oohShare: 0.3,
      allocMethod: 'reallocate', otherFunding: { digital: 0, experiential: 0, shopper: 0, sponsorship: 0 },
      objective: 'consideration', audiences: null, suitability: null,
      scope: 'national', markets: ['National'], mappedLocations: null,
      venue: 'any', weeks: 8, weight: 'reinforcement', dayparts: [], retailProximity: false,
      assets: 'adapt', activations: null,
      pricing: { weeklyRate: null, cpm: null, availableImpressions: null, eligibleLocations: null },
      costs: { creative: null, interactive: null, sponsorship: null, measurement: null, other: null },
      mix: { large: null, transit: null, street: null, place: null, other: null },
      scenario: 'build'
    };
  }

  /* ---------------- stage 0: resolve and validate the brief ---------------- */
  function resolveBrief(input, cfg) {
    cfg = cfg || CONFIG;
    const b = Object.assign(defaultBrief(), input || {});
    b.pricing = Object.assign(defaultBrief().pricing, (input && input.pricing) || {});
    b.costs = Object.assign(defaultBrief().costs, (input && input.costs) || {});
    b.mix = Object.assign(defaultBrief().mix, (input && input.mix) || {});
    b.otherFunding = Object.assign(defaultBrief().otherFunding, (input && input.otherFunding) || {});
    const errors = [], warnings = [];
    if (!cfg.categories[b.category]) { warnings.push('Unknown category: treated as Other.'); b.category = 'other'; }
    if (!cfg.allocation[b.objective]) { warnings.push('Unknown objective: treated as Product consideration.'); b.objective = 'consideration'; }
    if (!['ooh', 'integrated', 'solo'].includes(b.planType)) b.planType = 'ooh';
    if (!['media', 'allin'].includes(b.budgetBasis)) b.budgetBasis = 'media';
    if (!['reallocate', 'incremental'].includes(b.allocMethod)) b.allocMethod = 'reallocate';
    if (!cfg.scopes[b.scope]) b.scope = 'national';
    if (!cfg.weights[b.weight]) b.weight = 'reinforcement';
    if (!['ready', 'adapt', 'none'].includes(b.assets)) b.assets = 'adapt';
    const budget = pos(b.budget);
    if (budget == null) errors.push('Enter a budget above $0 to see a recommendation.');
    b.budget = budget;
    let weeks = num(b.weeks);
    if (weeks == null || weeks < 1) { errors.push('Enter a campaign duration of at least one week.'); weeks = null; }
    else weeks = Math.round(clamp(weeks, 1, 52));
    b.weeks = weeks;
    if (b.planType === 'integrated') {
      let share = num(b.oohShare);
      if (share != null && share > 1) share = share / 100;
      if (share == null || share <= 0 || share > 1) { errors.push('Set the share of the integrated budget allocated to OOH (above 0% and up to 100%).'); share = null; }
      b.oohShare = share;
    }
    const cat = cfg.categories[b.category];
    b.suitability = cfg.suitability[b.suitability] ? b.suitability : cat.suit;
    const rec = cat.audiences.slice();
    let aud = Array.isArray(b.audiences) ? b.audiences.filter(a => cfg.audiences[a]) : null;
    if (!aud || !aud.length) aud = rec.slice();
    b.audiences = aud;
    b.recommendedAudiences = rec;
    const recProducts = recommendProducts(b, cfg);
    b.recommendedActivations = recProducts;
    let acts = Array.isArray(b.activations) ? b.activations.filter(p => cfg.products[p]) : null;
    if (!acts || !acts.length) acts = recProducts.slice();
    b.activations = acts;
    b.markets = Array.isArray(b.markets) && b.markets.length ? b.markets : ['National'];
    return { brief: b, errors, warnings };
  }

  function recommendProducts(b, cfg) {
    const set = [];
    const add = p => { if (cfg.products[p] && !set.includes(p)) set.push(p); };
    cfg.objectives[b.objective].products.forEach(add);
    cfg.categories[b.category].products.forEach(p => {
      if (p === 'checkout' && b.objective !== 'sponsorship' && b.objective !== 'consideration') return;
      if (p === 'sports' && !['sponsorship', 'engagement', 'awareness'].includes(b.objective)) return;
      if (p === 'interactive' && !['engagement', 'consideration'].includes(b.objective)) return;
      add(p);
    });
    if (b.assets === 'adapt' && set.includes('social') === false && b.category === 'ecom') add('social');
    if (b.assets === 'none' && (set.includes('interactive') || b.objective === 'engagement')) add('custom');
    if (!set.some(p => cfg.products[p].kind === 'media')) set.unshift('motion');
    return set;
  }

  /* ---------------- stage 1: strategic range ---------------- */
  function strategicRange(b, cfg) {
    cfg = cfg || CONFIG;
    const a = cfg.allocation[b.objective];
    const [lo, hi] = a.range;
    const mid = (lo + hi) / 2;
    const rec = b.recommendedAudiences || cfg.categories[b.category].audiences;
    const hits = b.audiences.filter(x => rec.includes(x)).length;
    const alignment = hits === b.audiences.length ? 'aligned' : hits > 0 ? 'partial' : 'outside';
    const notes = [];
    let r;
    if (b.suitability === 'limited') {
      r = [lo / 2, lo];
      notes.push('Limited contextual suitability: the range sits below the guideline, as a test.');
    } else {
      let top = hi;
      if (b.suitability === 'moderate') { top = Math.min(top, mid); notes.push('Moderate suitability: held to the lower half of the guideline.'); }
      if (alignment === 'partial') { top = Math.min(top, mid); notes.push('Some selected audiences sit outside the category’s recommended audiences: held to the lower half.'); }
      if (alignment === 'outside') { top = Math.min(top, lo + (hi - lo) * 0.25); notes.push('The selected audiences sit outside the category’s recommended audiences: held near the bottom of the guideline.'); }
      r = [lo, top];
    }
    return { guideline: [lo, hi], range: r, alignment, notes, role: a.role, label: a.label };
  }

  /* relevant budget the range applies to */
  function budgetFrame(b, cfg) {
    cfg = cfg || CONFIG;
    const warnings = [];
    const fundingRaw = sum(b.otherFunding);
    if (b.planType === 'solo') return { base: b.budget, baseLabel: 'available Oongalee budget', ooh: null, other: null, funding: 0, warnings };
    if (b.planType === 'ooh') {
      return { base: b.budget, baseLabel: 'OOH budget', ooh: b.budget, other: null, funding: fundingRaw, fundingSeparate: true, warnings };
    }
    const ooh = b.budget * b.oohShare;
    const other = b.budget - ooh;
    let funding = fundingRaw;
    if (funding > other) {
      warnings.push(`Other-budget contributions (${money(fundingRaw)}) exceed the non-OOH budget (${money(other)}); capped at ${money(other)} to avoid double-counting.`);
      funding = other;
    }
    return { base: ooh, baseLabel: 'OOH portion of the integrated budget', ooh, other, funding, fundingSeparate: false, warnings };
  }

  /* ---------------- cost lines ---------------- */
  function costLines(b, cfg) {
    cfg = cfg || CONFIG;
    const needs = new Set();
    b.activations.forEach(p => (cfg.products[p].costs || []).forEach(c => needs.add(c)));
    if (b.assets !== 'ready') needs.add('creative');
    needs.add('measurement'); needs.add('other');
    return Object.keys(cfg.costLines).map(k => {
      const q = nonneg(b.costs[k]);
      if (q != null) return { key: k, label: cfg.costLines[k], status: 'quoted', amount: q };
      if (!needs.has(k)) return { key: k, label: cfg.costLines[k], status: 'na', amount: null, note: k === 'creative' ? 'Not expected: screen-ready assets' : 'Not expected for these activations' };
      const note = k === 'measurement' ? 'Studies beyond delivery reporting' : k === 'other' ? 'Taxes and other applicable costs' : null;
      return { key: k, label: cfg.costLines[k], status: 'tbs', amount: null, note };
    });
  }

  /* ---------------- stage 2: commercial feasibility ---------------- */
  function requiredThreshold(b, keys, cfg) {
    cfg = cfg || CONFIG;
    const t = cfg.thresholds;
    if (b.weeks >= cfg.annualWeeks) return { key: 'annual', ...t.annual };
    if (keys.some(p => cfg.products[p].custom)) return { key: 'custom', ...t.custom };
    if (b.scope === 'single') return { key: 'pilot', ...t.pilot };
    return { key: 'national', ...t.national };
  }

  function feasibility(b, sc, cfg) {
    cfg = cfg || CONFIG;
    const notes = [], adjustments = [], info = [];
    let status = 'strategic';
    const p = b.pricing;
    const totalCheck = sc.totalInvestment; // media + quoted costs, or all-in amount
    const keys = sc.activationKeys || b.activations;
    const th = requiredThreshold(b, keys, cfg);
    let belowMin = false;
    if (totalCheck < th.min) {
      belowMin = true;
      status = 'adjust';
      if (totalCheck < cfg.thresholds.pilot.min) {
        notes.push(`Below the proposed ${money(cfg.thresholds.pilot.min)} pilot entry.`);
        adjustments.push('Concentrate on a single market', 'Shorten the flight', 'Fund from another channel budget', 'Hold Oongalee for a later flight');
      } else if (th.key === 'national') {
        notes.push('The proposed allocation may be better suited to a concentrated market pilot than a national campaign.');
        adjustments.push('Run a market pilot first', 'Add budget from another channel to reach the ' + money(th.min) + ' guideline');
      } else if (th.key === 'custom') {
        notes.push(`Interactive or custom creative is planned at ${money(th.min)}+ total campaign investment.`);
        adjustments.push('Use standard motion with a QR handoff instead', 'Fund the build from experiential budget');
      } else if (th.key === 'annual') {
        notes.push(`A ${b.weeks}-week presence is planned as an annual partnership at ${money(th.min)}+.`);
        adjustments.push('Split into seasonal flights', 'Shorten the campaign');
      } else {
        notes.push(`Below the ${th.label.toLowerCase()} guideline of ${money(th.min)}.`);
      }
    }
    const media = sc.media;
    const weeklyRate = pos(p.weeklyRate), cpm = pos(p.cpm), avail = pos(p.availableImpressions);
    const elig = nonneg(p.eligibleLocations);
    let impliedImpressions = null, deliverableImpressions = null, coveredWeeks = null;
    if (elig === 0) { status = 'blocked'; notes.push('No eligible inventory is confirmed for this scope.'); adjustments.push('Add eligible markets', 'Change the venue environment'); }
    if (weeklyRate) {
      const cost = weeklyRate * b.weeks;
      coveredWeeks = Math.floor(media / weeklyRate);
      if (media < cost * 0.95) {
        if (status === 'strategic') status = 'short';
        notes.push(`At the quoted ${money(weeklyRate)} weekly package, ${money(media)} covers ${coveredWeeks} of ${b.weeks} weeks.`);
        adjustments.push(`Shorten to ${Math.max(coveredWeeks, 0)} weeks`, 'Choose a lighter weight', 'Reduce the number of markets');
      } else if (media > cost * 1.05) {
        if (status === 'strategic') status = 'exceeds';
        notes.push(`Exceeds the quoted package for this scope (${money(cost)}) by ${money(media - cost)}.`);
        adjustments.push('Choose a heavier weight', 'Add eligible markets', 'Add a second flight', 'Add a supported product such as mobile response');
      } else if (status === 'strategic') status = 'ok';
    }
    if (cpm) {
      impliedImpressions = Math.floor(media / cpm * 1000);
      if (avail) {
        const cap = avail / 1000 * cpm;
        if (media > cap * 1.0001) {
          if (status === 'strategic' || status === 'ok') status = 'exceeds';
          notes.push(`Exceeds confirmed available impressions: ${Math.round(avail).toLocaleString('en-CA')} impressions support about ${money(cap)} at this CPM.`);
          adjustments.push('Add eligible markets or weeks', 'Add a second flight', 'Add a supported product');
          deliverableImpressions = Math.round(avail);
        } else {
          deliverableImpressions = impliedImpressions;
          if (status === 'strategic') status = 'ok';
        }
      }
    }
    if (status === 'ok' && elig == null) status = 'priced';
    if (!weeklyRate && !cpm) info.push('Approved rate card or weekly package pricing');
    if (cpm && !avail && !weeklyRate) info.push('Confirmed available impressions for the scope and dates');
    if (elig == null) info.push('Eligible locations for the selected scope');
    if (b.scope !== 'national' && (b.markets.includes('National') || !b.markets.length)) info.push('Markets for the ' + cfg.scopes[b.scope].toLowerCase() + ' scope');
    if (!cfg.weights[b.weight].definition) info.push('Campaign weight definition (rotation, delivery or share of voice)');
    keys.forEach(k => { const pr = cfg.products[k]; if (pr.caveat) notes.push(pr.label + ': ' + pr.caveat.charAt(0).toLowerCase() + pr.caveat.slice(1)); });
    if (b.retailProximity) info.push('Location-level retail proximity analysis');
    const labels = { strategic: 'Strategic range: quote needed', priced: 'Within quoted pricing: inventory to confirm', ok: 'Deliverable at quoted rates', short: 'Short of the quoted package', exceeds: 'Exceeds selected capacity', adjust: 'Scope adjustment recommended', blocked: 'No eligible inventory' };
    return { status, label: labels[status], threshold: th, belowMin, notes: dedupe(notes), adjustments: dedupe(adjustments), info: dedupe(info), impliedImpressions, deliverableImpressions, coveredWeeks };
  }
  const dedupe = a => [...new Set(a)];

  /* ---------------- scenarios ---------------- */
  function buildScenarios(b, frame, strat, costs, cfg) {
    cfg = cfg || CONFIG;
    const quoted = costs.filter(c => c.status === 'quoted').reduce((s, c) => s + c.amount, 0);
    const unscoped = costs.filter(c => c.status === 'tbs').map(c => c.label);
    const defs = [
      { id: 'test',   label: 'Test',   at: 0 },
      { id: 'build',  label: 'Build',  at: 0.5 },
      { id: 'expand', label: 'Expand', at: 1 }
    ];
    const [lo, hi] = strat.range;
    return defs.map(d => {
      let fromBase, share;
      if (b.planType === 'solo') {
        fromBase = d.id === 'test' ? Math.min(b.budget, cfg.thresholds.pilot.max) : b.budget;
        share = fromBase / b.budget;
      } else {
        share = lo + (hi - lo) * d.at;
        fromBase = roundPlan(frame.base * share);
        share = frame.base ? fromBase / frame.base : 0;
      }
      const amount = fromBase + (frame.funding || 0); // total Oongalee investment (media-only or all-in)
      let media, totalInvestment, mediaNote = null;
      if (b.budgetBasis === 'allin') {
        media = Math.max(0, amount - quoted);
        totalInvestment = amount;
        if (quoted > amount) mediaNote = 'Quoted costs exceed this scenario’s all-in amount.';
        else if (unscoped.length) mediaNote = 'Up to ' + money(media) + ' for media; this reduces once ' + unscoped.join(', ').toLowerCase() + ' are scoped.';
      } else {
        media = amount;
        totalInvestment = amount + quoted;
      }
      const sc = { id: d.id, label: d.label, fromBase, funding: frame.funding || 0, amount, share, media, totalInvestment, quotedCosts: quoted, mediaNote };
      sc.role = scenarioRole(b, d.id, strat, cfg);
      sc.activationKeys = scenarioActivationKeys(b, d.id, cfg);
      sc.activation = sc.activationKeys.map(p => cfg.products[p].label);
      sc.scopeText = scenarioScope(b, d.id, cfg);
      sc.measurement = cfg.objectives[b.objective].measure.slice(0, d.id === 'test' ? 1 : 2);
      sc.feasibility = feasibility(b, sc, cfg);
      if (sc.mediaNote && quoted > amount) { sc.feasibility.status = 'adjust'; sc.feasibility.label = 'Scope adjustment recommended'; sc.feasibility.notes.unshift(sc.mediaNote); }
      return sc;
    });
  }
  function scenarioRole(b, id, strat, cfg) {
    if (b.planType === 'solo') return { test: 'Prove it: a concentrated pilot, with the rest held for scale-up.', build: 'Deploy the full budget across the selected scope.', expand: 'Stretch the same budget across more markets or flights at a lighter weight.' }[id];
    return { test: 'A contained line to prove the role before scaling.', build: 'A planned line alongside the rest of the OOH.', expand: 'A lead role, with room for premium options.' }[id];
  }
  function scenarioActivationKeys(b, id, cfg) {
    const media = b.activations.filter(p => cfg.products[p].kind === 'media' || cfg.products[p].kind === 'option' || cfg.products[p].kind === 'creative' && !cfg.products[p].custom);
    if (id === 'test' && media.length) return media;
    return b.activations.slice();
  }
  function scenarioScope(b, id, cfg) {
    const sc = cfg.scopes[b.scope];
    const mk = b.markets.includes('National') ? (b.scope === 'national' ? 'national' : 'markets to be selected') : b.markets.join(', ');
    if (b.planType === 'solo' && id === 'expand') return `${sc} (${mk}), extended with more markets or flights`;
    if (id === 'test') return b.scope === 'single' || b.scope === 'multi' ? `${sc}: ${mk}` : 'One or two priority markets first';
    return `${sc}: ${mk}, ${b.weeks} weeks`;
  }

  function choosePreferred(b, scs, cfg) {
    if (b.suitability === 'limited') return { id: 'test', reason: 'Limited contextual fit: start with a test before committing more.' };
    const ok = scs.filter(s => s.feasibility.status === 'ok');
    if (ok.length && ok.length < scs.length) { const best = ok[ok.length - 1]; return { id: best.id, reason: 'The highest scenario that is deliverable at the quoted rates and confirmed inventory.' }; }
    const meets = scs.filter(s => !s.feasibility.belowMin && !['short', 'exceeds', 'blocked', 'adjust'].includes(s.feasibility.status));
    if (meets.length && meets.length < scs.length) return { id: meets[0].id, reason: `The lowest scenario that meets the proposed ${money(meets[0].feasibility.threshold.min)} guideline for this scope.` };
    return null;
  }

  /* ---------------- allocation for the bar ---------------- */
  function allocation(b, frame, sc, cfg) {
    cfg = cfg || CONFIG;
    const segs = [], warnings = [];
    const O = sc.fromBase, F = sc.funding;
    const mixVals = Object.fromEntries(Object.entries(b.mix).map(([k, v]) => [k, nonneg(v) || 0]));
    const mixSum = Object.values(mixVals).reduce((s, v) => s + v, 0);
    let useMix = false;
    if (mixSum > 0 && frame.ooh != null) {
      if (Math.abs(mixSum - frame.ooh) <= Math.max(1, frame.ooh * 0.005)) useMix = true;
      else warnings.push(`The existing media mix totals ${money(mixSum)}, not the OOH budget of ${money(frame.ooh)}: shown as one OOH block until they match.`);
    }
    const oohBlock = (amount, label) => {
      if (amount <= 0) return;
      if (useMix) {
        const f = amount / mixSum;
        Object.entries(mixVals).forEach(([k, v]) => { if (v > 0) segs.push({ key: 'mix-' + k, label: cfg.mixFormats[k], amount: v * f, kind: 'ooh' }); });
      } else segs.push({ key: 'ooh', label, amount, kind: 'ooh' });
    };
    let total;
    if (b.planType === 'solo') {
      if (b.budgetBasis === 'allin') {
        segs.push({ key: 'media', label: 'Oongalee media', amount: sc.media, kind: 'oongalee' });
        if (sc.quotedCosts) segs.push({ key: 'costs', label: 'Quoted production and other costs', amount: Math.min(sc.quotedCosts, sc.amount), kind: 'cost' });
        const rest = b.budget - sc.amount;
        if (rest > 0) segs.push({ key: 'held', label: 'Held for scale-up', amount: rest, kind: 'held' });
        total = b.budget;
      } else {
        segs.push({ key: 'media', label: 'Oongalee media', amount: sc.media, kind: 'oongalee' });
        const rest = b.budget - sc.amount;
        if (rest > 0) segs.push({ key: 'held', label: 'Held for scale-up', amount: rest, kind: 'held' });
        total = b.budget;
      }
    } else if (b.planType === 'ooh') {
      if (b.allocMethod === 'reallocate') { oohBlock(frame.ooh - O, useMix ? null : 'Remaining OOH'); segs.push({ key: 'oong', label: 'Oongalee (from OOH)', amount: O, kind: 'oongalee' }); total = frame.ooh; }
      else { oohBlock(frame.ooh, 'Existing OOH plan'); segs.push({ key: 'oong', label: 'Oongalee (incremental)', amount: O, kind: 'oongalee' }); total = frame.ooh + O; }
      if (F > 0) { segs.push({ key: 'fund', label: 'Oongalee (from other budgets)', amount: F, kind: 'funding' }); total += F; }
    } else {
      segs.push({ key: 'other', label: 'Other channels', amount: frame.other - F, kind: 'other' });
      if (F > 0) segs.push({ key: 'fund', label: 'Oongalee (from other budgets)', amount: F, kind: 'funding' });
      if (b.allocMethod === 'reallocate') { oohBlock(frame.ooh - O, useMix ? null : 'Remaining OOH'); segs.push({ key: 'oong', label: 'Oongalee (from OOH)', amount: O, kind: 'oongalee' }); total = b.budget; }
      else { oohBlock(frame.ooh, 'OOH plan'); segs.push({ key: 'oong', label: 'Oongalee (incremental)', amount: O, kind: 'oongalee' }); total = b.budget + O; }
    }
    if (b.planType !== 'solo' && b.allocMethod === 'reallocate' && O > frame.ooh) warnings.push('The Oongalee line exceeds the OOH budget it is drawn from.');
    const segSum = segs.reduce((s, x) => s + x.amount, 0);
    const reconciles = Math.abs(segSum - total) < 0.5 && segs.every(s => s.amount >= -0.5);
    return { segments: segs.filter(s => s.amount > 0.5), total, reconciles, warnings, oohTotal: frame.ooh, other: frame.other };
  }

  /* ---------------- narrative ---------------- */
  function narrative(b, strat, sc, cfg) {
    cfg = cfg || CONFIG;
    const cat = cfg.categories[b.category];
    const aud = b.audiences.map(a => cfg.audiences[a].label.toLowerCase());
    const occ = b.audiences.map(a => cfg.audiences[a].occasion);
    const name = (b.advertiser || '').trim() || ('this ' + cat.label.toLowerCase() + ' brand');
    const listTxt = a => a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
    const listOr = a => a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ', or ' + a[a.length - 1];
    const plan = { ooh: 'OOH plan', integrated: 'integrated plan', solo: 'campaign' }[b.planType];
    const why = `For ${name}, Oongalee reaches ${listTxt(aud)} during ${listOr(occ)}, seated at the table with the screen at arm’s length. ` +
      (b.planType === 'solo' ? `As a standalone campaign, it ${strat.role}. ` : `Within the ${plan}, it ${strat.role}, a role the rest of the plan can’t play from the street. `) +
      `${cat.creative}`;
    const rationale = [
      `${cfg.allocation[b.objective].label}: proposed guideline ${pctTxt(strat.guideline[0])}–${pctTxt(strat.guideline[1])} of the ${b.planType === 'integrated' ? 'OOH portion' : 'OOH budget'}.`,
      `Contextual suitability: ${cfg.suitability[b.suitability].label.toLowerCase()}. ${cfg.suitability[b.suitability].note}`,
      `Audience ${strat.alignment === 'aligned' ? 'matches' : strat.alignment === 'partial' ? 'partly matches' : 'sits outside'} the category’s recommended audiences.`
    ].concat(strat.notes.filter(n => !/suitability/i.test(n)));
    return { why, rationale, occasion: listOr(occ), creative: cat.creative, timing: cat.timing };
  }

  function nextSteps(b, sc, costs, cfg) {
    const steps = [];
    sc.feasibility.info.forEach(i => steps.push('Confirm ' + i.charAt(0).toLowerCase() + i.slice(1)));
    costs.filter(c => c.status === 'tbs').forEach(c => steps.push('Scope ' + c.label.toLowerCase()));
    if (b.activations.some(p => (cfg || CONFIG).products[p].caveat)) steps.push('Confirm product availability and approvals');
    steps.push('Share the brief and creative with Oongalee for a proof and quote');
    return dedupe(steps);
  }

  /* ---------------- main entry ---------------- */
  function recommend(input, cfg) {
    cfg = cfg || CONFIG;
    const { brief: b, errors, warnings } = resolveBrief(input, cfg);
    const out = { valid: errors.length === 0, errors, warnings: warnings.slice(), brief: b };
    if (!out.valid) return out;
    const frame = budgetFrame(b, cfg);
    out.warnings.push(...frame.warnings);
    if (b.planType === 'solo' && sum(b.otherFunding) > 0) out.warnings.push('Other-budget contributions are ignored for an Oongalee-only campaign: include them in the budget.');
    const strat = strategicRange(b, cfg);
    const costs = costLines(b, cfg);
    const scs = buildScenarios(b, frame, strat, costs, cfg);
    const pref = choosePreferred(b, scs, cfg);
    const selId = scs.find(s => s.id === b.scenario) ? b.scenario : 'build';
    const sel = scs.find(s => s.id === selId);
    const alloc = allocation(b, frame, sel, cfg);
    out.warnings.push(...alloc.warnings);
    conflicts(b, cfg).forEach(w => out.warnings.push(w));
    Object.assign(out, {
      frame, strategy: strat, costs, scenarios: scs, preferred: pref, selected: sel, allocation: alloc,
      narrative: narrative(b, strat, sel, cfg), nextSteps: nextSteps(b, sel, costs, cfg),
      measurement: cfg.objectives[b.objective].measure.concat([cfg.categories[b.category].measure]),
      products: b.activations.map(p => ({ key: p, label: cfg.products[p].label, recommended: b.recommendedActivations.includes(p), caveat: cfg.products[p].caveat || null })),
      durationNote: durationNote(b, sel)
    });
    out.warnings = dedupe(out.warnings);
    return out;
  }

  function durationNote(b, sc) {
    const wk = sc.media / b.weeks;
    if (b.weeks >= 13) return `Over ${b.weeks} weeks, ${money(sc.media)} averages about ${money(wk)} a week. At a fixed budget, a longer flight trades weight or coverage for continuity; consider flighting around key moments.`;
    if (b.weeks <= 3) return `A ${b.weeks}-week burst concentrates weight; confirm the minimum flight length with Oongalee.`;
    return `Over ${b.weeks} weeks, ${money(sc.media)} averages about ${money(wk)} a week. A longer flight at the same budget would trade weight or coverage for continuity.`;
  }

  function conflicts(b, cfg) {
    const w = [];
    const has = p => b.activations.includes(p);
    if (b.objective === 'mobile' && !has('qr')) w.push('Mobile response is the objective, but no QR handoff is selected.');
    if (b.objective === 'engagement' && !has('interactive')) w.push('Consumer engagement is the objective, but no interactive experience is selected.');
    if (b.objective === 'sponsorship' && !has('sports') && !has('checkout')) w.push('Contextual sponsorship is the objective, but no sponsorship product is selected.');
    if (has('social') && b.assets === 'none') w.push('Social creative adaptation needs existing social or video assets.');
    if (has('checkout') && b.category !== 'finance') w.push('Checkout sponsorship is in pilot and best suited to payment, card and loyalty brands.');
    if (has('static') && has('motion')) w.push('Static and motion are both selected: plan on one master format per flight.');
    if (b.planType !== 'solo' && b.budgetBasis === 'allin') w.push('All-in basis: production and other costs come out of the Oongalee line.');
    return w;
  }

  /* ---------------- shareable summary ---------------- */
  function summaryText(r, cfg) {
    cfg = cfg || CONFIG;
    if (!r || !r.valid) return 'Oongalee recommendation: brief incomplete. ' + ((r && r.errors) || []).join(' ');
    const b = r.brief, s = r.selected, st = r.strategy;
    const L = [];
    L.push('OONGALEE PLANNING RECOMMENDATION' + (b.hypothetical ? ' (hypothetical brief)' : ''));
    L.push('Advertiser: ' + ((b.advertiser || '').trim() || 'Not named') + ' · ' + cfg.categories[b.category].label);
    L.push('Plan: ' + { ooh: 'Traditional OOH plan', integrated: 'Integrated 360 plan', solo: 'Oongalee-only campaign' }[b.planType] + ' · ' + money(b.budget) + (b.budgetBasis === 'allin' ? ' all-in' : ' media') + (b.planType === 'integrated' ? ` (OOH ${pctTxt(b.oohShare)} = ${money(r.frame.ooh)})` : ''));
    L.push('Objective: ' + cfg.allocation[b.objective].label);
    L.push('');
    L.push('WHY OONGALEE');
    L.push(r.narrative.why);
    L.push('');
    L.push('INVESTMENT');
    if (b.planType !== 'solo') L.push(`Strategic range: ${money(r.scenarios[0].fromBase)}–${money(r.scenarios[2].fromBase)} (${pctTxt(st.range[0])}–${pctTxt(st.range[1])} of the ${r.frame.baseLabel})`);
    r.scenarios.forEach(x => L.push(`${x.id === s.id ? '> ' : '  '}${x.label}: ${money(x.amount)}${b.planType !== 'solo' ? ' (' + pctTxt(x.share) + ')' : ''} — ${x.feasibility.label}`));
    if (r.preferred) L.push('Preferred: ' + r.scenarios.find(x => x.id === r.preferred.id).label + ' — ' + r.preferred.reason);
    if (s.funding) L.push('Includes ' + money(s.funding) + ' from other channel budgets.');
    if (s.feasibility.impliedImpressions != null) L.push('Implied purchasable impressions at the CPM entered: ' + s.feasibility.impliedImpressions.toLocaleString('en-CA') + (s.feasibility.deliverableImpressions != null ? '; confirmed deliverable: ' + s.feasibility.deliverableImpressions.toLocaleString('en-CA') : ' (not confirmed deliverable)'));
    if (s.mediaNote) L.push(s.mediaNote);
    L.push('');
    L.push('PLAN');
    L.push('Audience: ' + b.audiences.map(a => cfg.audiences[a].label).join(', ') + ' (planning hypothesis, not verified targeting)');
    L.push('Occasion: ' + r.narrative.occasion);
    L.push('Scope: ' + s.scopeText + ' · weight: ' + cfg.weights[b.weight].label);
    if (b.venue && b.venue !== 'any' && cfg.venues[b.venue]) L.push('Venue: ' + cfg.venues[b.venue]);
    if (b.dayparts && b.dayparts.length) L.push('Dayparts: ' + b.dayparts.filter(d => cfg.dayparts[d]).map(d => cfg.dayparts[d]).join(', '));
    if (b.retailProximity) L.push('Retail proximity: requested (location-level analysis to confirm)');
    L.push('Activation: ' + s.activation.join(', '));
    L.push('Creative: ' + r.narrative.creative);
    L.push('Measurement: ' + r.measurement.join('; '));
    L.push('');
    L.push('COSTS');
    r.costs.forEach(c => L.push(`${c.label}: ${c.status === 'quoted' ? money(c.amount) : c.status === 'tbs' ? 'To be scoped' : 'Not expected'}`));
    L.push('');
    L.push('FEASIBILITY: ' + s.feasibility.label);
    s.feasibility.notes.forEach(n => L.push('- ' + n));
    if (s.feasibility.adjustments.length) L.push('Options: ' + s.feasibility.adjustments.join('; '));
    L.push('');
    L.push('NEXT STEPS');
    r.nextSteps.forEach(n => L.push('- ' + n));
    L.push('');
    L.push('Strategic planning guidance only, not a media quote. Allocation ranges and investment thresholds are proposed internal guidelines pending approval. Audiences are planning hypotheses. Inventory, rates, weight and delivery are confirmed by Oongalee.');
    return L.join('\n');
  }

  return { CONFIG, defaultBrief, resolveBrief, strategicRange, budgetFrame, costLines, feasibility, buildScenarios, allocation, recommend, summaryText, roundPlan, money, moneyK, pctTxt };
});
