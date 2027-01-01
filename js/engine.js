/* Core PDF engine: multi-marketplace parsing, Amazon/AJIO pairing, sorting, captioning, QR, A4/thermal imposition & summary page */
window.LCPEngine = (() => {
  const {
    sanitizeText, getTextItems, detectPage, detectCourier,
    detectAccount, extractGenericProducts, extractAwbNumber,
    parseSkuGroups, resolveSkuGroup, naturalCompare, sizeRankOf,
    detectRepeatOrders,
  } = window.LCPDetect;

  const {
    formatNowStamp, measureCaptionTable, drawCaptionTable, drawStoreQrCard,
  } = window.LCPCaption;

  // Ingest one or more PDF files into editable page records
  async function ingestFiles(files, toolMode, opts, onProgress) {
    const rawPages = [];
    const totalFiles = files.length;

    for (let fIdx = 0; fIdx < totalFiles; fIdx++) {
      const f = files[fIdx];
      const pdfJsDoc = await pdfjsLib.getDocument({ data: f.bytes.slice(0) }).promise;
      const pdfLibDoc = await PDFLib.PDFDocument.load(f.bytes.slice(0));

      for (let pIdx = 0; pIdx < pdfJsDoc.numPages; pIdx++) {
        const jsPage = await pdfJsDoc.getPage(pIdx + 1);
        const tc = await jsPage.getTextContent();
        const items = getTextItems(tc);
        const srcPage = pdfLibDoc.getPage(pIdx);
        const { width, height } = srcPage.getSize();
        const textLen = items.reduce((s, i) => s + i.str.length, 0);
        const hasTaxInvoice = /TAX\s+INVOICE/i.test(items.map(i => i.str).join(' '));
        const awb = extractAwbNumber(items);

        rawPages.push({
          fileBytes: f.bytes,
          fileName: f.name,
          pageIndex: pIdx,
          width,
          height,
          items,
          textLen,
          hasTaxInvoice,
          awb,
        });

        if (onProgress) onProgress((pIdx + 1) / pdfJsDoc.numPages * 0.65);
      }
    }

    let records = [];

    if (toolMode === 'amazon') {
      // Pair each image-only label page with its following Tax Invoice page
      for (let i = 0; i < rawPages.length; i++) {
        const cur = rawPages[i];
        const next = rawPages[i + 1];
        const isLabel = !cur.hasTaxInvoice && cur.textLen < 320;
        if (isLabel && next && next.hasTaxInvoice) {
          const products = extractGenericProducts(next.items);
          records.push(makeRecord(cur, {
            marketplace: 'amazon',
            detected: true,
            cropRect: { left: 0, right: cur.width, top: cur.height, bottom: 0 },
            labelOnlyRect: { left: 0, right: cur.width, top: cur.height, bottom: 0 },
            boxLeft: 14,
            boxRight: cur.width - 14,
            margin: 14,
            products,
            courier: 'Amazon',
            account: detectAccount(next.items),
            isCod: /COD|Pay on Delivery/i.test(next.items.map(x => x.str).join(' ')),
            buyerName: '',
            buyerAddress: '',
            pin: '',
            phone: '',
          }, records.length));
          i += 1; // skip paired invoice page
        } else {
          const info = detectPage(cur.items, cur.width, cur.height, 'amazon');
          records.push(makeRecord(cur, info, records.length));
        }
      }
    } else if (toolMode === 'ajio') {
      // Pair 4x6 label pages with A4 invoice pages by matching AWB number
      const labels = rawPages.filter(p => p.width < 420 && p.height < 520);
      const invoices = rawPages.filter(p => !(p.width < 420 && p.height < 520));
      const invByAwb = new Map();
      invoices.forEach(inv => { if (inv.awb) invByAwb.set(inv.awb, inv); });

      if (labels.length && invoices.length) {
        for (const lbl of labels) {
          const matchedInv = lbl.awb ? invByAwb.get(lbl.awb) : null;
          const products = matchedInv ? extractGenericProducts(matchedInv.items) : extractGenericProducts(lbl.items);
          records.push(makeRecord(lbl, {
            marketplace: 'ajio',
            detected: Boolean(matchedInv),
            flaggedReason: matchedInv ? '' : 'No matching invoice AWB found',
            cropRect: { left: 0, right: lbl.width, top: lbl.height, bottom: 0 },
            labelOnlyRect: { left: 0, right: lbl.width, top: lbl.height, bottom: 0 },
            boxLeft: 8,
            boxRight: lbl.width - 8,
            margin: 8,
            products,
            courier: detectCourier(lbl.items),
            account: matchedInv ? detectAccount(matchedInv.items) : '',
            isCod: /COD/i.test(lbl.items.map(x => x.str).join(' ')),
            buyerName: '',
            buyerAddress: '',
            pin: '',
            phone: '',
          }, records.length));

          if (matchedInv) {
            records.push(makeRecord(matchedInv, {
              marketplace: 'ajio',
              detected: true,
              isInvoiceCompanion: true,
              cropRect: { left: 0, right: matchedInv.width, top: matchedInv.height, bottom: 0 },
              labelOnlyRect: { left: 0, right: matchedInv.width, top: matchedInv.height, bottom: 0 },
              boxLeft: 13,
              boxRight: matchedInv.width - 13,
              margin: 13,
              products: [],
              courier: '',
              account: '',
              isCod: false,
              buyerName: '',
              buyerAddress: '',
              pin: '',
              phone: '',
            }, records.length));
          }
        }
      } else {
        rawPages.forEach(p => {
          const info = detectPage(p.items, p.width, p.height, 'ajio');
          records.push(makeRecord(p, info, records.length));
        });
      }
    } else {
      rawPages.forEach(p => {
        const info = detectPage(p.items, p.width, p.height, toolMode);
        records.push(makeRecord(p, info, records.length));
      });
    }

    if (opts.fakeOrderDetect) {
      detectRepeatOrders(records);
    }

    if (opts.sortEnabled && opts.sortBy !== 'original') {
      sortRecords(records, opts);
    }

    return records;
  }

  function makeRecord(raw, info, idx) {
    return {
      id: `pg_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      fileBytes: raw.fileBytes,
      fileName: raw.fileName,
      pageIndex: raw.pageIndex,
      width: raw.width,
      height: raw.height,
      rotation: 0,
      customCrop: null, // { left, bottom, right, top } in PDF pts
      held: false,
      riskReason: '',
      origIndex: idx,
      info,
    };
  }

  function sortRecords(records, opts) {
    const groupMap = parseSkuGroups(opts.skuGroupsText || '');
    const getSku = r => resolveSkuGroup(r.info.products[0]?.sku || '', groupMap);
    const getColor = r => r.info.products[0]?.color || '';
    const getSize = r => r.info.products[0]?.size || '';

    records.sort((a, b) => {
      if (opts.sortBy === 'courier_sku') {
        return naturalCompare(a.info.courier, b.info.courier)
          || naturalCompare(getSku(a), getSku(b))
          || naturalCompare(getColor(a), getColor(b))
          || (sizeRankOf(getSize(a), opts.sizeOrder) - sizeRankOf(getSize(b), opts.sizeOrder))
          || a.origIndex - b.origIndex;
      }
      if (opts.sortBy === 'sku') {
        return naturalCompare(getSku(a), getSku(b))
          || (sizeRankOf(getSize(a), opts.sizeOrder) - sizeRankOf(getSize(b), opts.sizeOrder))
          || a.origIndex - b.origIndex;
      }
      if (opts.sortBy === 'color') {
        return naturalCompare(getColor(a), getColor(b))
          || naturalCompare(getSku(a), getSku(b))
          || a.origIndex - b.origIndex;
      }
      if (opts.sortBy === 'size') {
        const diff = opts.sizeOrder === 'alpha'
          ? naturalCompare(getSize(a), getSize(b))
          : (sizeRankOf(getSize(a), opts.sizeOrder) - sizeRankOf(getSize(b), opts.sizeOrder));
        return diff || naturalCompare(getSku(a), getSku(b)) || a.origIndex - b.origIndex;
      }
      if (opts.sortBy === 'account') {
        return naturalCompare(a.info.account, b.info.account)
          || naturalCompare(getSku(a), getSku(b))
          || a.origIndex - b.origIndex;
      }
      return a.origIndex - b.origIndex;
    });
  }

  function computeSummary(records, skuGroupsText) {
    const groupMap = parseSkuGroups(skuGroupsText || '');
    const active = records.filter(r => !r.held && !r.info.isInvoiceCompanion);
    const courierCounts = {};
    const skuCounts = {};
    let totalQty = 0;
    let codCount = 0;
    let heldCount = records.filter(r => r.held).length;
    let riskCount = records.filter(r => r.riskReason).length;

    for (const r of active) {
      const c = r.info.courier || 'Other';
      courierCounts[c] = (courierCounts[c] || 0) + 1;
      if (r.info.isCod) codCount += 1;

      for (const p of (r.info.products || [])) {
        const key = `${resolveSkuGroup(p.sku, groupMap)}|||${p.size || '-'}`;
        const q = parseInt(p.qty, 10) || 1;
        totalQty += q;
        skuCounts[key] = (skuCounts[key] || 0) + q;
      }
    }

    const skuRows = Object.entries(skuCounts)
      .map(([k, qty]) => {
        const [sku, size] = k.split('|||');
        return { sku, size, qty };
      })
      .sort((a, b) => naturalCompare(a.sku, b.sku) || naturalCompare(a.size, b.size));

    return {
      totalLabels: active.length,
      totalQty,
      codCount,
      prepaidCount: Math.max(0, active.length - codCount),
      heldCount,
      riskCount,
      courierCounts,
      skuRows,
    };
  }

  async function renderSingleProcessedPage(outPdf, rec, loadedCache, fontBold, fontRegular, opts, stackNum, timeStamp) {
    const bytesKey = rec.fileName + ':' + rec.fileBytes.byteLength;
    let srcDoc = loadedCache.get(bytesKey);
    if (!srcDoc) {
      srcDoc = await PDFLib.PDFDocument.load(rec.fileBytes.slice(0));
      loadedCache.set(bytesKey, srcDoc);
    }
    const srcPage = srcDoc.getPage(rec.pageIndex);
    const { width, height } = srcPage.getSize();

    // Determine crop rectangle (custom box overrides auto-detect)
    const noInvoiceSheet = opts.pageSize === 'a4_6' || opts.pageSize === 'a4_8';
    const wantInvoice = opts.keepInvoice && !noInvoiceSheet;
    let rect = rec.customCrop
      ? rec.customCrop
      : (wantInvoice ? rec.info.cropRect : rec.info.labelOnlyRect);

    // Clamp safely
    const left = Math.max(0, Math.min(width - 10, rect.left));
    const right = Math.max(left + 10, Math.min(width, rect.right));
    const bottom = Math.max(0, Math.min(height - 10, rect.bottom));
    const top = Math.max(bottom + 10, Math.min(height, rect.top));

    const cropW = right - left;
    const cropH = top - bottom;

    // Optional compact invoice scaling applies only vertically to visual label height
    const invScale = (wantInvoice && rec.info.marketplace === 'meesho') ? (parseFloat(opts.invoiceScale) || 1) : 1;
    const drawCropH = cropH * invScale;
    const drawCropW = cropW * invScale;
    const innerPadX = (cropW - drawCropW) / 2;

    const isPlainPdfTool = ['merge', 'rearrange', 'crop'].includes(opts.toolMode);
    const skipDecorations = isPlainPdfTool || rec.info.isInvoiceCompanion;

    const boxLeft = Math.max(6, Math.min(rec.info.boxLeft || 13, 20));
    const boxRight = cropW - boxLeft;
    const boxWidth = boxRight - boxLeft;
    const margin = skipDecorations ? 0 : Math.max(8, Math.min(rec.info.margin || 12, 16));

    const table = (!skipDecorations && rec.info.products.length)
      ? measureCaptionTable(rec.info.products, fontBold, boxWidth, opts, timeStamp)
      : null;

    const qrCardH = (!skipDecorations && opts.showStoreQr) ? Math.max(46, Math.min(64, boxWidth * 0.115)) : 0;
    const qrGap = qrCardH > 0 ? 7 : 0;
    const msgText = (!skipDecorations && opts.showMessage)
      ? sanitizeText((opts.messageIcon ? opts.messageIcon + ' ' : '') + (opts.messageText || ''))
      : '';
    const topMsgH = msgText ? 22 : 0;

    const bottomStackH = (table ? table.totalH : 0) + (qrCardH > 0 ? qrGap + qrCardH : 0) + margin;
    const totalH = drawCropH + bottomStackH + topMsgH;

    const embedded = await outPdf.embedPage(srcPage, { left, bottom, right, top });
    const page = outPdf.addPage([cropW, totalH]);
    page.drawRectangle({ x: 0, y: 0, width: cropW, height: totalH, color: PDFLib.rgb(1, 1, 1) });

    page.drawPage(embedded, {
      x: innerPadX,
      y: bottomStackH,
      width: drawCropW,
      height: drawCropH,
    });

    if (msgText) {
      const mFont = opts.messageBold ? fontBold : fontRegular;
      let mSize = 11.5;
      while (mFont.widthOfTextAtSize(msgText, mSize) > cropW - 28 && mSize > 7) mSize -= 0.5;
      const mW = mFont.widthOfTextAtSize(msgText, mSize);
      page.drawText(msgText, {
        x: (cropW - mW) / 2,
        y: totalH - 16,
        size: mSize,
        font: mFont,
        color: PDFLib.rgb(0, 0, 0),
      });
    }

    if (table) {
      const tableBottomY = margin + (qrCardH > 0 ? qrCardH + qrGap : 0);
      drawCaptionTable(page, table, fontBold, fontRegular, boxLeft, boxRight, tableBottomY);
    }

    if (qrCardH > 0) {
      drawStoreQrCard(
        page, fontBold, fontRegular, boxLeft, boxRight, margin, qrCardH,
        opts.storeName, opts.storeQrUrl, opts.storeQrCta
      );
    }

    if (!skipDecorations && opts.showPageNumber) {
      const numStr = `#${stackNum}`;
      page.drawRectangle({ x: cropW - 38, y: totalH - 19, width: 32, height: 15, color: PDFLib.rgb(0, 0, 0) });
      const nw = fontBold.widthOfTextAtSize(numStr, 9);
      page.drawText(numStr, {
        x: cropW - 22 - nw / 2,
        y: totalH - 14.5,
        size: 9,
        font: fontBold,
        color: PDFLib.rgb(1, 1, 1),
      });
    }

    if (rec.rotation) {
      page.setRotation(PDFLib.degrees(((rec.rotation % 360) + 360) % 360));
    }
    return page;
  }

  function addSummaryPage(pdf, summary, fontBold, fontRegular, timeStamp) {
    const W = 595, H = 842;
    const p = pdf.addPage([W, H]);
    const black = PDFLib.rgb(0, 0, 0);
    const muted = PDFLib.rgb(0.35, 0.38, 0.42);
    const light = PDFLib.rgb(0.95, 0.96, 0.97);

    let y = H - 48;
    p.drawText('DISPATCH SUMMARY', { x: 36, y, size: 20, font: fontBold, color: black });
    p.drawText(`Generated: ${timeStamp}`, { x: W - 190, y: y + 4, size: 10, font: fontRegular, color: muted });
    y -= 28;
    p.drawRectangle({ x: 36, y: y - 42, width: W - 72, height: 50, color: light, borderColor: black, borderWidth: 1 });
    const stats = [
      ['Total Labels', String(summary.totalLabels)],
      ['Total Qty', String(summary.totalQty)],
      ['COD', String(summary.codCount)],
      ['Prepaid', String(summary.prepaidCount)],
      ['Held / Alerts', `${summary.heldCount} / ${summary.riskCount}`],
    ];
    stats.forEach(([lbl, val], i) => {
      const sx = 50 + i * 104;
      p.drawText(lbl, { x: sx, y: y - 12, size: 9, font: fontRegular, color: muted });
      p.drawText(val, { x: sx, y: y - 32, size: 16, font: fontBold, color: black });
    });

    y -= 70;
    p.drawText('Courier Breakdown', { x: 36, y, size: 12, font: fontBold, color: black });
    y -= 18;
    for (const [c, cnt] of Object.entries(summary.courierCounts)) {
      p.drawText(`${c}: ${cnt}`, { x: 46, y, size: 10.5, font: fontRegular, color: black });
      y -= 15;
    }

    y -= 16;
    p.drawText('SKU Picking Totals', { x: 36, y, size: 12, font: fontBold, color: black });
    y -= 20;
    p.drawRectangle({ x: 36, y: y - 4, width: W - 72, height: 18, color: light });
    p.drawText('SKU', { x: 44, y: y + 1, size: 9.5, font: fontBold, color: black });
    p.drawText('Size', { x: 390, y: y + 1, size: 9.5, font: fontBold, color: black });
    p.drawText('Total QT', { x: 495, y: y + 1, size: 9.5, font: fontBold, color: black });
    y -= 18;

    let curPage = p;
    for (const row of summary.skuRows) {
      if (y < 48) {
        curPage = pdf.addPage([W, H]);
        y = H - 48;
      }
      const skuShort = sanitizeText(row.sku).slice(0, 56);
      curPage.drawText(skuShort, { x: 44, y, size: 9.5, font: fontRegular, color: black });
      curPage.drawText(sanitizeText(row.size), { x: 390, y, size: 9.5, font: fontRegular, color: black });
      curPage.drawText(String(row.qty), { x: 505, y, size: 10, font: fontBold, color: black });
      y -= 16;
    }
  }

  async function buildPdf(records, opts, includeHeld = false, onProgress) {
    const timeStamp = formatNowStamp();
    const activeRecords = includeHeld ? records : records.filter(r => !r.held);
    const workPdf = await PDFLib.PDFDocument.create();
    const fontBold = await workPdf.embedFont(PDFLib.StandardFonts.HelveticaBold);
    const fontRegular = await workPdf.embedFont(PDFLib.StandardFonts.Helvetica);
    const loadedCache = new Map();

    for (let i = 0; i < activeRecords.length; i++) {
      await renderSingleProcessedPage(workPdf, activeRecords[i], loadedCache, fontBold, fontRegular, opts, i + 1, timeStamp);
      if (onProgress) onProgress((i + 1) / Math.max(1, activeRecords.length));
    }

    const workBytes = await workPdf.save();

    // Imposition: thermal rolls or A4 N-up sheets
    const needsImpose = ['4x6', '4x4', '3x5', 'a4_4', 'a4_6', 'a4_8'].includes(opts.pageSize);
    let finalPdf;

    if (needsImpose && activeRecords.length > 0) {
      finalPdf = await PDFLib.PDFDocument.create();
      const loadedWork = await PDFLib.PDFDocument.load(workBytes);
      const count = loadedWork.getPageCount();

      if (opts.includeSummary) {
        const fb = await finalPdf.embedFont(PDFLib.StandardFonts.HelveticaBold);
        const fr = await finalPdf.embedFont(PDFLib.StandardFonts.Helvetica);
        addSummaryPage(finalPdf, computeSummary(records, opts.skuGroupsText), fb, fr, timeStamp);
      }

      if (opts.pageSize === '4x6' || opts.pageSize === '4x4' || opts.pageSize === '3x5') {
        const dims = { '4x6': [288, 432], '4x4': [288, 288], '3x5': [216, 360] }[opts.pageSize];
        const pad = 6;
        for (let i = 0; i < count; i++) {
          const wp = loadedWork.getPage(i);
          const ws = wp.getSize();
          const emb = await finalPdf.embedPage(wp);
          const scale = Math.min((dims[0] - pad * 2) / ws.width, (dims[1] - pad * 2) / ws.height);
          const dw = ws.width * scale, dh = ws.height * scale;
          const outP = finalPdf.addPage(dims);
          outP.drawPage(emb, { x: (dims[0] - dw) / 2, y: (dims[1] - dh) / 2, width: dw, height: dh });
        }
      } else {
        // A4 sheets: 4 (2x2), 6 (2x3), 8 (2x4)
        const gridMap = { a4_4: [2, 2], a4_6: [2, 3], a4_8: [2, 4] };
        const [cols, rows] = gridMap[opts.pageSize];
        const perSheet = cols * rows;
        const W = 595, H = 842, pad = 12, gap = 8;
        const cellW = (W - pad * 2 - gap * (cols - 1)) / cols;
        const cellH = (H - pad * 2 - gap * (rows - 1)) / rows;

        for (let i = 0; i < count; i += perSheet) {
          const sheet = finalPdf.addPage([W, H]);
          for (let j = 0; j < perSheet && i + j < count; j++) {
            const wp = loadedWork.getPage(i + j);
            const ws = wp.getSize();
            const emb = await finalPdf.embedPage(wp);
            const c = j % cols;
            const r = Math.floor(j / cols);
            const x0 = pad + c * (cellW + gap);
            const y0 = H - pad - (r + 1) * cellH - r * gap;
            const scale = Math.min(cellW / ws.width, cellH / ws.height);
            const dw = ws.width * scale, dh = ws.height * scale;
            sheet.drawPage(emb, { x: x0 + (cellW - dw) / 2, y: y0 + (cellH - dh) / 2, width: dw, height: dh });
          }
        }
      }
      return await finalPdf.save();
    }

    if (opts.includeSummary) {
      finalPdf = await PDFLib.PDFDocument.create();
      const fb = await finalPdf.embedFont(PDFLib.StandardFonts.HelveticaBold);
      const fr = await finalPdf.embedFont(PDFLib.StandardFonts.Helvetica);
      addSummaryPage(finalPdf, computeSummary(records, opts.skuGroupsText), fb, fr, timeStamp);
      const loadedWork = await PDFLib.PDFDocument.load(workBytes);
      const copied = await finalPdf.copyPages(loadedWork, loadedWork.getPageIndices());
      copied.forEach(cp => finalPdf.addPage(cp));
      return await finalPdf.save();
    }

    return workBytes;
  }

  return {
    ingestFiles,
    sortRecords,
    computeSummary,
    buildPdf,
  };
})();
