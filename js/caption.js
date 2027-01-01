/* LabelCropPro-style caption table, message banner, page number & vector Store QR card */
window.LCPCaption = (() => {
  const { sanitizeText } = window.LCPDetect;

  function formatNowStamp() {
    const d = new Date();
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    let hh = d.getHours();
    const ampm = hh >= 12 ? 'PM' : 'AM';
    hh = hh % 12 || 12;
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${dd}-${mm}-${yyyy} ${String(hh).padStart(2, '0')}:${min} ${ampm}`;
  }

  function wrapWords(text, font, fontSize, maxWidth, maxLines = 2) {
    const words = text.split(/\s+/).filter(Boolean);
    if (!words.length) return [''];
    const lines = [];
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
        if (lines.length === maxLines - 1) {
          current = words.slice(i).join(' ');
          break;
        }
      }
    }
    lines.push(current);
    return lines;
  }

  function fitSku(skuText, font, targetSize, maxWidth) {
    let size = targetSize;
    const minSize = 11;
    const singleLineFloor = Math.max(minSize, targetSize * 0.72);
    while (size >= singleLineFloor) {
      if (font.widthOfTextAtSize(skuText, size) <= maxWidth) {
        return { size, lines: [skuText] };
      }
      size -= 0.5;
    }
    size = Math.max(minSize, targetSize * 0.9);
    while (size >= minSize) {
      const wrapped = wrapWords(skuText, font, size, maxWidth, 2);
      if (wrapped.length <= 2 && wrapped.every(ln => font.widthOfTextAtSize(ln, size) <= maxWidth)) {
        return { size, lines: wrapped };
      }
      size -= 0.5;
    }
    return { size: minSize, lines: wrapWords(skuText, font, minSize, maxWidth, 2) };
  }

  function measureCaptionTable(products, fontBold, boxWidth, opts, timeStamp) {
    if (!opts.showCaption || !products || !products.length) return null;
    const wantAny = opts.capSku || opts.capSize || opts.capQty || opts.capColor || opts.capTime;
    if (!wantAny) return null;

    // Scale relative to Meesho's 11pt SKU text (default 300% -> 33pt SKU, 22pt Size, 28pt QT, 19.5pt Time)
    const widthFactor = Math.min(1, boxWidth / 460);
    const scale = (opts.captionPct / 100);
    const targetSkuSize = Math.max(11, Math.min(42, 11 * scale * widthFactor));
    const metaTarget = Math.max(10, Math.min(24, (9.5 + scale * 4.2) * widthFactor));
    const qtyTarget = Math.max(12, Math.min(32, (11 + scale * 5.8) * widthFactor));
    const timeTarget = Math.max(9.5, Math.min(21, (9 + scale * 3.5) * widthFactor));
    const labelColW = Math.max(30, Math.min(42, boxWidth * 0.074));

    const skuRows = [];
    if (opts.capSku) {
      const maxSkuW = Math.max(60, boxWidth - labelColW - 18);
      for (const p of products) {
        const txt = sanitizeText(p.sku) || 'SKU_NOT_FOUND';
        const fit = fitSku(txt, fontBold, targetSkuSize, maxSkuW);
        const lineH = fit.size * 1.12;
        const rowH = Math.max(34, fit.lines.length * lineH + 18);
        skuRows.push({ lines: fit.lines, size: fit.size, lineH, rowH });
      }
    }

    const combinedSize = [...new Set(products.map(p => sanitizeText(p.size)).filter(Boolean))].join(', ') || '-';
    const combinedColor = [...new Set(products.map(p => sanitizeText(p.color)).filter(Boolean))].join(', ') || '-';
    const qtyList = products.map(p => sanitizeText(p.qty) || '1');
    const qtySum = products.reduce((s, p) => s + (parseInt(p.qty, 10) || 0), 0);
    const qtyDisplay = products.length > 1 ? qtyList.join('+') : qtyList[0];

    const row2Cells = [];
    if (opts.capSize) row2Cells.push({ label: 'Size', value: combinedSize, target: metaTarget, weight: 1.08, isQty: false });
    if (opts.capQty) row2Cells.push({ label: 'QT', value: qtyDisplay, target: qtyTarget, weight: 0.72, isQty: true, isMulti: qtySum > 1 });
    if (opts.capColor) row2Cells.push({ label: 'Color', value: combinedColor, target: metaTarget, weight: 0.92, isQty: false });
    if (opts.capTime) row2Cells.push({ label: 'Time', value: timeStamp, target: timeTarget, weight: 1.62, isQty: false });

    const row2H = row2Cells.length ? Math.max(30, qtyTarget + 18) : 0;
    const totalH = skuRows.reduce((s, r) => s + r.rowH, 0) + row2H;

    return { skuRows, row2Cells, row2H, totalH, labelColW };
  }

  function drawCaptionTable(page, table, fontBold, fontRegular, boxLeft, boxRight, bottomY) {
    const boxWidth = boxRight - boxLeft;
    const topY = bottomY + table.totalH;
    const black = PDFLib.rgb(0, 0, 0);
    const white = PDFLib.rgb(1, 1, 1);

    page.drawRectangle({ x: boxLeft, y: bottomY, width: boxWidth, height: table.totalH, color: white });

    let cursorTop = topY;
    for (let i = 0; i < table.skuRows.length; i++) {
      const r = table.skuRows[i];
      const rBottom = cursorTop - r.rowH;
      const lbl = 'SKU';
      const lblSize = Math.max(7.5, Math.min(11, boxWidth * 0.019));
      const lblW = fontRegular.widthOfTextAtSize(lbl, lblSize);

      page.drawText(lbl, {
        x: boxLeft + (table.labelColW - lblW) / 2,
        y: rBottom + (r.rowH - lblSize * 0.72) / 2,
        size: lblSize,
        font: fontRegular,
        color: black,
      });
      page.drawLine({
        start: { x: boxLeft + table.labelColW, y: rBottom },
        end: { x: boxLeft + table.labelColW, y: cursorTop },
        thickness: 1,
        color: black,
      });

      const blockH = r.lines.length * r.lineH;
      let lineTop = rBottom + (r.rowH + blockH) / 2;
      for (const ln of r.lines) {
        page.drawText(ln, {
          x: boxLeft + table.labelColW + 9,
          y: lineTop - r.size * 0.80,
          size: r.size,
          font: fontBold,
          color: black,
        });
        lineTop -= r.lineH;
      }

      if (i < table.skuRows.length - 1 || table.row2Cells.length > 0) {
        page.drawLine({ start: { x: boxLeft, y: rBottom }, end: { x: boxRight, y: rBottom }, thickness: 1.5, color: black });
      }
      cursorTop = rBottom;
    }

    if (table.row2Cells.length > 0) {
      const rBottom = bottomY;
      const totalWeight = table.row2Cells.reduce((s, c) => s + c.weight, 0);
      let cellX = boxLeft;

      table.row2Cells.forEach((cell, idx) => {
        const cellW = idx === table.row2Cells.length - 1 ? boxRight - cellX : (boxWidth * cell.weight) / totalWeight;
        const fg = (cell.isQty && cell.isMulti) ? white : black;

        if (cell.isQty && cell.isMulti) {
          page.drawRectangle({ x: cellX, y: rBottom, width: cellW, height: table.row2H, color: black });
        }
        if (idx > 0) {
          page.drawLine({ start: { x: cellX, y: rBottom }, end: { x: cellX, y: rBottom + table.row2H }, thickness: 1.25, color: black });
        }

        const lblSize = Math.max(7.5, Math.min(10.5, boxWidth * 0.0185));
        const lblW = fontRegular.widthOfTextAtSize(cell.label, lblSize);
        const gap = 7;
        const maxValW = Math.max(18, cellW - 14 - lblW - gap);
        let valSize = cell.target;
        while (fontBold.widthOfTextAtSize(cell.value, valSize) > maxValW && valSize > 7) {
          valSize -= 0.5;
        }
        const valW = fontBold.widthOfTextAtSize(cell.value, valSize);
        const pairW = lblW + gap + valW;
        const startX = cellX + Math.max(5, (cellW - pairW) / 2);

        page.drawText(cell.label, {
          x: startX,
          y: rBottom + (table.row2H - lblSize * 0.72) / 2,
          size: lblSize,
          font: fontRegular,
          color: fg,
        });
        page.drawText(cell.value, {
          x: startX + lblW + gap,
          y: rBottom + (table.row2H - valSize * 0.74) / 2,
          size: valSize,
          font: fontBold,
          color: fg,
        });

        cellX += cellW;
      });
    }

    // Crisp outer 2pt frame joining seamlessly with label borders
    page.drawLine({ start: { x: boxLeft - 1, y: topY }, end: { x: boxRight + 1, y: topY }, thickness: 2, color: black });
    page.drawLine({ start: { x: boxLeft - 1, y: bottomY }, end: { x: boxRight + 1, y: bottomY }, thickness: 2, color: black });
    page.drawLine({ start: { x: boxLeft, y: bottomY }, end: { x: boxLeft, y: topY }, thickness: 2, color: black });
    page.drawLine({ start: { x: boxRight, y: bottomY }, end: { x: boxRight, y: topY }, thickness: 2, color: black });
  }

  function makeQrMatrix(text) {
    if (typeof window.qrcode !== 'function') return null;
    try {
      const qr = window.qrcode(0, 'M');
      qr.addData(String(text || 'https://www.meesho.com'));
      qr.make();
      return qr;
    } catch {
      return null;
    }
  }

  function drawRoundedRectPath(page, x, y, w, h, r) {
    // Clean simulated rounded rectangle using overlapping rects + corners (universal across pdf-lib versions)
    const white = PDFLib.rgb(1, 1, 1);
    const black = PDFLib.rgb(0, 0, 0);
    const t = 1.6;
    page.drawRectangle({ x: x + r, y, width: w - r * 2, height: h, color: white });
    page.drawRectangle({ x, y: y + r, width: w, height: h - r * 2, color: white });
    page.drawCircle({ x: x + r, y: y + r, size: r, color: black });
    page.drawCircle({ x: x + w - r, y: y + r, size: r, color: black });
    page.drawCircle({ x: x + r, y: y + h - r, size: r, color: black });
    page.drawCircle({ x: x + w - r, y: y + h - r, size: r, color: black });
    page.drawRectangle({ x: x + r, y, width: w - r * 2, height: h, color: black });
    page.drawRectangle({ x, y: y + r, width: w, height: h - r * 2, color: black });

    const ir = Math.max(1, r - t);
    page.drawCircle({ x: x + r, y: y + r, size: ir, color: white });
    page.drawCircle({ x: x + w - r, y: y + r, size: ir, color: white });
    page.drawCircle({ x: x + r, y: y + h - r, size: ir, color: white });
    page.drawCircle({ x: x + w - r, y: y + h - r, size: ir, color: white });
    page.drawRectangle({ x: x + r, y: y + t, width: w - r * 2, height: h - t * 2, color: white });
    page.drawRectangle({ x: x + t, y: y + r, width: w - t * 2, height: h - r * 2, color: white });
  }

  function drawStoreQrCard(page, fontBold, fontRegular, boxLeft, boxRight, bottomY, cardH, storeName, qrUrl, qrCta) {
    const w = boxRight - boxLeft;
    const black = PDFLib.rgb(0, 0, 0);
    const r = 8;

    drawRoundedRectPath(page, boxLeft, bottomY, w, cardH, r);

    const midX = boxLeft + w * 0.48;
    page.drawLine({ start: { x: midX, y: bottomY + 6 }, end: { x: midX, y: bottomY + cardH - 6 }, thickness: 1.5, color: black });

    // Left: simple storefront icon + bold store name
    const icoX = boxLeft + 18;
    const icoY = bottomY + (cardH - 18) / 2;
    page.drawRectangle({ x: icoX, y: icoY, width: 18, height: 12, borderColor: black, borderWidth: 1.4, color: PDFLib.rgb(1, 1, 1) });
    page.drawRectangle({ x: icoX - 2, y: icoY + 12, width: 22, height: 5, color: black });
    page.drawRectangle({ x: icoX + 6, y: icoY, width: 6, height: 7, color: black });

    const sName = sanitizeText(storeName || 'Your Store');
    let sSize = Math.min(18, cardH * 0.3);
    const maxStoreW = midX - (icoX + 28) - 10;
    while (fontBold.widthOfTextAtSize(sName, sSize) > maxStoreW && sSize > 9) sSize -= 0.5;
    page.drawText(sName, {
      x: icoX + 28,
      y: bottomY + (cardH - sSize * 0.72) / 2,
      size: sSize,
      font: fontBold,
      color: black,
    });

    // Right: vector QR code + CTA text
    const qrSize = cardH - 12;
    const qrX = midX + 14;
    const qrY = bottomY + 6;
    const qr = makeQrMatrix(qrUrl || 'https://www.meesho.com');
    if (qr) {
      const count = qr.getModuleCount();
      const mod = qrSize / count;
      for (let row = 0; row < count; row++) {
        for (let col = 0; col < count; col++) {
          if (qr.isDark(row, col)) {
            page.drawRectangle({
              x: qrX + col * mod,
              y: qrY + (count - 1 - row) * mod,
              width: mod + 0.05,
              height: mod + 0.05,
              color: black,
            });
          }
        }
      }
    }

    const cta = sanitizeText(qrCta || 'Follow our page');
    const ctaX = qrX + qrSize + 14;
    const maxCtaW = Math.max(40, boxRight - ctaX - 10);
    const ctaLines = wrapWords(cta, fontBold, Math.min(14, cardH * 0.24), maxCtaW, 2);
    const cSize = Math.min(14, cardH * 0.24);
    const cLineH = cSize * 1.18;
    let cy = bottomY + (cardH + ctaLines.length * cLineH) / 2;
    for (const ln of ctaLines) {
      page.drawText(ln, { x: ctaX, y: cy - cSize * 0.8, size: cSize, font: fontBold, color: black });
      cy -= cLineH;
    }
  }

  function drawMiniQrCanvas(canvas, url) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const size = canvas.width;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    const qr = makeQrMatrix(url || 'https://www.meesho.com');
    if (!qr) return;
    const count = qr.getModuleCount();
    const cell = size / count;
    ctx.fillStyle = '#000000';
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.isDark(r, c)) ctx.fillRect(c * cell, r * cell, Math.ceil(cell), Math.ceil(cell));
      }
    }
  }

  function parseAccountQrMap(rawText) {
    const list = [];
    const lines = String(rawText || '').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const parts = trimmed.slice(eq + 1).split('|').map(s => s.trim());
      const url = parts[0] || '';
      if (!key || !url) continue;
      list.push({
        key: key.toLowerCase(),
        url,
        storeName: parts[1] || '',
        cta: parts[2] || '',
      });
    }
    return list;
  }

  function resolveAccountQr(account, opts) {
    const entries = parseAccountQrMap(opts.accountQrMapText);
    const accNorm = String(account || '').trim().toLowerCase();
    if (accNorm && entries.length) {
      const exact = entries.find(e => e.key === accNorm);
      const hit = exact || entries.find(e => accNorm.includes(e.key) || e.key.includes(accNorm));
      if (hit) {
        return {
          storeName: hit.storeName || account || opts.storeName,
          url: hit.url,
          cta: hit.cta || opts.storeQrCta,
          matched: true,
        };
      }
    }
    return {
      storeName: opts.storeName,
      url: opts.storeQrUrl,
      cta: opts.storeQrCta,
      matched: false,
    };
  }

  return {
    formatNowStamp,
    measureCaptionTable,
    drawCaptionTable,
    drawStoreQrCard,
    drawMiniQrCanvas,
    parseAccountQrMap,
    resolveAccountQr,
    wrapWords,
  };
})();
