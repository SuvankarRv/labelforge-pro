/* Per-marketplace coordinate-based PDF detection, sorting, SKU grouping & repeat/COD alerts */
window.LCPDetect = (() => {
  const COURIERS = [
    'Xpress Bees', 'Delhivery', 'Shadowfax', 'Valmo',
    'Ecom Express', 'DTDC', 'Blue Dart', 'Ekart', 'E-Kart',
    'Amazon', 'ATS', 'FedEx', 'Gati', 'Aramex',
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

  function groupItemsIntoLines(items, tolerance = 4) {
    const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
    const lines = [];
    for (const it of sorted) {
      let line = lines.find(l => Math.abs(l.y - it.y) <= tolerance);
      if (!line) {
        line = { y: it.y, items: [] };
        lines.push(line);
      }
      line.items.push(it);
    }
    lines.forEach(l => l.items.sort((a, b) => a.x - b.x));
    return lines;
  }

  function detectCourier(items) {
    const joined = items.map(i => i.str).join(' ');
    for (const c of COURIERS) {
      if (new RegExp(c.replace(/\s+/g, '\\s*'), 'i').test(joined)) {
        return c === 'E-Kart' ? 'Ekart' : c;
      }
    }
    return 'Other';
  }

  function detectAccount(items) {
    const joined = items.map(i => i.str).join(' ').replace(/\s+/g, ' ');
    const sold = joined.match(/Sold\s*by\s*:?\s*([A-Za-z0-9_.\-&\s]{3,42}?)(?:\s+GSTIN|\s+PAN|\s+Return|\s+Address|\s+Regd|\s+,|$)/i);
    if (sold && sold[1]) return sold[1].trim();
    const ret = joined.match(/If undelivered,?\s*return to:?\s*([A-Za-z0-9_.\-&]+)/i);
    if (ret && ret[1]) return ret[1].trim();
    return '';
  }

  function detectBuyerAndCod(items) {
    const joined = items.map(i => i.str).join(' ').replace(/\s+/g, ' ');
    const isCod = /\bCOD\b|Cash\s+on\s+Delivery|Pay\s+on\s+Delivery|Amount\s+to\s+collect/i.test(joined);
    const custHdr = items.find(it => /^(Customer\s+Address|Shipping\s+Address|Ship\s+To|Deliver\s+To|Buyer\s+Address)\b/i.test(it.str));
    let buyerName = '';
    let buyerAddress = '';
    if (custHdr) {
      const below = items
        .filter(it => it.x < custHdr.x + 210 && it.x >= custHdr.x - 15 && it.y < custHdr.y - 2 && it.y > custHdr.y - 110)
        .sort((a, b) => b.y - a.y || a.x - b.x);
      const stopIdx = below.findIndex(it => /If\s+undelivered|Billing\s+Address|Sold\s+by|AWB|Order\s+ID/i.test(it.str));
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

  function extractOrderOrAwbKeys(items) {
    const joined = items.map(i => i.str).join(' ').replace(/\s+/g, ' ');
    const keys = new Set();
    const patterns = [
      /(?:AWB|Tracking|Waybill)\s*(?:No\.?|Number|#|:)?\s*([A-Z0-9\-]{8,24})/gi,
      /(?:Order|Suborder|Sub-?Order|PO|Purchase\s+Order)\s*(?:No\.?|ID|Number|#|:)?\s*([A-Z0-9_\-]{8,28})/gi,
      /\b(FMPP\d{6,}|OD\d{12,}|AJ\d{8,}|\d{3}-\d{7}-\d{7})\b/gi,
      /\b([A-Z]{2,4}\d{8,14})\b/g,
      /\b(\d{11,18})\b/g,
    ];
    for (const re of patterns) {
      let m;
      while ((m = re.exec(joined)) !== null) {
        const val = (m[1] || m[0]).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
        if (val.length >= 8) keys.add(val);
      }
    }
    return [...keys];
  }

  function extractAwbNumber(items) {
    const joined = items.map(i => i.str).join(' ');
    const explicit = joined.match(/(?:AWB|Waybill|Tracking)\s*(?:No\.?|Number|#|:)?\s*([A-Z0-9\-]{8,22})/i);
    if (explicit && explicit[1]) return explicit[1].trim().toUpperCase();
    const m = joined.match(/\b(FMPP\d{6,}|AJ\d{8,}|[A-Z]{2,4}\d{8,14}|\d{11,16})\b/);
    return m ? m[1].toUpperCase() : '';
  }

  const MONTHS = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };

  function normalizeDateToIso(raw) {
    if (!raw) return '';
    const s = String(raw).trim();
    let m = s.match(/^(\d{4})[.\-\/](\d{1,2})[.\-\/](\d{1,2})$/);
    if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    m = s.match(/^(\d{1,2})[.\-\/](\d{1,2})[.\-\/](\d{4})$/);
    if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    m = s.match(/^(\d{1,2})[\s\-]([A-Za-z]{3})[a-z]*[\s\-,]+(\d{4})$/);
    if (m && MONTHS[m[2].toLowerCase()]) return `${m[3]}-${MONTHS[m[2].toLowerCase()]}-${m[1].padStart(2, '0')}`;
    return '';
  }

  function extractShipDate(items) {
    const joined = items.map(i => i.str).join(' ').replace(/\s+/g, ' ');
    const reList = [
      /(?:Ship\s*(?:By|Date)|Dispatch\s*(?:By|Date)|Expected\s+Ship(?:ping)?\s*Date)\s*:?\s*(\d{1,2}[.\-\/]\d{1,2}[.\-\/]\d{4}|\d{4}[.\-\/]\d{1,2}[.\-\/]\d{1,2}|\d{1,2}[\s\-][A-Za-z]{3}[a-z]*[\s\-,]+\d{4})/i,
      /(?:Order\s+Date|Invoice\s+Date)\s*:?\s*(\d{1,2}[.\-\/]\d{1,2}[.\-\/]\d{4}|\d{4}[.\-\/]\d{1,2}[.\-\/]\d{1,2}|\d{1,2}[\s\-][A-Za-z]{3}[a-z]*[\s\-,]+\d{4})/i,
    ];
    for (const re of reList) {
      const m = joined.match(re);
      if (m && m[1]) {
        const iso = normalizeDateToIso(m[1]);
        if (iso) return iso;
      }
    }
    return '';
  }

  function extractRoutingCode(items) {
    const joined = items.map(i => i.str).join(' ').replace(/\s+/g, ' ');
    const labeled = joined.match(/(?:Destination\s+Code|Routing\s+Code|Route\s+Code|Sort\s+Code|Station\s+Code|Hub\s+Code|Dest\.?\s*Code)\s*:?\s*([A-Z0-9][A-Z0-9\/\-]{2,20})/i);
    if (labeled && labeled[1] && !/^(CODE|NO|NA|ID)$/i.test(labeled[1])) return labeled[1].toUpperCase();
    // Look for common slash-delimited courier routing codes (e.g. W/S-26/2B/506 or DEL/04/A)
    const slash = joined.match(/\b([A-Z]{1,4}\/[A-Z0-9\-]{1,6}(?:\/[A-Z0-9\-]{1,6}){1,3})\b/);
    if (slash && slash[1] && !/^RS\/|^\d+\/\d+\/\d+$/i.test(slash[1])) return slash[1].toUpperCase();
    return '';
  }

  function findHeadingItem(items, re) {
    const direct = items.find(it => re.test(it.str));
    if (direct) return direct;
    const lines = groupItemsIntoLines(items, 4);
    for (const l of lines) {
      const text = l.items.map(i => i.str).join(' ').replace(/\s+/g, ' ').trim();
      if (re.test(text)) {
        return { str: text, x: l.items[0].x, y: l.y };
      }
    }
    return null;
  }

  /* ---------- MEESHO ---------- */
  function extractMeeshoProducts(items, taxItem) {
    const pdItem = findHeadingItem(items, /Product\s+Details/i);
    if (!pdItem) return null;

    const top = pdItem.y - 4;
    const bottom = taxItem ? taxItem.y + 12 : Math.max(0, pdItem.y - 90);
    const inBand = items.filter(it => it.y < top && it.y > bottom);
    const skuHdr = inBand.find(it => /^SKU(?:\s*(?:ID|Code))?$/i.test(it.str));
    if (!skuHdr) return null;

    const headerY = skuHdr.y;
    const hdrRow = inBand.filter(it => Math.abs(it.y - headerY) <= 4);
    const findHdr = re => hdrRow.find(it => re.test(it.str));
    const sizeHdr = findHdr(/^Size$/i);
    const qtyHdr = findHdr(/^(Qty|QTY|QT|Quantity)\.?$/i);
    const colorHdr = findHdr(/^Colou?r$/i);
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

  /* ---------- FLIPKART (E-Kart) ---------- */
  function extractFlipkartProducts(items) {
    // 1. Try table column detection ("SKU ID" | "Description" | "Qty")
    const skuHdr = items.find(it => /^(SKU\s*ID|Seller\s*SKU|SKU)$/i.test(it.str));
    if (skuHdr) {
      const hdrRow = items.filter(it => Math.abs(it.y - skuHdr.y) <= 5);
      const qtyHdr = hdrRow.find(it => /^(Qty|QTY|Quantity)$/i.test(it.str));
      const descHdr = hdrRow.find(it => /^(Description|Product|Item)$/i.test(it.str));
      const sizeHdr = hdrRow.find(it => /^Size$/i.test(it.str));
      const rowBelow = items.filter(it => it.y < skuHdr.y - 4 && it.y > skuHdr.y - 55);
      if (rowBelow.length) {
        const lines = groupItemsIntoLines(rowBelow, 4);
        const products = [];
        for (const l of lines) {
          const lineStr = l.items.map(x => x.str).join(' ');
          if (/Total|TAX\s+INVOICE|Sold\s+By|Billing|Shipping|GST|Handover|Not\s+for\s+resale/i.test(lineStr)) break;
          const skuItems = l.items.filter(it => {
            if (qtyHdr && it.x >= qtyHdr.x - 10) return false;
            if (descHdr && descHdr.x > skuHdr.x && it.x >= descHdr.x - 8) return false;
            if (sizeHdr && sizeHdr.x > skuHdr.x && it.x >= sizeHdr.x - 8) return false;
            return it.x >= skuHdr.x - 12;
          });
          const qtyItems = qtyHdr ? l.items.filter(it => Math.abs(it.x - qtyHdr.x) <= 22 && /^\d{1,3}$/.test(it.str)) : [];
          const sizeItems = sizeHdr ? l.items.filter(it => Math.abs(it.x - sizeHdr.x) <= 28) : [];
          const sku = skuItems.map(x => x.str).join(' ').replace(/^[|\-:]+/, '').trim();
          if (sku && sku.length >= 2 && !/^\d+$/.test(sku)) {
            products.push({
              sku,
              size: sizeItems.map(x => x.str).join(' ').trim(),
              qty: qtyItems[0]?.str || '1',
              color: '',
              orderNo: '',
            });
          }
        }
        if (products.length) return products;
      }
    }

    // 2. Fallback: look for Flipkart "SKU ID | <SKU>" or "1 | <SKU> | ..." pattern
    const clean = items.map(i => i.str).join(' ').replace(/\s+/g, ' ');
    const pipeMatch = clean.match(/SKU\s*(?:ID|Code)?\s*[:|]?\s*([A-Za-z0-9][A-Za-z0-9_\-./ ]{1,48}?)(?:\s+(?:QTY|Qty|Size|Color|Colour|Description|HSN|Rs\.?|\d+\.\d{2}|\|)|$)/i);
    if (pipeMatch && pipeMatch[1]) {
      const q = clean.match(/(?:QTY|Qty|Quantity)\s*[:|]?\s*(\d{1,3})\b/i);
      const sz = clean.match(/Size\s*[:|]?\s*(Free Size|XXS|XS|S|M|L|XL|XXL|2XL|3XL|4XL|\d{1,2})\b/i);
      return [{ sku: pipeMatch[1].trim(), size: sz?.[1] || '', qty: q?.[1] || '1', color: '', orderNo: '' }];
    }

    return extractGenericProducts(items);
  }

  /* ---------- AMAZON ---------- */
  function extractAmazonProducts(items) {
    const clean = items.map(i => i.str).join(' ').replace(/\s+/g, ' ');
    const products = [];

    // Amazon invoice format often puts SKU in parentheses: "( SKU_HERE )" right before HSN or Qty
    const skuExplicit = clean.match(/SKU\s*[:\-]\s*([A-Za-z0-9_\-./ ]{2,45}?)(?:\s+(?:Qty|QTY|HSN|ASIN|Size|Color|Price|Total|\|)|$)/i);
    if (skuExplicit && skuExplicit[1]) {
      const q = clean.match(/(?:Qty|Quantity)\s*[:\-]?\s*(\d{1,3})\b/i);
      const sz = clean.match(/Size\s*[:\-]?\s*(Free Size|XXS|XS|S|M|L|XL|XXL|2XL|3XL|\d{1,2})\b/i);
      products.push({ sku: skuExplicit[1].trim(), size: sz?.[1] || '', qty: q?.[1] || '1', color: '', orderNo: '' });
    }

    if (!products.length) {
      // Look for ASIN or bracketed SKU inside Description lines
      const parenMatches = [...clean.matchAll(/\(\s*([A-Za-z0-9][A-Za-z0-9_\-]{2,28})\s*\)/g)]
        .map(m => m[1])
        .filter(s => !/^(IN|INR|RS|TAX|IGST|CGST|SGST|FREE|SIZE|ORIGINAL|DUPLICATE)$/i.test(s));
      if (parenMatches.length) {
        const q = clean.match(/(?:Qty|Quantity)\s*[:\-]?\s*(\d{1,3})\b/i);
        products.push({ sku: parenMatches[0], size: '', qty: q?.[1] || '1', color: '', orderNo: '' });
      }
    }

    if (!products.length) {
      const asin = clean.match(/\b(B0[A-Z0-9]{8})\b/);
      if (asin) {
        const q = clean.match(/(?:Qty|Quantity)\s*[:\-]?\s*(\d{1,3})\b/i);
        products.push({ sku: asin[1], size: '', qty: q?.[1] || '1', color: '', orderNo: '' });
      }
    }

    return products.length ? products : extractGenericProducts(items);
  }

  /* ---------- GENERIC ---------- */
  function extractGenericProducts(items) {
    const clean = items.map(i => i.str).join(' ').replace(/\s+/g, ' ');
    let sku = '';
    let qty = '1';
    let size = '';
    let color = '';
    let orderNo = '';

    const skuMatch =
      clean.match(/SKU\s*(?:ID|Code|No\.?)?\s*[:\-]?\s*([A-Za-z0-9][A-Za-z0-9_\-./ ]{1,50}?)(?:\s+(?:Size|Free Size|Qty|QTY|Quantity|Color|Colour|Order|HSN|Description|Price|Total|\|)|$)/i) ||
      clean.match(/Style\s*(?:Code|ID)?\s*[:\-]?\s*([A-Za-z0-9_\-./]{2,36})/i) ||
      clean.match(/Product\s+(?:ID|Code)\s*[:\-]?\s*([A-Za-z0-9_\-]+)/i);
    if (skuMatch && skuMatch[1]) sku = skuMatch[1].trim();

    const qtyMatch = clean.match(/(?:Qty|Quantity|QTY|QT)\s*[:\-]?\s*(\d{1,3})\b/i);
    if (qtyMatch && qtyMatch[1]) qty = qtyMatch[1].trim();

    const sizeMatch = clean.match(/Size\s*[:\-]?\s*(Free Size|XXS|XS|S|M|L|XL|XXL|2XL|3XL|4XL|5XL|\d{1,2})\b/i);
    if (sizeMatch && sizeMatch[1]) size = sizeMatch[1].trim();

    const colorMatch = clean.match(/(?:Color|Colour)\s*[:\-]?\s*([A-Za-z]{2,15})\b/i);
    if (colorMatch && colorMatch[1]) color = colorMatch[1].trim();

    const orderMatch = clean.match(/(?:Order\s*(?:No|ID|Number)\.?|Suborder|AWB)\s*[:\-]?\s*([A-Z0-9_\-]{6,28})/i);
    if (orderMatch && orderMatch[1]) orderNo = orderMatch[1].trim();

    return [{ sku: sku || 'SKU_NOT_FOUND', size, qty, color, orderNo }];
  }

  /* ---------- MARKETPLACE DETECTORS ---------- */
  function detectMeesho(items, width, height) {
    const joined = items.map(i => i.str).join(' ');
    const pdItem = findHeadingItem(items, /Product\s+Details/i);
    const taxItem = findHeadingItem(items, /TAX\s+INVOICE/i);
    if (!pdItem && !(taxItem && /Original\s+For\s+Recipient|If\s+undelivered,\s*return\s+to|Meesho/i.test(joined))) {
      return null;
    }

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
      cropRect: { left: 0, right: width, top: height, bottom: invoiceCropY !== null ? invoiceCropY : height * 0.30 },
      labelOnlyRect: { left: 0, right: width, top: height, bottom: Math.max(0, labelOnlyCropY) },
      boxLeft: margin,
      boxRight: width - margin,
      margin,
      products,
      courier: detectCourier(items),
      account: detectAccount(items),
      keys: extractOrderOrAwbKeys(items),
      ...detectBuyerAndCod(items),
    };
  }

  function detectFlipkart(items, width, height) {
    const joined = items.map(i => i.str).join(' ');
    const isFlipkart = /Flipkart|E-?Kart|EKART|FMPP|OD\d{12,}|WS\s*Retail|Handover\s*to\s*E-?Kart|Regd\.\s*Address.*Bengaluru|Supermart/i.test(joined);
    if (!isFlipkart) return null;

    // Locate the cut between shipping label (top) and Tax Invoice (bottom)
    const invMarkers = items.filter(it =>
      /^(Tax\s+Invoice|TAX\s+INVOICE|Bill\s+of\s+Supply|Cash\s+Memo)/i.test(it.str) &&
      it.y < height * 0.72 && it.y > height * 0.25
    ).sort((a, b) => b.y - a.y);

    const soldBelow = items.filter(it =>
      /^(Sold\s+By|Billing\s+Address|Tax\s+Invoice\s+No)/i.test(it.str) &&
      it.y < height * 0.68 && it.y > height * 0.22
    ).sort((a, b) => b.y - a.y);

    let bottomY = height * 0.50;
    if (invMarkers.length) {
      bottomY = Math.min(height * 0.68, invMarkers[0].y + 18);
    } else if (soldBelow.length) {
      bottomY = Math.min(height * 0.68, soldBelow[0].y + 24);
    }

    // Keep invoice option cuts right under Total row if user enables Keep Tax Invoice
    const invTotal = items
      .filter(it => /^(Grand\s+Total|Total|Net\s+Total)$/i.test(it.str) && it.y < bottomY - 40)
      .sort((a, b) => a.y - b.y);
    const invBottomY = invTotal.length ? Math.max(0, invTotal[0].y - 18) : 0;

    // Detect horizontal bounds of the E-Kart label box (narrow centered vs full-width)
    const labelItems = items.filter(it => it.y > bottomY);
    let left = 0;
    let right = width;
    if (labelItems.length >= 3) {
      const xs = labelItems.map(i => i.x);
      const maxXs = labelItems.map(i => i.x + Math.max(i.w || 0, 24));
      const minX = Math.max(0, Math.min(...xs) - 18);
      const maxX = Math.min(width, Math.max(...maxXs) + 18);
      // Only trim sideways if label genuinely occupies a narrower column (< 82% of page width)
      if ((maxX - minX) < width * 0.82 && (maxX - minX) > 160) {
        left = minX;
        right = maxX;
      }
    }

    const labelW = right - left;
    const invLeft = 0;
    const invRight = width;
    const topMargin = labelItems.length ? Math.min(height, Math.max(...labelItems.map(i => i.y + (i.h || 10))) + 22) : height;
    const products = extractFlipkartProducts(items);

    return {
      marketplace: 'flipkart',
      detected: true,
      cropRect: { left: invLeft, right: invRight, top: Math.min(height, topMargin), bottom: invBottomY },
      labelOnlyRect: { left, right, top: Math.min(height, topMargin), bottom: Math.max(0, bottomY) },
      boxLeft: Math.min(12, labelW * 0.03),
      boxRight: labelW - Math.min(12, labelW * 0.03),
      margin: 10,
      products,
      courier: 'Ekart',
      account: detectAccount(items),
      keys: extractOrderOrAwbKeys(items),
      ...detectBuyerAndCod(items),
    };
  }

  function detectSnapdeal(items, width, height) {
    const joined = items.map(i => i.str).join(' ');
    const isSnapdeal = /Snapdeal|Suborder|Sub-?Order\s*Code|Jasper\s+Infotech|Vector\s+E-?commerce/i.test(joined);
    if (!isSnapdeal) return null;

    if (width > height) {
      // Landscape side-by-side: shipping label on left, invoice on right
      const invHdr = items.find(it => /Tax\s+Invoice|TAX\s+INVOICE|Bill\s+of\s+Supply/i.test(it.str) && it.x > width * 0.35);
      const splitX = invHdr ? Math.max(width * 0.42, Math.min(width * 0.58, invHdr.x - 16)) : width * 0.5;
      const rightItems = items.filter(i => i.x >= splitX - 10);
      const products = extractGenericProducts(rightItems.length ? rightItems : items);

      return {
        marketplace: 'snapdeal',
        detected: true,
        cropRect: { left: 0, right: width, top: height, bottom: 0 },
        labelOnlyRect: { left: 0, right: splitX, top: height, bottom: 0 },
        boxLeft: 10,
        boxRight: splitX - 10,
        margin: 10,
        products,
        courier: detectCourier(items),
        account: detectAccount(rightItems),
        keys: extractOrderOrAwbKeys(items),
        ...detectBuyerAndCod(items.filter(i => i.x < splitX)),
      };
    }

    // Portrait stacked Snapdeal label
    const invHdr = items.find(it => /Tax\s+Invoice|TAX\s+INVOICE/i.test(it.str) && it.y < height * 0.72);
    const splitY = invHdr ? Math.max(0, invHdr.y + 18) : height * 0.48;
    const products = extractGenericProducts(items);
    return {
      marketplace: 'snapdeal',
      detected: true,
      cropRect: { left: 0, right: width, top: height, bottom: 0 },
      labelOnlyRect: { left: 0, right: width, top: height, bottom: splitY },
      boxLeft: 12,
      boxRight: width - 12,
      margin: 12,
      products,
      courier: detectCourier(items),
      account: detectAccount(items),
      keys: extractOrderOrAwbKeys(items),
      ...detectBuyerAndCod(items),
    };
  }

  function detectAmazonSingle(items, width, height) {
    const joined = items.map(i => i.str).join(' ');
    const isAmazon = /amazon|amzn|atspl|\bATS\b|tax\s+invoice\/bill\s+of\s+supply|asin\s*:|order\s+number\s*:?\s*\d{3}-\d{7}-\d{7}/i.test(joined);
    if (!isAmazon) return null;

    const invHdr = items.find(it => /Tax\s+Invoice|Bill\s+of\s+Supply/i.test(it.str) && it.y < height * 0.72);
    const splitY = invHdr ? Math.max(0, invHdr.y + 14) : 0;
    const products = extractAmazonProducts(items);
    return {
      marketplace: 'amazon',
      detected: true,
      cropRect: { left: 0, right: width, top: height, bottom: 0 },
      labelOnlyRect: { left: 0, right: width, top: height, bottom: splitY },
      boxLeft: 12,
      boxRight: width - 12,
      margin: 12,
      products,
      courier: 'Amazon',
      account: detectAccount(items),
      keys: extractOrderOrAwbKeys(items),
      ...detectBuyerAndCod(items),
    };
  }

  function detectAjioSingle(items, width, height) {
    const joined = items.map(i => i.str).join(' ');
    const isAjio = /ajio|reliance\s+retail|rrl|jit\s+order|style\s+code/i.test(joined);
    if (!isAjio) return null;

    return {
      marketplace: 'ajio',
      detected: true,
      cropRect: { left: 0, right: width, top: height, bottom: 0 },
      labelOnlyRect: { left: 0, right: width, top: height, bottom: 0 },
      boxLeft: 10,
      boxRight: width - 10,
      margin: 10,
      products: extractGenericProducts(items),
      courier: detectCourier(items),
      account: detectAccount(items),
      keys: extractOrderOrAwbKeys(items),
      ...detectBuyerAndCod(items),
    };
  }

  function detectPage(items, width, height, mode) {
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
        keys: [],
        isCod: false,
        buyerName: '',
        buyerAddress: '',
        pin: '',
        phone: '',
      };
    }

    // Try selected marketplace detector first
    const byMode = {
      meesho: detectMeesho,
      flipkart: detectFlipkart,
      snapdeal: detectSnapdeal,
      amazon: detectAmazonSingle,
      ajio: detectAjioSingle,
    };

    if (byMode[mode]) {
      const hit = byMode[mode](items, width, height);
      if (hit) return hit;
    }

    // Cross-detect fallback: if user dropped a different marketplace's PDF, still crop it accurately!
    const fallbackOrder = [detectMeesho, detectFlipkart, detectSnapdeal, detectAmazonSingle, detectAjioSingle];
    for (const fn of fallbackOrder) {
      const hit = fn(items, width, height);
      if (hit) {
        hit.autoSwitchedFrom = mode;
        return hit;
      }
    }

    return buildFallback(items, width, height, mode);
  }

  function buildFallback(items, width, height, mode) {
    return {
      marketplace: mode,
      detected: false,
      flaggedReason: 'Layout not recognized — kept whole (use Draw Crop Box if needed)',
      cropRect: { left: 0, right: width, top: height, bottom: 0 },
      labelOnlyRect: { left: 0, right: width, top: height, bottom: 0 },
      boxLeft: 13,
      boxRight: width - 13,
      margin: 13,
      products: extractGenericProducts(items),
      courier: detectCourier(items),
      account: detectAccount(items),
      keys: extractOrderOrAwbKeys(items),
      ...detectBuyerAndCod(items),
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
      if (rec.isSummary || rec.info.isInvoiceCompanion) return;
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
    extractOrderOrAwbKeys,
    extractShipDate,
    extractRoutingCode,
    extractGenericProducts,
    extractFlipkartProducts,
    extractAmazonProducts,
  };
})();
