/* MAYAM demo core — pure arithmetic, no DOM.
   Loaded by the three demo pages and by the node test harness,
   so the code that is tested is the code that ships. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MAYAMDemo = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var UNIT = { g: 1, kg: 1000, ml: 1, L: 1000, l: 1000, each: 1 };

  function num(v) {
    var n = typeof v === 'number' ? v : parseFloat(v);
    return isFinite(n) ? n : 0;
  }

  function baseQty(qty, unit) {
    var f = UNIT[unit];
    var q = typeof qty === 'number' ? qty : parseFloat(qty);
    if (!isFinite(q) || typeof f !== 'number') return null;
    return q * f;
  }

  /* cost of one base unit (per gram, per ml, or per piece) */
  function unitCost(packPrice, packSize, unit) {
    var base = baseQty(packSize, unit);
    var p = typeof packPrice === 'number' ? packPrice : parseFloat(packPrice);
    if (base === null || !(base > 0) || !isFinite(p) || p < 0) return null;
    return p / base;
  }

  function round2(n) {
    return Math.round((n + Number.EPSILON) * 100) / 100;
  }

  /* round up to the next step (₹5 by default). The epsilon stops a value that is
     already an exact multiple from jumping a whole step on floating point. */
  function ceilTo(n, step) {
    var s = (typeof step === 'number' && step > 0) ? step : 1;
    return Math.ceil((n - 1e-9) / s) * s;
  }

  function findItem(book, name) {
    var key = String(name == null ? '' : name).trim().toLowerCase();
    if (!key) return null;
    for (var i = 0; i < book.length; i++) {
      if (String(book[i].name || '').trim().toLowerCase() === key) return book[i];
    }
    return null;
  }

  /* ---- one dish: ingredient cost -> plate cost, dine-in and delivery ---- */
  function dishCost(dish, book) {
    var ingredient = 0;
    var missing = [];
    var lines = [];

    (dish.lines || []).forEach(function (line) {
      var item = findItem(book, line.ing);
      if (!item) {
        missing.push(String(line.ing || '(none)'));
        lines.push({ line: line, cost: null, missing: true, unitCost: null });
        return;
      }
      var uc = unitCost(item.price, item.size, item.unit);
      var q = baseQty(line.qty, line.unit);
      if (uc === null || q === null) {
        missing.push(item.name);
        lines.push({ line: line, cost: null, missing: true, unitCost: uc });
        return;
      }
      var c = q * uc;
      ingredient += c;
      lines.push({ line: line, cost: c, missing: false, unitCost: uc });
    });

    var waste = Math.max(0, num(dish.waste)) / 100;
    var portions = num(dish.portions);
    if (!(portions > 0)) portions = 1;
    var packDine = Math.max(0, num(dish.packDine));
    var packDel = Math.max(0, num(dish.packDel));

    var withWaste = ingredient * (1 + waste);
    var perPortion = withWaste / portions;

    return {
      ingredient: ingredient,
      wastePct: waste * 100,
      withWaste: withWaste,
      portions: portions,
      perPortion: perPortion,
      packDine: packDine,
      packDel: packDel,
      plateDine: perPortion + packDine,
      plateDel: perPortion + packDel,
      missing: missing,
      lines: lines
    };
  }

  /* ---- plate cost -> dine-in and delivery menu price ---- */
  function menuPrices(plateDine, plateDel, s) {
    var target = num(s.target) / 100;
    var gst = num(s.gst) / 100;
    var comm = num(s.commission) / 100;
    var gw = num(s.gateway) / 100;
    var step = num(s.step) > 0 ? num(s.step) : 1;

    var out = {
      ok: target > 0,
      notWorkable: comm + gw >= 1,
      step: step,
      gstPct: gst * 100,
      commPct: comm * 100,
      gwPct: gw * 100,
      targetPct: target * 100,
      dine: null, del: null,
      dineRaw: null, delRaw: null,
      dineNet: null, delNet: null,
      dineMargin: null, delMargin: null
    };
    if (!out.ok) return out;

    out.dineRaw = (plateDine / target) * (1 + gst);
    out.dine = ceilTo(out.dineRaw, step);
    out.dineNet = out.dine / (1 + gst);
    out.dineMargin = out.dineNet - plateDine;

    if (!out.notWorkable) {
      out.delRaw = (plateDel / target / (1 - comm - gw)) * (1 + gst);
      out.del = ceilTo(out.delRaw, step);
      out.delNet = out.del / (1 + gst) * (1 - comm - gw);
      out.delMargin = out.delNet - plateDel;
    }
    return out;
  }

  /* food cost % at a price the owner actually charges (GST inside the price) */
  function foodCostAt(plate, price, gstPct) {
    var p = num(price);
    var g = num(gstPct) / 100;
    if (!(p > 0)) return null;
    return plate / (p / (1 + g)) * 100;
  }

  function verdictFor(plate, price, targetPct, gstPct) {
    var p = num(price);
    if (!(p > 0)) return { kind: 'none', text: 'Enter the price you charge today to see whether the dish makes money.' };
    var net = p / (1 + num(gstPct) / 100);
    var fc = plate / net * 100;
    if (net < plate) {
      return {
        kind: 'bad',
        fc: fc,
        text: 'Losing money: at ₹' + p.toFixed(0) + ' the plate brings in ₹' + net.toFixed(2) +
          ' after GST and the food alone costs ₹' + plate.toFixed(2) + '. That is ₹' + (plate - net).toFixed(2) + ' short on every plate.'
      };
    }
    if (fc > num(targetPct)) {
      var allowed = net * num(targetPct) / 100;
      return {
        kind: 'warn',
        fc: fc,
        text: 'Making money, but the food cost is ' + fc.toFixed(1) + '%, above your ' + num(targetPct).toFixed(0) +
          '% target. In a ₹' + net.toFixed(2) + ' sale the target allows ₹' + allowed.toFixed(2) +
          ' of food and this plate uses ₹' + plate.toFixed(2) + ', so it is ₹' + (plate - allowed).toFixed(2) +
          ' over on every plate.'
      };
    }
    return {
      kind: 'good',
      fc: fc,
      text: 'Fine: food cost is ' + fc.toFixed(1) + '%, at or below your ' + num(targetPct).toFixed(0) + '% target.'
    };
  }

  /* ---- menu engineering: two-by-two ---- */
  function classify(dishes, popularityFactor) {
    var f = (typeof popularityFactor === 'number' && popularityFactor > 0) ? popularityFactor : 0.7;
    var n = dishes.length;
    var totalUnits = 0;
    var totalMargin = 0;

    dishes.forEach(function (d) {
      totalUnits += num(d.units);
      totalMargin += num(d.margin);
    });

    var avgUnits = n ? totalUnits / n : 0;
    var popLine = avgUnits * f;
    var marginLine = n ? totalMargin / n : 0;

    var rows = dishes.map(function (d) {
      var u = num(d.units);
      var m = num(d.margin);
      var popular = u >= popLine;
      var profitable = m >= marginLine;
      var quadrant = popular
        ? (profitable ? 'Star' : 'Plowhorse')
        : (profitable ? 'Puzzle' : 'Dog');
      return {
        name: String(d.name || ''),
        units: u,
        margin: m,
        contribution: u * m,
        quadrant: quadrant
      };
    });

    var totalContribution = rows.reduce(function (a, r) { return a + r.contribution; }, 0);
    var counts = { Star: 0, Plowhorse: 0, Puzzle: 0, Dog: 0 };
    rows.forEach(function (r) { counts[r.quadrant] += 1; });

    return {
      rows: rows,
      dishes: n,
      totalUnits: totalUnits,
      avgUnits: avgUnits,
      popularityFactor: f,
      popLine: popLine,
      marginLine: marginLine,
      totalContribution: totalContribution,
      counts: counts
    };
  }

  /* ---- sales leakage ---- */

  function parseAmount(raw) {
    if (raw === null || raw === undefined) return null;
    var s = String(raw).trim();
    if (!s) return null;
    var neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    s = s.replace(/[₹$€£,\s]/g, '');
    if (/^-/.test(s)) { neg = !neg; s = s.slice(1); }
    if (!/^\d*\.?\d+$/.test(s)) return null;
    var n = parseFloat(s);
    if (!isFinite(n)) return null;
    return neg ? -n : n;
  }

  function splitRow(line, delim) {
    if (delim instanceof RegExp) {
      return line.trim().split(delim).map(function (c) { return c.trim(); });
    }
    return line.split(delim).map(function (c) { return c.trim(); });
  }

  function analyse(text) {
    var lines = String(text || '').split(/\r?\n/).filter(function (l) { return l.trim() !== ''; });

    var delim = '\t';
    if (lines.length) {
      var probe = lines[0];
      if (probe.indexOf('\t') === -1) delim = probe.indexOf(',') > -1 ? ',' : /\s{2,}/;
    }

    var raw = lines.map(function (l) { return splitRow(l, delim); });

    var header = null;
    var dataRows = raw;
    if (raw.length > 1) {
      var firstLine = raw[0].join(' ').toLowerCase();
      var looksHeader = /amount|total|net|gross|value/.test(firstLine) &&
        parseAmount(raw[0][raw[0].length - 1]) === null;
      if (looksHeader) { header = raw[0].map(function (h) { return h.toLowerCase(); }); dataRows = raw.slice(1); }
    }

    var idx = { amount: -1, status: -1, invoice: -1, date: -1, item: -1, qty: -1 };
    if (header) {
      header.forEach(function (h, i) {
        if (idx.amount < 0 && /amount|total|net|gross|value/.test(h)) idx.amount = i;
        if (idx.status < 0 && /status|state|cancel/.test(h)) idx.status = i;
        if (idx.invoice < 0 && /invoice|bill|order|receipt|inv\b|no\.?|ref/.test(h)) idx.invoice = i;
        if (idx.date < 0 && /date|day/.test(h)) idx.date = i;
        if (idx.item < 0 && /item|product|dish|sku|desc/.test(h)) idx.item = i;
        if (idx.qty < 0 && /qty|quantity|units/.test(h)) idx.qty = i;
      });
    }
    if (idx.amount < 0) idx.amount = -1; /* resolved per row below */

    var seen = {};
    var rows = [];
    var counts = { duplicate: 0, cancelled: 0, zero: 0, negative: 0, unreadable: 0 };
    var rawTotal = 0;
    var cleanedTotal = 0;
    var kept = 0;

    dataRows.forEach(function (cells) {
      var amountCell = idx.amount >= 0 ? cells[idx.amount] : cells[cells.length - 1];
      var amount = parseAmount(amountCell);

      var status = '';
      if (idx.status >= 0 && cells[idx.status]) {
        status = String(cells[idx.status]).toLowerCase();
      } else {
        var joined = cells.join(' ').toLowerCase();
        var m = joined.match(/cancel\w*|void\w*|refund\w*|return\w*/);
        if (m) status = m[0];
      }

      var key = cells.map(function (c) { return String(c).trim().toLowerCase(); }).join('|');

      var reason = null;
      if (amount === null) reason = 'unreadable';
      else if (seen[key]) reason = 'duplicate';
      else if (/cancel|void|refund|return/.test(status)) reason = 'cancelled';
      else if (amount === 0) reason = 'zero';
      else if (amount < 0) reason = 'negative';

      seen[key] = true;

      if (amount !== null) rawTotal += amount;

      var isKept = reason === null || reason === 'negative';
      if (isKept && amount !== null) { cleanedTotal += amount; kept += 1; }
      if (reason) counts[reason] += 1;

      rows.push({
        cells: cells,
        amount: amount,
        amountCell: amountCell,
        status: status,
        reason: reason,
        kept: isKept,
        invoice: idx.invoice >= 0 ? cells[idx.invoice] : (cells[0] || ''),
        date: idx.date >= 0 ? cells[idx.date] : '',
        item: idx.item >= 0 ? cells[idx.item] : ''
      });
    });

    var flagged = rows.filter(function (r) { return r.reason !== null; });

    return {
      hasHeader: !!header,
      header: header,
      columns: idx,
      rows: rows,
      flagged: flagged,
      rowCount: rows.length,
      kept: kept,
      counts: counts,
      problemCount: flagged.length,
      rawTotal: rawTotal,
      cleanedTotal: cleanedTotal,
      gap: rawTotal - cleanedTotal,
      gapPct: rawTotal !== 0 ? (rawTotal - cleanedTotal) / Math.abs(rawTotal) * 100 : 0
    };
  }

  return {
    UNIT: UNIT,
    baseQty: baseQty,
    unitCost: unitCost,
    round2: round2,
    ceilTo: ceilTo,
    findItem: findItem,
    dishCost: dishCost,
    menuPrices: menuPrices,
    foodCostAt: foodCostAt,
    verdictFor: verdictFor,
    classify: classify,
    parseAmount: parseAmount,
    analyse: analyse
  };
});
