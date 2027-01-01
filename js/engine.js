/* Core PDF engine: multi-marketplace parsing, Amazon/AJIO pairing, sorting, captioning, QR, A4/thermal imposition & summary page */
window.LCPEngine = (() => {
  const {
    sanitizeText, getTextItems, detectPage, detectCourier,
    detectAccount, extractGenericProducts, extractAmazonProducts,
    extractAwbNumber, extractOrderOrAwbKeys, extractShipDate, extractRoutingCode,
    parseSkuGroups, resolveSkuGroup, naturalCompare, sizeRankOf,
    detectRepeatOrders,
  } = window.LCPDetect;

  const {
    formatNowStamp, measureCaptionTable, drawCaptionTable, drawStoreQrCard, resolveAccountQr,
  } = window.LCPCaption;

  // Browser-native client-side barcode fallback (zero external library, zero uploads)
  async function decodeBarcodesFromPage(jsPage) {
    if (typeof window.BarcodeDetector !== 'function') return [];
    try {
      const detector = new window.BarcodeDetector({ formats: ['code_128', 'code_39', 'qr_code', 'ean_13'] });
      const vp = jsPage.getViewport({ scale: 2 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(2000, Math.round(vp.width));
      canvas.height = Math.min(2600, Math.round(vp.height));
      await jsPage.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
      const hits = await detector.detect(canvas);
      return hits
        .map(h => String(h.rawValue || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase())
        .filter(v => v.length >= 8);
    } catch {
      return [];
    }
  }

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
        const joined = items.map(i => i.str).join(' ');
        const textLen = items.reduce((s, i) => s + i.str.length, 0);
        const hasTaxInvoice = /TAX\s+INVOICE|Bill\s+of\s+Supply|Cash\s+Memo/i.test(joined);
        let awb = extractAwbNumber(items);
        let keys = extractOrderOrAwbKeys(items);
        const shipDate = extractShipDate(items);
        const routingCode = extractRoutingCode(items);

        // If AJIO label has no text AWB, decode barcode directly in the browser
        if (toolMode === 'ajio' && !awb && !hasTaxInvoice) {
          const decoded = await decodeBarcodesFromPage(jsPage);
          if (decoded.length) {
            awb = decoded[0];
            keys = [...new Set([...keys, ...decoded])];
          }
        }

        rawPages.push({
          fileBytes: f.bytes,
          fileName: f.name,
          pageIndex: pIdx,
          width,
          height,
          items,
          joined,
          textLen,
          hasTaxInvoice,
          awb,
          keys,
          shipDate,
          routingCode,
        });

        if (onProgress) onProgress(((fIdx + (pIdx + 1) / pdfJsDoc.numPages) / totalFiles) * 0.65);
      }
    }

    let records = [];

    if (toolMode === 'amazon') {
      // Support both (Label -> Invoice) and (Invoice -> Label) and Order ID matching
      const used = new Set();
      const hasSharedKey = (a, b) => a.keys.some(k => b.keys.includes(k));

      for (let i = 0; i < rawPages.length; i++) {
        if (used.has(i)) continue;
        const cur = rawPages[i];
        const next = rawPages[i + 1];
        const curIsLabel = !cur.hasTaxInvoice && cur.textLen < 650;
        const nextIsInv = next && !used.has(i + 1) && next.hasTaxInvoice;
        const curIsInv = cur.hasTaxInvoice;
        const nextIsLabel = next && !used.has(i + 1) && !next.hasTaxInvoice && next.textLen < 650;

        let labelPage = null;
        let invPage = null;

        if (curIsLabel && nextIsInv) {
          labelPage = cur;
          invPage = next;
          used.add(i); used.add(i + 1);
        } else if (curIsInv && nextIsLabel && (hasSharedKey(cur, next) || rawPages.length === 2 || !rawPages[i - 1])) {
          invPage = cur;
          labelPage = next;
          used.add(i); used.add(i + 1);
        }

        if (labelPage && invPage) {
          const products = extractAmazonProducts(invPage.items);
          records.push(makeRecord(labelPage, {
            marketplace: 'amazon',
            detected: true,
            cropRect: { left: 0, right: labelPage.width, top: labelPage.height, bottom: 0 },
            labelOnlyRect: { left: 0, right: labelPage.width, top: labelPage.height, bottom: 0 },
            boxLeft: 14,
            boxRight: labelPage.width - 14,
            margin: 14,
            products,
            courier: 'Amazon',
            account: detectAccount(invPage.items),
            shipDate: labelPage.shipDate || invPage.shipDate || '',
            routingCode: labelPage.routingCode || invPage.routingCode || '',
            keys: [...new Set([...labelPage.keys, ...invPage.keys])],
            isCod: /COD|Pay on Delivery|Cash on Delivery/i.test(invPage.joined + ' ' + labelPage.joined),
            buyerName: '',
            buyerAddress: '',
            pin: '',
            phone: '',
          }, records.length));
          if (opts.keepInvoice) {
            records.push(makeRecord(invPage, {
              marketplace: 'amazon',
              detected: true,
              isInvoiceCompanion: true,
              cropRect: { left: 0, right: invPage.width, top: invPage.height, bottom: 0 },
              labelOnlyRect: { left: 0, right: invPage.width, top: invPage.height, bottom: 0 },
              boxLeft: 13,
              boxRight: invPage.width - 13,
              margin: 13,
              products: [],
              courier: '',
              account: '',
              keys: invPage.keys,
              isCod: false,
              buyerName: '',
              buyerAddress: '',
              pin: '',
              phone: '',
            }, records.length));
          }
        } else {
          used.add(i);
          const info = detectPage(cur.items, cur.width, cur.height, 'amazon');
          records.push(makeRecord(cur, info, records.length));
        }
      }
    } else if (toolMode === 'ajio') {
      // Classify 4x6/compact labels vs full A4 tax invoices
      const labels = rawPages.filter(p => (!p.hasTaxInvoice && p.height < 650) || (p.width < 430 && p.height < 620));
      const invoices = rawPages.filter(p => !labels.includes(p));

      if (labels.length && invoices.length) {
        const usedInv = new Set();
        labels.forEach((lbl, idx) => {
          let matchIdx = invoices.findIndex((inv, j) => !usedInv.has(j) && lbl.keys.some(k => inv.keys.includes(k)));
          if (matchIdx < 0 && lbl.awb) {
            matchIdx = invoices.findIndex((inv, j) => !usedInv.has(j) && inv.awb === lbl.awb);
          }
          if (matchIdx < 0 && labels.length === invoices.length && !usedInv.has(idx)) {
            matchIdx = idx; // clean sequential fallback when equal counts are supplied
          }
          const matchedInv = matchIdx >= 0 ? invoices[matchIdx] : null;
          if (matchIdx >= 0) usedInv.add(matchIdx);

          const products = matchedInv ? extractGenericProducts(matchedInv.items) : extractGenericProducts(lbl.items);
          records.push(makeRecord(lbl, {
            marketplace: 'ajio',
            detected: true,
            flaggedReason: matchedInv ? '' : 'No matching invoice AWB found',
            cropRect: { left: 0, right: lbl.width, top: lbl.height, bottom: 0 },
            labelOnlyRect: { left: 0, right: lbl.width, top: lbl.height, bottom: 0 },
            boxLeft: 8,
            boxRight: lbl.width - 8,
            margin: 8,
            products,
            courier: detectCourier(lbl.items),
            account: matchedInv ? detectAccount(matchedInv.items) : '',
            shipDate: lbl.shipDate || (matchedInv ? matchedInv.shipDate : '') || '',
            routingCode: lbl.routingCode || (matchedInv ? matchedInv.routingCode : '') || '',
            keys: lbl.keys,
            isCod: /COD|Cash on Delivery/i.test(lbl.joined),
            buyerName: '',
            buyerAddress: '',
            pin: '',
            phone: '',
          }, records.length));

          if (matchedInv && opts.keepInvoice) {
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
              keys: matchedInv.keys,
              isCod: false,
              buyerName: '',
              buyerAddress: '',
              pin: '',
              phone: '',
            }, records.length));
          }
        });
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
    // Track each companion invoice's parent label record so sorting never separates a label from its invoice
    const parentOf = new Map();
    for (let i = 0; i < records.length; i++) {
      if (records[i].info.isInvoiceCompanion && i > 0 && !records[i - 1].info.isInvoiceCompanion) {
        parentOf.set(records[i].id, records[i - 1]);
      }
    }
    const baseOf = r => parentOf.get(r.id) || r;
    const getSku = r => resolveSkuGroup(baseOf(r).info.products[0]?.sku || '', groupMap);
    const getColor = r => baseOf(r).info.products[0]?.color || '';
    const getSize = r => baseOf(r).info.products[0]?.size || '';
    const getCourier = r => baseOf(r).info.courier || '';
    const getAccount = r => baseOf(r).info.account || '';
    const getShipDate = r => baseOf(r).info.shipDate || '9999-99-99';
    const getRoute = r => baseOf(r).info.routingCode || 'ZZZ';
    const tie = (a, b) => {
      const ba = baseOf(a), bb = baseOf(b);
      if (ba.id === bb.id) return (a.info.isInvoiceCompanion ? 1 : 0) - (b.info.isInvoiceCompanion ? 1 : 0);
      return ba.origIndex - bb.origIndex;
    };

    records.sort((a, b) => {
      if (opts.sortBy === 'courier_sku') {
        return naturalCompare(getCourier(a), getCourier(b))
          || naturalCompare(getSku(a), getSku(b))
          || naturalCompare(getColor(a), getColor(b))
          || (sizeRankOf(getSize(a), opts.sizeOrder) - sizeRankOf(getSize(b), opts.sizeOrder))
          || tie(a, b);
      }
      if (opts.sortBy === 'courier_route') {
        return naturalCompare(getCourier(a), getCourier(b))
          || naturalCompare(getRoute(a), getRoute(b))
          || naturalCompare(getSku(a), getSku(b))
          || tie(a, b);
      }
      if (opts.sortBy === 'ship_date') {
        return getShipDate(a).localeCompare(getShipDate(b))
          || naturalCompare(getSku(a), getSku(b))
          || tie(a, b);
      }
      if (opts.sortBy === 'sku') {
        return naturalCompare(getSku(a), getSku(b))
          || (sizeRankOf(getSize(a), opts.sizeOrder) - sizeRankOf(getSize(b), opts.sizeOrder))
          || tie(a, b);
      }
      if (opts.sortBy === 'color') {
        return naturalCompare(getColor(a), getColor(b))
          || naturalCompare(getSku(a), getSku(b))
          || tie(a, b);
      }
      if (opts.sortBy === 'size') {
        const diff = opts.sizeOrder === 'alpha'
          ? naturalCompare(getSize(a), getSize(b))
          : (sizeRankOf(getSize(a), opts.sizeOrder) - sizeRankOf(getSize(b), opts.sizeOrder));
        return diff || naturalCompare(getSku(a), getSku(b)) || tie(a, b);
      }
      if (opts.sortBy === 'account') {
        return naturalCompare(getAccount(a), getAccount(b))
          || naturalCompare(getSku(a), getSku(b))
          || tie(a, b);
      }
      return tie(a, b);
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

    // Optional compact invoice scaling applies across all marketplaces when Tax Invoice is kept
    const invScale = wantInvoice ? (parseFloat(opts.invoiceScale) || 1) : 1;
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

    const placeInsideLabel = Boolean(table && opts.amazonInsideCaption && rec.info.marketplace === 'amazon' && !rec.customCrop);
    const qrCardH = (!skipDecorations && opts.showStoreQr) ? Math.max(46, Math.min(64, boxWidth * 0.115)) : 0;
    const qrGap = qrCardH > 0 ? 7 : 0;
    const msgText = (!skipDecorations && opts.showMessage)
      ? sanitizeText((opts.messageIcon ? opts.messageIcon + ' ' : '') + (opts.messageText || ''))
      : '';
    const topMsgH = msgText ? 22 : 0;

    const bottomStackH = (table && !placeInsideLabel ? table.totalH : 0) + (qrCardH > 0 ? qrGap + qrCardH : 0) + (placeInsideLabel && qrCardH === 0 ? 0 : margin);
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
      const tableBottomY = placeInsideLabel
        ? (bottomStackH + 6)
        : (margin + (qrCardH > 0 ? qrCardH + qrGap : 0));
      drawCaptionTable(page, table, fontBold, fontRegular, boxLeft, boxRight, tableBottomY);
    }

    if (qrCardH > 0) {
      const qrInfo = resolveAccountQr(rec.info.account, opts);
      drawStoreQrCard(
        page, fontBold, fontRegular, boxLeft, boxRight, margin, qrCardH,
        qrInfo.storeName, qrInfo.url, qrInfo.cta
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
