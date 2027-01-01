/* CropMate v4.0 App Controller — 100% English, Direct Print, Marketplace Logos */
(() => {
  if (location.protocol === 'http:' || location.protocol === 'https:') {
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
  }

  const TOOL_META = {
    meesho:    { title: 'Meesho Label Cropper',   sub: 'Auto-crop under Total · bold SKU, Size, QT & Time',               prefix: 'Meesho',    hint: 'Removes disclaimers and blank margins, preserves the invoice total, and adds a large bold SKU, Size, QT, and Time caption.' },
    flipkart:  { title: 'Flipkart Label Cropper', sub: 'E-Kart vertical and horizontal trim · SKU ID and Qty caption',     prefix: 'Flipkart',  hint: 'Detects E-Kart label boundaries, trims margins sideways and downwards, and extracts SKU ID and quantity.' },
    amazon:    { title: 'Amazon Label Cropper',   sub: 'Label and invoice pairing · Order ID, ASIN and SKU caption',       prefix: 'Amazon',    hint: 'Pairs Amazon label and Tax Invoice pages in either order, extracts SKU/ASIN, and stamps large bold SKU and QT.' },
    snapdeal:  { title: 'Snapdeal Label Cropper', sub: 'Side-by-side vertical split or stacked portrait crop',             prefix: 'Snapdeal',  hint: 'Separates Snapdeal labels from invoices automatically and extracts SKU details before trimming.' },
    ajio:      { title: 'AJIO Label Match',       sub: 'Pairs 4x6 labels with A4 invoices using AWB or order numbers',     prefix: 'AJIO',      hint: 'Drop 4x6 labels and A4 invoices together to match orders automatically and stamp big bold SKU and QT.' },
    merge:     { title: 'Merge PDF',              sub: 'Combine multiple PDF documents into one clean file',               prefix: 'Merged',    hint: 'Select as many PDFs as needed, drag pages to reorder, and download or print as one document.' },
    rearrange: { title: 'Rearrange PDF Pages',    sub: 'Reorder, rotate 90 degrees, duplicate, or delete individual pages', prefix: 'Rearranged', hint: 'Organize pages directly inside the preview grid with drag-and-drop and quick actions.' },
    crop:      { title: 'Manual Crop PDF',        sub: 'Draw an exact crop rectangle for one page or all pages',           prefix: 'Cropped',   hint: 'Drop any PDF, click Crop Box, draw the region to keep, and apply to one or all pages.' },
  };

  const STORAGE_KEY = 'cropmate_settings_v4';

  const DEFAULT_OPTS = {
    toolMode: 'meesho',
    sortEnabled: true,
    sortBy: 'courier_sku',
    sizeOrder: 'small_first',
    skuGroupsText: '',
    showCaption: true,
    capSku: true,
    capSize: true,
    capQty: true,
    capColor: false,
    capTime: true,
    captionPct: 300,
    amazonInsideCaption: false,
    showMessage: false,
    messageText: 'Thank you for shopping with us!',
    messageIcon: '',
    messageBold: true,
    showPageNumber: false,
    showStoreQr: false,
    storeName: 'Your Store',
    storeQrUrl: 'https://www.meesho.com',
    storeQrCta: 'Follow our page',
    accountQrMapText: '',
    keepInvoice: true,
    invoiceScale: '1',
    pageSize: 'crop',
    fakeOrderDetect: true,
    includeSummary: false,
    autoDownload: false,
    theme: 'light',
  };

  let opts = loadSettings();
  let records = [];
  let selectedIds = new Set();
  let lastNaturalBytes = null;
  let currentZoomIdx = 0;
  let cropTargetIdx = 0;
  let cropDrawer = null;
  let activePrintUrl = null;
  let opSeq = 0;
  let liveWebVersion = '4.8';
  let liveChangelogData = null;

  const $ = id => document.getElementById(id);

  function loadSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || localStorage.getItem('labelcroppro_studio_settings_v1') || '{}');
      const merged = { ...DEFAULT_OPTS, ...saved };
      if (merged.storeName === 'MONDAL__STORE') merged.storeName = 'Your Store';
      // Always start in marketplace crop mode so users never get stuck on Merge / Rearrange / Manual Crop without SKU captions
      if (['merge', 'rearrange', 'crop'].includes(merged.toolMode)) {
        merged.toolMode = 'meesho';
      }
      const pct = Number(merged.captionPct);
      merged.captionPct = Number.isFinite(pct) && pct >= 100 && pct <= 350 ? pct : DEFAULT_OPTS.captionPct;
      merged.messageIcon = '';
      return merged;
    } catch {
      return { ...DEFAULT_OPTS };
    }
  }

  function saveSettings() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(opts)); } catch {}
  }

  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2800);
  }

  function setStatus(msg) { $('statusLine').textContent = msg; }

  function setProgress(pct) {
    const wrap = $('progressWrap');
    const bar = $('progressBar');
    if (pct === null) {
      wrap.style.display = 'none';
      bar.style.width = '0%';
      return;
    }
    wrap.style.display = 'block';
    bar.style.width = `${Math.max(4, Math.min(100, Math.round(pct * 100)))}%`;
  }

  function renderVersionPill() {
    $('toolTitle').innerHTML = `CropMate <span class="ver-pill" id="versionPill" title="Click to see What's New &amp; Bug Fixes">v${escapeHtml(liveWebVersion)} · Open Source</span>`;
    const pill = $('versionPill');
    if (pill) pill.addEventListener('click', () => openChangelogModal());
  }

  function syncUiFromOpts() {
    document.documentElement.setAttribute('data-theme', opts.theme);
    document.body.setAttribute('data-market', opts.toolMode);
    $('themeBtn').textContent = opts.theme === 'dark' ? 'Light' : 'Dark';

    const meta = TOOL_META[opts.toolMode] || TOOL_META.meesho;
    renderVersionPill();
    $('toolSubtitle').textContent = `${meta.title} · ${meta.sub}`;
    $('sidebarHeading').textContent = `${opts.toolMode.charAt(0).toUpperCase() + opts.toolMode.slice(1)} settings`;
    $('dropHint').textContent = meta.hint;
    if (!$('filePrefix').dataset.touched) $('filePrefix').value = `CropMate_${meta.prefix}`;

    const plainBanner = $('plainToolBanner');
    if (plainBanner) {
      plainBanner.style.display = ['merge', 'rearrange', 'crop'].includes(opts.toolMode) ? 'flex' : 'none';
    }

    document.querySelectorAll('.tool-tab').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tool === opts.toolMode);
    });

    $('sortEnabled').checked = opts.sortEnabled;
    $('sortBy').value = opts.sortBy;
    $('sizeOrder').value = opts.sizeOrder;
    $('showCaption').checked = opts.showCaption;
    $('capSku').checked = opts.capSku;
    $('capSize').checked = opts.capSize;
    $('capQty').checked = opts.capQty;
    $('capColor').checked = opts.capColor;
    $('capTime').checked = opts.capTime;
    $('captionSize').value = String(opts.captionPct);
    $('captionSizeVal').textContent = `${opts.captionPct}%`;
    $('amazonInsideCaption').checked = Boolean(opts.amazonInsideCaption);
    $('showMessage').checked = opts.showMessage;
    $('messageText').value = opts.messageText;
    $('messageBold').checked = opts.messageBold;
    $('showPageNumber').checked = opts.showPageNumber;
    $('showStoreQr').checked = opts.showStoreQr;
    $('storeName').value = opts.storeName;
    $('storeQrUrl').value = opts.storeQrUrl;
    $('storeQrCta').value = opts.storeQrCta;
    $('accountQrMapText').value = opts.accountQrMapText || '';
    $('keepInvoice').checked = opts.keepInvoice;
    $('invoiceScale').value = String(opts.invoiceScale);
    $('pageSize').value = opts.pageSize;
    $('fakeOrderDetect').checked = opts.fakeOrderDetect;
    $('includeSummary').checked = opts.includeSummary;
    $('autoDownload').checked = opts.autoDownload;
    $('skuGroupsText').value = opts.skuGroupsText;

    $('qrMiniStore').textContent = opts.storeName || 'Your Store';
    $('qrMiniCta').textContent = opts.storeQrCta || 'Follow our page';
    window.LCPCaption.drawMiniQrCanvas($('qrMiniCanvas'), opts.storeQrUrl);

    const qrMapCount = window.LCPCaption.parseAccountQrMap(opts.accountQrMapText).length;
    $('accountQrHint').textContent = qrMapCount
      ? `${qrMapCount} account QR rule(s) active.`
      : 'One per line. Matches seller name on each label.';

    const groupCount = Object.keys(window.LCPDetect.parseSkuGroups(opts.skuGroupsText)).length;
    $('skuGroupsHint').textContent = groupCount
      ? `${groupCount} SKU alias(es) active.`
      : 'Group alternate SKUs together for sorting and picking totals.';
  }

  function readOptsFromUi() {
    opts.sortEnabled = $('sortEnabled').checked;
    opts.sortBy = $('sortBy').value;
    opts.sizeOrder = $('sizeOrder').value;
    opts.showCaption = $('showCaption').checked;
    opts.capSku = $('capSku').checked;
    opts.capSize = $('capSize').checked;
    opts.capQty = $('capQty').checked;
    opts.capColor = $('capColor').checked;
    opts.capTime = $('capTime').checked;
    opts.captionPct = Number($('captionSize').value) || 300;
    opts.amazonInsideCaption = $('amazonInsideCaption').checked;
    opts.showMessage = $('showMessage').checked;
    opts.messageText = $('messageText').value;
    opts.messageBold = $('messageBold').checked;
    opts.showPageNumber = $('showPageNumber').checked;
    opts.showStoreQr = $('showStoreQr').checked;
    opts.storeName = $('storeName').value;
    opts.storeQrUrl = $('storeQrUrl').value;
    opts.storeQrCta = $('storeQrCta').value;
    opts.accountQrMapText = $('accountQrMapText').value;
    opts.keepInvoice = $('keepInvoice').checked;
    opts.invoiceScale = $('invoiceScale').value;
    opts.pageSize = $('pageSize').value;
    opts.fakeOrderDetect = $('fakeOrderDetect').checked;
    opts.includeSummary = $('includeSummary').checked;
    opts.autoDownload = $('autoDownload').checked;
    saveSettings();
    syncUiFromOpts();
  }

  function updateStatsAndButtons() {
    const has = records.length > 0;
    ['addMoreBtn', 'manualCropOpenBtn', 'summaryModalBtn', 'printBtn', 'clearBtn', 'downloadBtn'].forEach(id => {
      $(id).disabled = !has;
    });
    const sum = window.LCPEngine.computeSummary(records, opts.skuGroupsText);
    const flagged = records.filter(r => !r.info.detected && !r.info.isInvoiceCompanion).length;

    $('statPages').textContent = `${records.length} label${records.length === 1 ? '' : 's'}`;
    $('statQty').style.display = sum.totalQty > 0 ? 'inline-flex' : 'none';
    $('statQty').textContent = `${sum.totalQty} total QT`;
    $('statFlagged').style.display = flagged > 0 ? 'inline-flex' : 'none';
    $('statFlagged').textContent = `${flagged} review`;
    $('statRisk').style.display = sum.riskCount > 0 ? 'inline-flex' : 'none';
    $('statRisk').textContent = `${sum.riskCount} repeat/COD alert`;

    const liveIds = new Set(records.map(r => r.id));
    selectedIds = new Set([...selectedIds].filter(id => liveIds.has(id)));
    updateSelectionButtons();

    $('gridSection').style.display = has ? 'block' : 'none';
  }

  function updateSelectionButtons() {
    const count = selectedIds.size;
    const dlSel = $('downloadSelectedBtn');
    const prSel = $('printSelectedBtn');
    const clrSel = $('clearSelectBtn');
    const allSel = $('selectAllBtn');
    dlSel.style.display = count > 0 ? 'inline-flex' : 'none';
    dlSel.textContent = `Download Selected (${count})`;
    prSel.style.display = count > 0 ? 'inline-flex' : 'none';
    prSel.lastChild.textContent = ` Print Selected (${count})`;
    clrSel.style.display = count > 0 ? 'inline-flex' : 'none';
    allSel.textContent = (records.length > 0 && count === records.length) ? 'All Selected' : 'Select All';
  }

  function bytesToBase64(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const chunk = 0x8000;
    let bin = '';
    for (let i = 0; i < u8.length; i += chunk) {
      bin += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function isAndroidNativeApp() {
    try { return Boolean(window.CropMateNative && window.CropMateNative.isNativeApp && window.CropMateNative.isNativeApp()); } catch { return false; }
  }

  function triggerBlobDownload(bytes, filename) {
    if (isAndroidNativeApp() && window.CropMateNative.saveBase64Pdf) {
      window.CropMateNative.saveBase64Pdf(bytesToBase64(bytes), filename);
      return;
    }
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  // Direct print inside a hidden iframe (avoids popup blockers); uses Android PrintManager inside APK
  function printPdfBytes(bytes, labelText) {
    if (isAndroidNativeApp() && window.CropMateNative.printBase64Pdf) {
      window.CropMateNative.printBase64Pdf(bytesToBase64(bytes), labelText);
      setStatus(`Opened Android print dialog for ${labelText}.`);
      return;
    }
    if (activePrintUrl) {
      try { URL.revokeObjectURL(activePrintUrl); } catch {}
    }
    const blob = new Blob([bytes], { type: 'application/pdf' });
    activePrintUrl = URL.createObjectURL(blob);

    const frame = $('printFrame');
    let printed = false;

    const fallbackOpen = () => {
      if (printed) return;
      const win = window.open(activePrintUrl, '_blank');
      if (!win) toast('Allow pop-ups to open the print preview tab.');
    };

    frame.onload = () => {
      try {
        setTimeout(() => {
          frame.contentWindow.focus();
          frame.contentWindow.print();
          printed = true;
          toast(`Print dialog opened for ${labelText}`);
        }, 250);
      } catch (err) {
        console.warn('Direct iframe print unavailable, using fallback:', err);
        fallbackOpen();
      }
    };

    frame.src = activePrintUrl;
    setStatus(`Sent ${labelText} to printer dialog.`);
  }

  function singleLabelFilename(rec, idx) {
    const skuClean = (rec.info.products[0]?.sku || `Label_${idx + 1}`)
      .replace(/[^A-Za-z0-9_\-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 42) || `Label_${idx + 1}`;
    return `CropMate_${idx + 1}_${skuClean}.pdf`;
  }

  async function exportSingleLabel(idx, action = 'download') {
    const rec = records[idx];
    if (!rec) return;
    setProgress(0.3);
    setStatus(`${action === 'print' ? 'Preparing print for' : 'Exporting'} label #${idx + 1}...`);
    try {
      const singleOpts = { ...opts, includeSummary: false };
      const bytes = await window.LCPEngine.buildPdf([rec], singleOpts, true);
      if (action === 'print') {
        printPdfBytes(bytes, `label #${idx + 1}`);
      } else {
        const fname = singleLabelFilename(rec, idx);
        triggerBlobDownload(bytes, fname);
        setStatus(`Downloaded single label: ${fname}`);
        toast(`Downloaded label #${idx + 1}`);
      }
      setProgress(null);
    } catch (err) {
      console.error(err);
      setProgress(null);
      setStatus('Export error: ' + err.message);
      toast('Export error: ' + err.message);
    }
  }

  async function exportSelectedLabels(action = 'download') {
    const chosen = records.filter(r => selectedIds.has(r.id));
    if (!chosen.length) {
      toast('Select at least one label checkbox first.');
      return;
    }
    setProgress(0.2);
    setStatus(`${action === 'print' ? 'Preparing print for' : 'Exporting'} ${chosen.length} selected label(s)...`);
    try {
      const bytes = await window.LCPEngine.buildPdf(chosen, opts, true, p => setProgress(0.2 + p * 0.78));
      if (action === 'print') {
        printPdfBytes(bytes, `${chosen.length} selected label(s)`);
      } else {
        const fname = `CropMate_Selected_${chosen.length}.pdf`;
        triggerBlobDownload(bytes, fname);
        setStatus(`Downloaded ${chosen.length} selected label(s): ${fname}`);
        toast(`Downloaded ${chosen.length} selected label(s)`);
      }
      setProgress(null);
    } catch (err) {
      console.error(err);
      setProgress(null);
      setStatus('Export error: ' + err.message);
      toast('Export error: ' + err.message);
    }
  }

  async function rebuildPreviewAndGrid() {
    if (!records.length) {
      updateStatsAndButtons();
      return;
    }
    setProgress(0.25);
    setStatus('Rendering updated preview...');
    try {
      const thumbOpts = { ...opts, pageSize: 'crop', includeSummary: false };
      lastNaturalBytes = await window.LCPEngine.buildPdf(records, thumbOpts, true, p => setProgress(0.25 + p * 0.5));

      await window.LCPGrid.renderGrid($('pageGrid'), records, lastNaturalBytes, selectedIds, {
        onReorder: async (from, to) => {
          const [moved] = records.splice(from, 1);
          records.splice(to, 0, moved);
          await rebuildPreviewAndGrid();
        },
        onRotate: async idx => {
          records[idx].rotation = (records[idx].rotation + 90) % 360;
          await rebuildPreviewAndGrid();
        },
        onCrop: idx => openCropModal(idx),
        onDownloadOne: idx => exportSingleLabel(idx, 'download'),
        onPrintOne: idx => exportSingleLabel(idx, 'print'),
        onToggleSelect: (id, checked) => {
          if (checked) selectedIds.add(id);
          else selectedIds.delete(id);
          updateSelectionButtons();
        },
        onDuplicate: async idx => {
          const copy = { ...records[idx], id: `dup_${Date.now()}_${Math.random().toString(36).slice(2, 5)}` };
          records.splice(idx + 1, 0, copy);
          await rebuildPreviewAndGrid();
        },
        onDelete: async idx => {
          selectedIds.delete(records[idx].id);
          records.splice(idx, 1);
          await rebuildPreviewAndGrid();
        },
        onZoom: idx => openZoomModal(idx),
      });

      updateStatsAndButtons();
      setProgress(null);
      const plainTool = ['merge', 'rearrange', 'crop'].includes(opts.toolMode);
      const capStatus = plainTool
        ? 'Caption table off in plain PDF tool'
        : (!opts.showCaption || (!opts.capSku && !opts.capSize && !opts.capQty && !opts.capColor && !opts.capTime))
          ? 'Caption table OFF (turn on in Settings)'
          : `${opts.captionPct}% bold SKU`;
      setStatus(`Ready! ${records.length} page(s) · ${opts.keepInvoice ? 'Tax Invoice kept' : 'Label only'} · ${capStatus} · Output: ${opts.pageSize}.`);
    } catch (err) {
      console.error(err);
      setProgress(null);
      setStatus('Error: ' + err.message);
      toast('Error processing PDF: ' + err.message);
    }
  }

  async function ingestSelectedFiles(fileList, append = false) {
    const valid = [];
    const skipped = [];
    for (const file of Array.from(fileList)) {
      try {
        const buf = await file.arrayBuffer();
        const hdr = new TextDecoder('latin1').decode(buf.slice(0, Math.min(1024, buf.byteLength)));
        if (hdr.includes('%PDF-')) {
          valid.push({ name: file.name, bytes: new Uint8Array(buf) });
        } else {
          skipped.push(file.name);
        }
      } catch (err) {
        console.warn('Could not read file:', file.name, err);
        skipped.push(file.name);
      }
    }
    if (!valid.length) {
      const msg = skipped.length
        ? `Invalid PDF file(s): ${skipped.join(', ')}. Please choose a valid PDF.`
        : 'Please choose valid PDF file(s).';
      setStatus(msg);
      toast(msg);
      return;
    }

    const mySeq = ++opSeq;
    setProgress(0.1);
    setStatus(`Reading ${valid.length} PDF file(s)...`);

    try {
      const incoming = await window.LCPEngine.ingestFiles(valid, opts.toolMode, opts, p => {
        if (mySeq === opSeq) setProgress(p);
      });
      if (mySeq !== opSeq) return;
      if (append && records.length) {
        const maxOrig = records.reduce((m, r) => Math.max(m, r.origIndex || 0), -1);
        incoming.forEach((r, idx) => { r.origIndex = maxOrig + 1 + idx; });
        records = records.concat(incoming);
      } else {
        records = incoming;
        selectedIds.clear();
      }

      const uniqueNames = [...new Set(records.map(r => r.fileName))];
      $('fileListLabel').textContent = uniqueNames.length > 1
        ? `${uniqueNames.length} PDFs loaded: ${uniqueNames.join(', ')}`
        : uniqueNames.join(', ');

      if (opts.fakeOrderDetect) {
        records.forEach(r => r.riskReason = '');
        window.LCPDetect.detectRepeatOrders(records);
      }
      window.LCPEngine.sortRecords(records, { ...opts, sortBy: opts.sortEnabled ? opts.sortBy : 'original' });
      await rebuildPreviewAndGrid();

      const autoDetected = incoming.find(r => r.info.autoSwitchedFrom);
      if (autoDetected) {
        toast(`Auto-detected ${autoDetected.info.marketplace.toUpperCase()} layout — cropped accurately`);
      } else {
        toast(append ? `Added ${incoming.length} page(s) — total ${records.length}` : `Loaded ${records.length} page(s)`);
      }

      if (opts.toolMode === 'crop' && records.length && !append) {
        openCropModal(0);
      }

      const flagged = records.filter(r => !r.info.detected && !r.info.isInvoiceCompanion).length;
      if (opts.autoDownload && flagged === 0 && records.length > 0) {
        await exportPdf('download');
      }
    } catch (err) {
      console.error(err);
      setProgress(null);
      setStatus('Error reading PDF: ' + err.message);
      toast('Error reading PDF: ' + err.message);
    }
  }

  function buildFileName() {
    const prefix = ($('filePrefix').value || opts.toolMode).replace(/[^A-Za-z0-9_\-]/g, '_') || 'CropMate';
    const d = new Date();
    const stamp = `${String(d.getDate()).padStart(2, '0')}${String(d.getMonth() + 1).padStart(2, '0')}${d.getFullYear()}_${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
    return `${prefix}_${stamp}.pdf`;
  }

  async function exportPdf(action = 'download') {
    if (!records.length) return;
    $('downloadBtn').disabled = true;
    $('printBtn').disabled = true;
    setProgress(0.2);
    setStatus(action === 'print' ? 'Preparing document for direct print...' : 'Building PDF...');
    try {
      const bytes = await window.LCPEngine.buildPdf(records, opts, false, p => setProgress(0.2 + p * 0.78));
      const activeCount = records.filter(r => !r.held).length;
      if (action === 'print') {
        printPdfBytes(bytes, `${activeCount} label(s)`);
      } else {
        const fname = buildFileName();
        triggerBlobDownload(bytes, fname);
        toast(`Downloaded ${fname}`);
        setStatus(`Done! Exported ${activeCount} label(s) (${opts.pageSize}).`);
      }
      setProgress(null);
    } catch (err) {
      console.error(err);
      setProgress(null);
      setStatus('Export error: ' + err.message);
      toast('Export error: ' + err.message);
    } finally {
      updateStatsAndButtons();
    }
  }

  function openModal(id) { $(id).classList.add('open'); }
  function closeModal(id) { $(id).classList.remove('open'); }

  async function openZoomModal(idx) {
    if (!lastNaturalBytes || idx < 0 || idx >= records.length) return;
    currentZoomIdx = idx;
    openModal('previewModal');
    const doc = await pdfjsLib.getDocument({ data: lastNaturalBytes.slice(0) }).promise;
    const pg = await doc.getPage(idx + 1);
    const vp = pg.getViewport({ scale: 1.35 });
    const canvas = $('previewModalCanvas');
    canvas.width = vp.width;
    canvas.height = vp.height;
    await pg.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
    const sku = records[idx].info.products.map(p => p.sku).join(' + ') || records[idx].fileName;
    $('previewModalTitle').textContent = `Page #${idx + 1} / ${records.length} — ${sku}`;
    $('prevModalBtn').disabled = idx <= 0;
    $('nextModalBtn').disabled = idx >= records.length - 1;
  }

  function openRiskModal() {
    const list = $('riskList');
    list.innerHTML = '';
    const flagged = records.map((r, i) => ({ r, i })).filter(x => x.r.riskReason);
    if (!flagged.length) {
      list.innerHTML = '<div class="empty-hint">No repeat or suspicious COD orders detected in this batch.</div>';
    } else {
      for (const { r, i } of flagged) {
        const item = document.createElement('div');
        item.className = 'risk-item';
        const left = document.createElement('div');
        const title = document.createElement('div');
        title.style.fontWeight = '700';
        title.style.fontSize = '0.86rem';
        title.textContent = `#${i + 1} · ${r.info.buyerName || 'Unknown buyer'} (${r.info.pin || '-'}) — ${r.info.products[0]?.sku || ''}`;
        const reason = document.createElement('div');
        reason.className = 'risk-reason';
        reason.textContent = r.riskReason;
        left.append(title, reason);

        const btn = document.createElement('button');
        btn.className = 'btn btn-sm ' + (r.held ? 'btn-danger' : 'btn-secondary');
        btn.textContent = r.held ? 'Held (Excluded)' : 'Hold Order';
        btn.addEventListener('click', async () => {
          r.held = !r.held;
          openRiskModal();
          await rebuildPreviewAndGrid();
        });
        item.append(left, btn);
        list.appendChild(item);
      }
    }
    openModal('riskModal');
  }

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function openSummaryModal() {
    const sum = window.LCPEngine.computeSummary(records, opts.skuGroupsText);
    const body = $('summaryModalBody');
    const couriersHtml = Object.entries(sum.courierCounts)
      .map(([k, v]) => `<span class="stat-chip">${escapeHtml(k)}: ${v}</span>`).join(' ');
    const rowsHtml = sum.skuRows.map(r =>
      `<tr><td style="padding:6px;border-bottom:1px solid var(--border);">${escapeHtml(r.sku)}</td>` +
      `<td style="padding:6px;border-bottom:1px solid var(--border);">${escapeHtml(r.size)}</td>` +
      `<td style="padding:6px;border-bottom:1px solid var(--border);font-weight:700;text-align:right;">${r.qty}</td></tr>`
    ).join('');

    body.innerHTML = `
      <div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.85rem;">
        <span class="stat-chip ok">Labels: ${sum.totalLabels}</span>
        <span class="stat-chip">Total QT: ${sum.totalQty}</span>
        <span class="stat-chip">COD: ${sum.codCount}</span>
        <span class="stat-chip">Prepaid: ${sum.prepaidCount}</span>
        <span class="stat-chip warn">Held: ${sum.heldCount}</span>
      </div>
      <div style="margin-bottom:0.85rem;"><strong style="font-size:0.84rem;">Couriers:</strong><div style="margin-top:0.35rem;display:flex;gap:0.4rem;flex-wrap:wrap;">${couriersHtml || '-'}</div></div>
      <strong style="font-size:0.84rem;">SKU Picking Totals</strong>
      <table style="width:100%;border-collapse:collapse;margin-top:0.35rem;font-size:0.82rem;">
        <thead><tr><th style="text-align:left;padding:6px;border-bottom:2px solid var(--border-strong);">SKU</th><th style="text-align:left;padding:6px;border-bottom:2px solid var(--border-strong);">Size</th><th style="text-align:right;padding:6px;border-bottom:2px solid var(--border-strong);">QT</th></tr></thead>
        <tbody>${rowsHtml || '<tr><td colspan="3" style="padding:10px;color:var(--muted);">No SKUs extracted.</td></tr>'}</tbody>
      </table>
    `;
    openModal('summaryModal');
  }

  async function openCropModal(idx) {
    if (!records[idx]) return;
    cropTargetIdx = idx;
    if (!cropDrawer) {
      cropDrawer = window.LCPGrid.setupCropDrawer($('cropStage'), $('cropCanvas'), $('cropRect'));
    }
    openModal('cropModal');
    await cropDrawer.loadPage(records[idx]);
  }

  function bindEvents() {
    $('filePrefix').addEventListener('input', () => { $('filePrefix').dataset.touched = '1'; });
    $('openAboutBtn').addEventListener('click', () => openModal('aboutModal'));

    const stage3d = $('dropVisualStage');
    const hero3d = $('heroPreview3d');
    if (stage3d && hero3d) {
      stage3d.addEventListener('mousemove', e => {
        const r = stage3d.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width - 0.5;
        const py = (e.clientY - r.top) / r.height - 0.5;
        hero3d.style.animation = 'none';
        hero3d.style.transform = `rotateX(${(-py * 15).toFixed(2)}deg) rotateY(${(px * 17).toFixed(2)}deg) translateY(-4px)`;
      });
      stage3d.addEventListener('mouseleave', () => {
        hero3d.style.transform = '';
        hero3d.style.animation = '';
      });
    }

    $('toggleSidebarBtn').addEventListener('click', () => {
      const ws = $('workspace');
      ws.classList.toggle('no-sidebar');
      $('toggleSidebarBtn').classList.toggle('active', !ws.classList.contains('no-sidebar'));
    });

    $('themeBtn').addEventListener('click', () => {
      opts.theme = opts.theme === 'dark' ? 'light' : 'dark';
      saveSettings();
      syncUiFromOpts();
    });

    $('switchToMeeshoBtn').addEventListener('click', () => {
      const mTab = document.querySelector('.tool-tab[data-tool="meesho"]');
      if (mTab) mTab.click();
    });

    document.querySelectorAll('.tool-tab').forEach(tab => {
      tab.addEventListener('click', async () => {
        const mySeq = ++opSeq;
        opts.toolMode = tab.dataset.tool;
        saveSettings();
        syncUiFromOpts();
        if (records.length) {
          const seenFiles = [];
          const seenKeys = new Set();
          records.forEach(r => {
            const k = r.fileName + ':' + r.fileBytes.byteLength;
            if (!seenKeys.has(k)) { seenKeys.add(k); seenFiles.push({ name: r.fileName, bytes: r.fileBytes }); }
          });
          selectedIds.clear();
          const reprocessed = await window.LCPEngine.ingestFiles(seenFiles, opts.toolMode, opts);
          if (mySeq !== opSeq) return;
          records = reprocessed;
          await rebuildPreviewAndGrid();
          toast(`Switched to ${opts.toolMode.toUpperCase()} — reprocessed ${records.length} page(s)`);
        }
      });
    });

    // Drop zone & file input (prevent click bubbling recursion)
    let appendMode = false;
    $('fileInput').addEventListener('click', e => e.stopPropagation());
    $('chooseFilesBtn').addEventListener('click', e => {
      e.stopPropagation();
      appendMode = false;
      $('fileInput').click();
    });
    $('dropZone').addEventListener('click', e => {
      if (e.target === $('fileInput') || e.target.closest('#chooseFilesBtn')) return;
      appendMode = records.length > 0;
      $('fileInput').click();
    });
    $('addMoreBtn').addEventListener('click', e => {
      e.stopPropagation();
      appendMode = true;
      $('fileInput').click();
    });
    $('fileInput').addEventListener('change', e => {
      const files = e.target.files ? Array.from(e.target.files) : [];
      const shouldAppend = appendMode;
      appendMode = false;
      e.target.value = '';
      if (files.length) ingestSelectedFiles(files, shouldAppend);
    });
    $('dropZone').addEventListener('dragover', e => { e.preventDefault(); $('dropZone').classList.add('dragover'); });
    $('dropZone').addEventListener('dragleave', () => $('dropZone').classList.remove('dragover'));
    $('dropZone').addEventListener('drop', e => {
      e.preventDefault();
      $('dropZone').classList.remove('dragover');
      if (e.dataTransfer.files.length) ingestSelectedFiles(e.dataTransfer.files, records.length > 0);
    });

    // Settings inputs
    let timer = null;
    const onSettingChange = () => {
      readOptsFromUi();
      clearTimeout(timer);
      if (records.length) {
        timer = setTimeout(async () => {
          if (opts.fakeOrderDetect) {
            records.forEach(r => r.riskReason = '');
            window.LCPDetect.detectRepeatOrders(records);
          } else {
            records.forEach(r => { r.riskReason = ''; r.held = false; });
          }
          window.LCPEngine.sortRecords(records, { ...opts, sortBy: opts.sortEnabled ? opts.sortBy : 'original' });
          await rebuildPreviewAndGrid();
        }, 200);
      }
    };

    [
      'sortEnabled', 'sortBy', 'sizeOrder', 'showCaption', 'capSku', 'capSize', 'capQty',
      'capColor', 'capTime', 'amazonInsideCaption', 'showMessage', 'messageBold', 'showPageNumber', 'showStoreQr',
      'keepInvoice', 'invoiceScale', 'pageSize', 'fakeOrderDetect', 'includeSummary', 'autoDownload',
    ].forEach(id => $(id).addEventListener('change', onSettingChange));

    ['captionSize', 'messageText', 'storeName', 'storeQrUrl', 'storeQrCta', 'accountQrMapText'].forEach(id => {
      $(id).addEventListener('input', () => {
        if (id === 'captionSize') $('captionSizeVal').textContent = `${$('captionSize').value}%`;
        onSettingChange();
      });
    });

    $('messagePreset').addEventListener('change', () => {
      const val = $('messagePreset').value;
      if (val !== 'custom') {
        $('messageText').value = val;
        onSettingChange();
      } else {
        $('messageText').focus();
      }
    });

    $('resetSettingsBtn').addEventListener('click', async () => {
      opts = { ...DEFAULT_OPTS, toolMode: opts.toolMode, theme: opts.theme };
      saveSettings();
      syncUiFromOpts();
      toast('Settings reset to defaults');
      if (records.length) await rebuildPreviewAndGrid();
    });

    // Actions
    $('reprocessBtn').addEventListener('click', rebuildPreviewAndGrid);
    $('downloadBtn').addEventListener('click', () => exportPdf('download'));
    $('printBtn').addEventListener('click', () => exportPdf('print'));
    $('downloadSelectedBtn').addEventListener('click', () => exportSelectedLabels('download'));
    $('printSelectedBtn').addEventListener('click', () => exportSelectedLabels('print'));
    $('selectAllBtn').addEventListener('click', () => {
      selectedIds = new Set(records.map(r => r.id));
      document.querySelectorAll('.page-select-cb').forEach(cb => { cb.checked = true; });
      document.querySelectorAll('.page-card').forEach(c => c.classList.add('selected'));
      updateSelectionButtons();
    });
    $('clearSelectBtn').addEventListener('click', () => {
      selectedIds.clear();
      document.querySelectorAll('.page-select-cb').forEach(cb => { cb.checked = false; });
      document.querySelectorAll('.page-card').forEach(c => c.classList.remove('selected'));
      updateSelectionButtons();
    });
    $('summaryModalBtn').addEventListener('click', openSummaryModal);
    $('statRisk').addEventListener('click', openRiskModal);
    $('manualCropOpenBtn').addEventListener('click', () => openCropModal(0));
    $('clearBtn').addEventListener('click', () => {
      opSeq++;
      records = [];
      selectedIds.clear();
      lastNaturalBytes = null;
      $('pageGrid').innerHTML = '';
      $('fileListLabel').textContent = '';
      updateStatsAndButtons();
      setStatus('Cleared. Drop new PDFs to begin.');
    });

    // Modals
    document.querySelectorAll('[data-close]').forEach(btn => {
      btn.addEventListener('click', () => closeModal(btn.dataset.close));
    });
    document.querySelectorAll('.modal-backdrop').forEach(bg => {
      bg.addEventListener('click', e => { if (e.target === bg) bg.classList.remove('open'); });
    });

    $('downloadThisBtn').addEventListener('click', () => exportSingleLabel(currentZoomIdx, 'download'));
    $('printThisBtn').addEventListener('click', () => exportSingleLabel(currentZoomIdx, 'print'));
    $('prevModalBtn').addEventListener('click', () => openZoomModal(currentZoomIdx - 1));
    $('nextModalBtn').addEventListener('click', () => openZoomModal(currentZoomIdx + 1));

    $('openSkuGroupsBtn').addEventListener('click', () => openModal('skuGroupsModal'));
    $('saveSkuGroupsBtn').addEventListener('click', async () => {
      opts.skuGroupsText = $('skuGroupsText').value;
      saveSettings();
      syncUiFromOpts();
      closeModal('skuGroupsModal');
      if (records.length) {
        window.LCPEngine.sortRecords(records, { ...opts, sortBy: opts.sortEnabled ? opts.sortBy : 'original' });
        await rebuildPreviewAndGrid();
      }
      toast('SKU groups saved');
    });

    $('clearCropBtn').addEventListener('click', async () => {
      if (cropDrawer) cropDrawer.clear();
      records[cropTargetIdx].customCrop = null;
      closeModal('cropModal');
      await rebuildPreviewAndGrid();
    });
    $('applyCropOneBtn').addEventListener('click', async () => {
      const rect = cropDrawer ? cropDrawer.getPdfCropRect() : null;
      if (!rect) { toast('Draw a rectangle on the page first.'); return; }
      records[cropTargetIdx].customCrop = rect;
      closeModal('cropModal');
      await rebuildPreviewAndGrid();
    });
    $('applyCropAllBtn').addEventListener('click', async () => {
      const rect = cropDrawer ? cropDrawer.getPdfCropRect() : null;
      if (!rect) { toast('Draw a rectangle on the page first.'); return; }
      records.forEach(r => { r.customCrop = { ...rect }; });
      closeModal('cropModal');
      await rebuildPreviewAndGrid();
      toast('Custom crop applied to all pages');
    });
  }

  syncUiFromOpts();
  bindEvents();
  updateStatsAndButtons();

  // Live version.json sync + What's New & What's Fixed changelog modal
  const SEEN_VERSION_KEY = 'cropmate_seen_web_version';
  let upgradePopupShown = false;

  function renderChangelogEntries(entries, limit) {
    const slice = Array.isArray(entries) ? (limit ? entries.slice(0, limit) : entries) : [];
    if (!slice.length) return '<div class="empty-hint">No release notes available yet.</div>';
    return slice.map((item, idx) => {
      const added = Array.isArray(item.added) ? item.added.filter(Boolean) : [];
      const fixed = Array.isArray(item.fixed) ? item.fixed.filter(Boolean) : [];
      const addedHtml = added.length
        ? `<div class="cl-group-title new">What's New</div><ul class="cl-ul">${added.map(t => `<li>${escapeHtml(t)}</li>`).join('')}</ul>`
        : '';
      const fixedHtml = fixed.length
        ? `<div class="cl-group-title fix">What's Fixed</div><ul class="cl-ul">${fixed.map(t => `<li>${escapeHtml(t)}</li>`).join('')}</ul>`
        : '';
      return `
        <div class="cl-entry${idx === 0 ? ' latest' : ''}">
          <div class="cl-head">
            <span class="cl-ver">Version ${escapeHtml(item.version || '')}${idx === 0 ? ' (Latest)' : ''}</span>
            <span class="cl-date">${escapeHtml(item.date || '')}</span>
          </div>
          ${addedHtml}
          ${fixedHtml}
        </div>
      `;
    }).join('');
  }

  function openChangelogModal() {
    if (liveChangelogData) {
      $('changelogModalTitle').textContent = `What's New & Fixed — CropMate v${liveWebVersion}`;
      $('changelogModalBody').innerHTML = renderChangelogEntries(liveChangelogData.changelog, 0);
    }
    openModal('changelogModal');
  }

  const openClFromAbout = $('openChangelogFromAboutBtn');
  if (openClFromAbout) {
    openClFromAbout.addEventListener('click', () => {
      closeModal('aboutModal');
      openChangelogModal();
    });
  }
  const clGotItBtn = $('changelogGotItBtn');
  if (clGotItBtn) {
    clGotItBtn.addEventListener('click', () => {
      try { localStorage.setItem(SEEN_VERSION_KEY, liveWebVersion); } catch {}
      closeModal('changelogModal');
    });
  }

  const SUPPORT_EMAIL = 'coktultulp2@gmail.com';
  function updateSupportMailtoLinks() {
    const subject = encodeURIComponent(`CropMate v${liveWebVersion} Feedback / Bug Report`);
    const body = encodeURIComponent(`App version: v${liveWebVersion}\nMarketplace / Tool: \nDevice / Browser: \n\nDescribe your feedback or bug:\n`);
    const href = `mailto:${SUPPORT_EMAIL}?subject=${subject}&body=${body}`;
    const aboutLink = $('aboutFeedbackMailBtn');
    if (aboutLink) aboutLink.setAttribute('href', href);
    const footerLink = $('footerFeedbackLink');
    if (footerLink) footerLink.setAttribute('href', href);
  }
  updateSupportMailtoLinks();

  const copyEmailBtn = $('copySupportEmailBtn');
  if (copyEmailBtn) {
    copyEmailBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(SUPPORT_EMAIL);
        toast(`Copied email: ${SUPPORT_EMAIL}`);
      } catch {
        const ta = document.createElement('textarea');
        ta.value = SUPPORT_EMAIL;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); toast(`Copied email: ${SUPPORT_EMAIL}`); } catch { toast(SUPPORT_EMAIL); }
        ta.remove();
      }
    });
  }

  const openDisclaimerBtn = $('openAboutDisclaimerBtn');
  if (openDisclaimerBtn) {
    openDisclaimerBtn.addEventListener('click', () => {
      openModal('aboutModal');
      const sec = $('aboutDisclaimerSection');
      if (sec) setTimeout(() => sec.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
    });
  }

  async function syncVersionManifest() {
    if (location.protocol !== 'https:' && location.protocol !== 'http:') return;
    try {
      const resp = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!resp.ok) return;
      const data = await resp.json();
      if (!data || !data.webVersion) return;

      liveChangelogData = data;
      liveWebVersion = String(data.webVersion);
      renderVersionPill();
      updateSupportMailtoLinks();

      const aboutVer = $('aboutVersionLine');
      if (aboutVer) aboutVer.textContent = `Open-Source Smart Shipping Label Studio · Version ${liveWebVersion}`;
      const apkVer = data.apkVersionName ? `v${data.apkVersionName} APK` : 'APK';
      const aboutAndroid = $('aboutAndroidMeta');
      if (aboutAndroid) aboutAndroid.textContent = `Same features · Native PDF save & print · Automatic update alerts (${apkVer})`;
      const popupApk = $('popupApkMeta');
      if (popupApk) popupApk.textContent = `${apkVer} · Free & Open Source · Auto-Updating`;
      const aboutPreview = $('aboutChangelogPreview');
      if (aboutPreview) aboutPreview.innerHTML = renderChangelogEntries(data.changelog, 1);
      const clBody = $('changelogModalBody');
      if (clBody) clBody.innerHTML = renderChangelogEntries(data.changelog, 0);

      let lastSeen = '';
      try { lastSeen = localStorage.getItem(SEEN_VERSION_KEY) || ''; } catch {}
      if (lastSeen && lastSeen !== liveWebVersion) {
        upgradePopupShown = true;
        closeModal('mobileAppModal');
        openChangelogModal();
      } else if (!lastSeen) {
        try { localStorage.setItem(SEEN_VERSION_KEY, liveWebVersion); } catch {}
      }
    } catch {}
  }

  // PWA install prompt & Mobile App download popup
  let deferredInstallPrompt = null;
  const installBtn = $('installAppBtn');
  const popupInstallBtn = $('popupInstallPwaBtn');
  const mobileAppBtn = $('openMobileAppBtn');
  const MOBILE_POPUP_KEY = 'cropmate_hide_mobile_popup_v1';

  if (isAndroidNativeApp()) {
    if (mobileAppBtn) mobileAppBtn.style.display = 'none';
  } else {
    if (mobileAppBtn) {
      mobileAppBtn.addEventListener('click', () => openModal('mobileAppModal'));
    }
    const dontShowBtn = $('dontShowMobileAppBtn');
    if (dontShowBtn) {
      dontShowBtn.addEventListener('click', () => {
        try { localStorage.setItem(MOBILE_POPUP_KEY, '1'); } catch {}
        closeModal('mobileAppModal');
        toast('Mobile app popup hidden. You can still use Android App in the header.');
      });
    }
    // Gentle popup for website visitors (desktop & mobile web), never shown inside APK or over What's New popup
    try {
      if (!localStorage.getItem(MOBILE_POPUP_KEY) && (location.protocol === 'https:' || location.protocol === 'http:')) {
        setTimeout(() => {
          if (!upgradePopupShown && !document.querySelector('.modal-backdrop.open')) {
            openModal('mobileAppModal');
          }
        }, 550);
      }
    } catch {}
  }

  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (installBtn && !isAndroidNativeApp()) installBtn.style.display = 'inline-flex';
    if (popupInstallBtn && !isAndroidNativeApp()) popupInstallBtn.style.display = 'inline-flex';
  });
  const handlePwaInstall = async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    try { await deferredInstallPrompt.userChoice; } catch {}
    deferredInstallPrompt = null;
    if (installBtn) installBtn.style.display = 'none';
    if (popupInstallBtn) popupInstallBtn.style.display = 'none';
    closeModal('mobileAppModal');
  };
  if (installBtn) installBtn.addEventListener('click', handlePwaInstall);
  if (popupInstallBtn) popupInstallBtn.addEventListener('click', handlePwaInstall);
  window.addEventListener('appinstalled', () => {
    if (installBtn) installBtn.style.display = 'none';
    if (popupInstallBtn) popupInstallBtn.style.display = 'none';
  });

  syncVersionManifest();

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.protocol === 'http:')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').then(reg => {
        try { reg.update(); } catch {}
      }).catch(() => {});
    });
  }
})();
