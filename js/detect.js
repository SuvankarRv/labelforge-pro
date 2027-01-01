/* Per-marketplace coordinate-based PDF detection, sorting, SKU grouping & fake order alerts */
window.LCPDetect = (() => {
  const COURIERS = [
    'Xpress Bees', 'Delhivery', 'Shadowfax', 'Valmo',
    'Ecom Express', 'DTDC', 'Blue Dart', 'Ekart', 'Amazon', 'ATS',
  ];

  const SIZE_RANK = {
    'XXS': 1, 'XS': 2, 'S': 3, 'M': 4, 'L': 5, 'XL': 6, 'XXL': 7, '2XL': 7,
    '3XL': 8, 'XXXL': 8, '4XL': 9, '5XL': 10, '6XL': 11, 'FREE SIZE': 50, 'ONESIZE': 50,
  };

  function sanitizeText(text) {
    return String(text || '')
      .replace(/[\u2013\u2014]/g, '-')
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/\u00A0/g, ' ')
      .replace(/[^\x20-\x7E\xA1-\xFF]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function getTextItems(textContent) {
    return textContent.items
      .filter(it => it.str && it.str.trim() !== '')
      .map(it => ({
        str: it.str.trim(),
        x: it.transform[4],
        y: it.transform[5],
        w: it.width || 0,
        h: it.height || Math.abs(it.transform[3]) || 10,
      }));
  }

  function detectCourier(items) {
    const joined = items.map(i => i.str).join(' ');
    for (const c of COURIERS) {
      if (new RegExp(c.replace(/\s+/g, '\\s*'), 'i').test(joined)) return c;
    }
    return 'Other';
  }

  function detectAccount(items) {
    const joined = items.map(i => i.str).join(' ').replace(/\s+/g, ' ');
    const sold = joined.match(/Sold\s*by\s*:?\s*([A-Za-z0-9_.\-&\s]{3,40}?)(?:\s+GSTIN|\s+MONDAL|\s+Return|\s+Address|\s+,|$)/i);
    if (sold && sold[1]) return sold[1].trim();
    const ret = joined.match(/If undelivered,?\s*return to:?\s*([A-Za-z0-9_.\-&]+)/i);
    if (ret && ret[1]) return ret[1].trim();
    return '';
  }

  function detectBuyerAndCod(items, pageHeight) {
    const joined = items.map(i => i.str).join(' ').replace(/\s+/g, ' ');
    const isCod = /\bCOD\b|Cash\s+on\s+Delivery/i.test(joined);
    // Grab top-left Customer Address name + address lines (Meesho)
    const custHdr = items.find(it => /^Customer\s+Address$/i.test(it.str));
    let buyerName = '';
    let buyerAddress = '';
    if (custHdr) {
      const below = items
        .filter(it => it.x < custHdr.x + 190 && it.y < custHdr.y - 2 && it.y > custHdr.y - 105)
        .sort((a, b) => b.y - a.y || a.x - b.x);
      const stopIdx = below.findIndex(it => /If\s+undelivered/i.test(it.str));
      const slice = stopIdx >= 0 ? below.slice(0, stopIdx) : below;
      if (slice.length) {
        buyerName = slice[0].str;
        buyerAddress = slice.slice(1).map(s => s.str).join(' ');
      }
    }
    if (!buyerName) {
      const m = joined.match(/(?:Ship\s*To|Deliver\s*To|Customer\s*Address)\s*:?\s*([A-Za-z][A-Za-z\s.]{2,35})/i);
      if (m) buyerName = m[1].trim();
    }
    const pinMatch = (buyerAddress || joined).match(/\b([1-9][0-9]{5})\b/);
    const pin = pinMatch ? pinMatch[1] : '';
    const phoneMatch = joined.match(/\b([6-9][0-9]{9})\b/);
    const phone = phoneMatch ? phoneMatch[1] : '';
    return { isCod, buyerName: sanitizeText(buyerName), buyerAddress: sanitizeText(buyerAddress), pin, phone };
  }

  function extractMeeshoProducts(items, taxItem) {
    const pdItem = items.find(it => /^Product\s+Details$/i.test(it.str));
    if (!pdItem) return null;

    const top = pdItem.y - 4;
    const bottom = taxItem ? taxItem.y + 12 : pdItem.y - 45;
    const inBand = items.filter(it => it.y < top && it.y > bottom);
    const skuHdr = inBand.find(it => /^SKU$/i.test(it.str));
    if (!skuHdr) return null;

    const headerY = skuHdr.y;
    const hdrRow = inBand.filter(it => Math.abs(it.y - headerY) <= 4);
    const findHdr = re => hdrRow.find(it => re.test(it.str));
    const sizeHdr = findHdr(/^Size$/i);
    const qtyHdr = findHdr(/^Qty$/i);
    const colorHdr = findHdr(/^Color$/i);
    const orderHdr = findHdr(/^Order\s*No\.?$/i);

    const cols = [
      { key: 'sku', x: skuHdr.x },
      sizeHdr ? { key: 'size', x: sizeHdr.x } : null,
      qtyHdr ? { key: 'qty', x: qtyHdr.x } : null,
      colorHdr ? { key: 'color', x: colorHdr.x } : null,
      orderHdr ? { key: 'orderNo', x: orderHdr.x } : null,
    ].filter(Boolean).sort((a, b) => a.x - b.x);

    const getCol = x => {
      let best = cols[0].key;
      for (let i = 0; i < cols.length; i++) {
        const bound = i === 0 ? -Infinity : cols[i].x - 10;
        if (x >= bound) best = cols[i].key;
      }
      return best;
    };

    const dataBottomY = taxItem ? taxItem.y + 14 : Math.max(0, headerY - 90);
    const dataItems = items
      .filter(it => it.y < headerY - 4 && it.y > dataBottomY)
      .sort((a, b) => b.y - a.y || a.x - b.x);

    const lines = [];
    for (const it of dataItems) {
      let line = lines.find(l => Math.abs(l.y - it.y) <= 4);
      if (!line) {
        line = { y: it.y, cells: { sku: [], size: [], qty: [], color: [], orderNo: [] } };
        lines.push(line);
      }
      line.cells[getCol(it.x)].push(it.str);
    }

    const rows = [];
    for (const l of lines) {
      const r = {
        sku: l.cells.sku.join(' ').trim(),
        size: l.cells.size.join(' ').trim(),
        qty: l.cells.qty.join(' ').trim(),
        color: l.cells.color.join(' ').trim(),
        orderNo: l.cells.orderNo.join(' ').trim(),
      };
      if (!r.sku && !r.qty && !r.orderNo && !r.size) continue;
      if (!r.qty && !r.orderNo && rows.length > 0) {
        const prev = rows[rows.length - 1];
        if (r.sku) prev.sku = `${prev.sku} ${r.sku}`.trim();
        if (r.size) prev.size = `${prev.size} ${r.size}`.trim();
        if (r.color) prev.color = `${prev.color} ${r.color}`.trim();
      } else {
        rows.push(r);
      }
    }

    return rows.length
      ? rows.map(r => ({
          sku: r.sku || 'SKU_NOT_FOUND',
          size: r.size || '',
          qty: r.qty || '1',
          color: r.color || '',
          orderNo: r.orderNo || '',
        }))
      : null;
  }

  function extractGenericProducts(items) {
    const clean = items.map(i => i.str).join(' ').replace(/\s+/g, ' ');
    let sku = '';
    let qty = '1';
    let size = '';
    let color = '';
    let orderNo = '';

    const skuMatch =
      clean.match(/SKU\s*(?:ID|Code|No\.?)?\s*:?\s*([A-Za-z0-9_\-./ ]{2,50}?)(?:\s+(?:Size|Free Size|Qty|Quantity|Color|Colour|Order|HSN|\|)|$)/i) ||
      clean.match(/Product\s+ID\s*:?\s*([A-Za-z0-9_\-]+)/i);
    if (skuMatch && skuMatch[1]) sku = skuMatch[1].trim();

    const qtyMatch = clean.match(/(?:Qty|Quantity|QTY)\s*:?\s*(\d{1,3})\b/i);
    if (qtyMatch && qtyMatch[1]) qty = qtyMatch[1].trim();

    const sizeMatch = clean.match(/Size\s*:?\s*(Free Size|XXS|XS|S|M|L|XL|XXL|2XL|3XL|4XL|5XL|\d{1,2})\b/i);
    if (sizeMatch && sizeMatch[1]) size = sizeMatch[1].trim();

    const colorMatch = clean.match(/(?:Color|Colour)\s*:?\s*([A-Za-z]{2,15})\b/i);
    if (colorMatch && colorMatch[1]) color = colorMatch[1].trim();

    const orderMatch = clean.match(/(?:Order\s*(?:No|ID|Number)\.?|AWB)\s*:?\s*([A-Z0-9_\-]{6,28})/i);
    if (orderMatch && orderMatch[1]) orderNo = orderMatch[1].trim();

    return [{ sku: sku || 'SKU_NOT_FOUND', size, qty, color, orderNo }];
  }

  function detectMeesho(items, width, height) {
    const pdItem = items.find(it => /^Product\s+Details$/i.test(it.str));
    const taxItem = items.find(it => /^TAX\s+INVOICE$/i.test(it.str));
    if (!pdItem && !taxItem) return null;

    const products = extractMeeshoProducts(items, taxItem) || extractGenericProducts(items);
    const disclaimerItem = items.find(it => /Tax\s+is\s+not\s+payable/i.test(it.str));
    const totalItems = items
      .filter(it => /^Total$/i.test(it.str) && (!taxItem || it.y < taxItem.y - 80))
      .sort((a, b) => a.y - b.y);

    let invoiceCropY = null;
    if (totalItems.length && totalItems[0].x < width * 0.3) {
      invoiceCropY = totalItems[0].y - 10.34;
    } else if (disclaimerItem) {
      invoiceCropY = disclaimerItem.y + 11.45;
    }

    const labelOnlyCropY = taxItem ? taxItem.y + 13.56 : (pdItem ? pdItem.y - 41 : height * 0.59);
    const margin = pdItem ? Math.max(10, Math.min(pdItem.x - 7, 20)) : 13;

    return {
      marketplace: 'meesho',
      detected: true,
      cropRect: {
        left: 0,
        right: width,
        top: height,
        bottom: invoiceCropY !== null ? invoiceCropY : height * 0.30,
      },
      labelOnlyRect: {
        left: 0,
        right: width,
        top: height,
        bottom: Math.max(0, labelOnlyCropY),
      },
      boxLeft: margin,
      boxRight: width - margin,
      margin,
      products,
      courier: detectCourier(items),
      account: detectAccount(items),
      ...detectBuyerAndCod(items, height),
    };
  }

  function detectFlipkart(items, width, height) {
    const joined = items.map(i => i.str).join(' ');
    const isFlipkart = /E-?Kart|Flipkart|FMPP|OD\d{12,}/i.test(joined);
    if (!isFlipkart) return null;

    // E-Kart narrow shipping label sits top-center on A4 with Tax Invoice below
    const taxItem = items.find(it => /Tax\s+Invoice/i.test(it.str));
    const bottomY = taxItem ? Math.min(height * 0.65, taxItem.y + 18) : height * 0.52;
    const labelItems = items.filter(it => it.y > bottomY);
    const xs = labelItems.map(i => i.x);
    const maxXs = labelItems.map(i => i.x + (i.w || 40));
    const left = xs.length ? Math.max(0, Math.min(...xs) - 18) : width * 0.28;
    const right = maxXs.length ? Math.min(width, Math.max(...maxXs) + 18) : width * 0.72;
    const top = height;
    const products = extractGenericProducts(items);

    return {
      marketplace: 'flipkart',
      detected: true,
      cropRect: { left, right, top, bottom: bottomY },
      labelOnlyRect: { left, right, top, bottom: bottomY },
      boxLeft: 10,
      boxRight: (right - left) - 10,
      margin: 10,
      products,
      courier: 'Ekart',
      account: detectAccount(items),
      ...detectBuyerAndCod(items, height),
    };
  }

  function detectSnapdeal(items, width, height) {
    const joined = items.map(i => i.str).join(' ');
    const isSnapdeal = /Snapdeal|Suborder|Tax Invoice/i.test(joined) && width > height;
    if (!isSnapdeal) return null;

    // Landscape split vertically: label on left half, invoice on right half
    const midX = width * 0.5;
    const rightHalfItems = items.filter(i => i.x >= midX - 20);
    const products = extractGenericProducts(rightHalfItems.length ? rightHalfItems : items);

    return {
      marketplace: 'snapdeal',
      detected: true,
      cropRect: { left: 0, right: midX, top: height, bottom: 0 },
      labelOnlyRect: { left: 0, right: midX, top: height, bottom: 0 },
      boxLeft: 12,
      boxRight: midX - 12,
      margin: 12,
      products,
      courier: detectCourier(items),
      account: detectAccount(items),
      ...detectBuyerAndCod(items, height),
    };
  }

  function detectPage(items, width, height, mode) {
    if (mode === 'meesho') {
      return detectMeesho(items, width, height) || buildFallback(items, width, height, 'meesho');
    }
    if (mode === 'flipkart') {
      return detectFlipkart(items, width, height) || buildFallback(items, width, height, 'flipkart');
    }
    if (mode === 'snapdeal') {
      return detectSnapdeal(items, width, height) || buildFallback(items, width, height, 'snapdeal');
    }
    if (mode === 'merge' || mode === 'rearrange' || mode === 'crop') {
      return {
        marketplace: mode,
        detected: true,
        cropRect: { left: 0, right: width, top: height, bottom: 0 },
        labelOnlyRect: { left: 0, right: width, top: height, bottom: 0 },
        boxLeft: 13,
        boxRight: width - 13,
        margin: 13,
        products: [],
        courier: '',
        account: '',
        isCod: false,
        buyerName: '',
        buyerAddress: '',
        pin: '',
        phone: '',
      };
    }
    // Generic / Amazon / AJIO fallback handled specifically in engine.js
    return buildFallback(items, width, height, mode);
  }

  function buildFallback(items, width, height, mode) {
    return {
      marketplace: mode,
      detected: false,
      flaggedReason: 'Layout not auto-matched — kept whole',
      cropRect: { left: 0, right: width, top: height, bottom: 0 },
      labelOnlyRect: { left: 0, right: width, top: height, bottom: 0 },
      boxLeft: 13,
      boxRight: width - 13,
      margin: 13,
      products: extractGenericProducts(items),
      courier: detectCourier(items),
      account: detectAccount(items),
      ...detectBuyerAndCod(items, height),
    };
  }

  function parseSkuGroups(rawText) {
    const map = {};
    const lines = String(rawText || '').split(/\r?\n/);
    for (const line of lines) {
      const idx = line.indexOf('=');
      if (idx <= 0) continue;
      const groupName = line.slice(0, idx).trim();
      const aliases = line.slice(idx + 1).split(',').map(s => s.trim()).filter(Boolean);
      for (const a of aliases) {
        map[a.toUpperCase()] = groupName;
      }
    }
    return map;
  }

  function resolveSkuGroup(sku, groupMap) {
    const up = String(sku || '').trim().toUpperCase();
    return groupMap[up] || String(sku || '').trim();
  }

  function naturalCompare(a, b) {
    return String(a || '').localeCompare(String(b || ''), undefined, { numeric: true, sensitivity: 'base' });
  }

  function sizeRankOf(sz, mode) {
    const up = String(sz || '').trim().toUpperCase();
    const known = SIZE_RANK[up];
    if (known !== undefined) return mode === 'big_first' ? 100 - known : known;
    const num = parseFloat(up);
    if (!Number.isNaN(num)) return mode === 'big_first' ? 1000 - num : num;
    return 999;
  }

  function detectRepeatOrders(records) {
    const byKey = new Map();
    records.forEach((rec, i) => {
      if (rec.isSummary) return;
      const name = (rec.info.buyerName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const pin = rec.info.pin || '';
      const key = (name.length >= 4 && pin) ? `${name}|${pin}` : (rec.info.phone ? `ph:${rec.info.phone}` : '');
      if (!key) return;
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push(i);
    });

    const alerts = [];
    for (const [, idxs] of byKey.entries()) {
      if (idxs.length >= 2) {
        const codCount = idxs.filter(i => records[i].info.isCod).length;
        const reason = codCount >= 2
          ? `Repeat COD order (${codCount} orders to same buyer/PIN)`
          : `Repeat buyer (${idxs.length} orders to same buyer/PIN)`;
        for (const i of idxs) {
          records[i].riskReason = reason;
          alerts.push({ index: i, reason });
        }
      }
    }
    return alerts;
  }

  function extractAwbNumber(items) {
    const joined = items.map(i => i.str).join(' ');
    const m = joined.match(/\b([A-Z]{2,4}\d{8,14}|\d{11,16})\b/);
    return m ? m[1] : '';
  }

  return {
    sanitizeText,
    getTextItems,
    detectCourier,
    detectAccount,
    detectPage,
    parseSkuGroups,
    resolveSkuGroup,
    naturalCompare,
    sizeRankOf,
    detectRepeatOrders,
    extractAwbNumber,
    extractGenericProducts,
  };
})();
