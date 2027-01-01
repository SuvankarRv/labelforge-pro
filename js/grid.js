/* Interactive drag-and-drop thumbnail grid with crisp SVG icons, single download & direct print */
window.LCPGrid = (() => {
  let dragIndex = -1;

  const ICONS = {
    rotate: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>',
    crop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/></svg>',
    download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
    print: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>',
    duplicate: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>',
  };

  async function renderGrid(container, records, previewPdfBytes, selectedIds, callbacks) {
    container.innerHTML = '';
    if (!records.length) return;

    const previewPdf = await pdfjsLib.getDocument({ data: previewPdfBytes.slice(0) }).promise;

    for (let i = 0; i < records.length; i++) {
      const rec = records[i];
      const isSelected = selectedIds && selectedIds.has(rec.id);
      const card = document.createElement('div');
      card.className = 'page-card' + (rec.held ? ' held' : '') + (isSelected ? ' selected' : '');
      card.draggable = true;
      card.dataset.index = String(i);

      card.addEventListener('dragstart', () => {
        dragIndex = i;
        card.classList.add('dragging');
      });
      card.addEventListener('dragend', () => {
        card.classList.remove('dragging');
        container.querySelectorAll('.drag-target').forEach(el => el.classList.remove('drag-target'));
      });
      card.addEventListener('dragover', e => {
        e.preventDefault();
        if (dragIndex !== i) card.classList.add('drag-target');
      });
      card.addEventListener('dragleave', () => card.classList.remove('drag-target'));
      card.addEventListener('drop', e => {
        e.preventDefault();
        card.classList.remove('drag-target');
        if (dragIndex >= 0 && dragIndex !== i) {
          callbacks.onReorder(dragIndex, i);
        }
        dragIndex = -1;
      });

      const thumb = document.createElement('div');
      thumb.className = 'page-thumb';
      thumb.title = 'Click to zoom preview';
      const canvas = document.createElement('canvas');
      thumb.appendChild(canvas);

      const topLeft = document.createElement('div');
      topLeft.className = 'page-top-left';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'page-select-cb';
      cb.title = 'Select this label';
      cb.checked = Boolean(isSelected);
      cb.addEventListener('click', e => e.stopPropagation());
      cb.addEventListener('change', e => {
        e.stopPropagation();
        card.classList.toggle('selected', cb.checked);
        if (callbacks.onToggleSelect) callbacks.onToggleSelect(rec.id, cb.checked);
      });

      const numBadge = document.createElement('span');
      numBadge.className = 'page-num-badge';
      numBadge.textContent = `#${i + 1}`;
      topLeft.append(cb, numBadge);
      thumb.appendChild(topLeft);

      if (rec.held) {
        const fl = document.createElement('span');
        fl.className = 'page-flag-badge';
        fl.textContent = 'HELD';
        thumb.appendChild(fl);
      } else if (rec.riskReason) {
        const fl = document.createElement('span');
        fl.className = 'page-flag-badge';
        fl.textContent = 'REPEAT';
        thumb.appendChild(fl);
      } else if (!rec.info.detected) {
        const fl = document.createElement('span');
        fl.className = 'page-flag-badge warn';
        fl.textContent = 'REVIEW';
        thumb.appendChild(fl);
      }

      thumb.addEventListener('click', () => callbacks.onZoom(i));
      card.appendChild(thumb);

      const meta = document.createElement('div');
      meta.className = 'page-meta';
      const skuTxt = rec.info.products.length
        ? rec.info.products.map(p => p.sku).join(' + ')
        : (rec.info.isInvoiceCompanion ? 'Tax Invoice' : rec.fileName);

      const skuDiv = document.createElement('div');
      skuDiv.className = 'page-sku';
      skuDiv.textContent = skuTxt;
      skuDiv.title = skuTxt;
      meta.appendChild(skuDiv);

      const infoRow = document.createElement('div');
      infoRow.className = 'page-info-row';
      const leftSpan = document.createElement('span');
      const mTag = rec.info.marketplace ? rec.info.marketplace.toUpperCase() : '';
      leftSpan.textContent = [rec.info.courier || mTag, rec.info.products[0]?.size].filter(Boolean).join(' · ') || `Page ${rec.pageIndex + 1}`;
      infoRow.appendChild(leftSpan);

      if (rec.info.products.length) {
        const qSum = rec.info.products.reduce((s, p) => s + (parseInt(p.qty, 10) || 0), 0);
        const qt = document.createElement('span');
        qt.className = 'qt-pill' + (qSum > 1 ? ' multi' : '');
        qt.textContent = `QT ${qSum}`;
        infoRow.appendChild(qt);
      }
      meta.appendChild(infoRow);
      card.appendChild(meta);

      // 6 crisp SVG icon actions: Rotate | Crop | Download | Print | Duplicate | Delete
      const tools = document.createElement('div');
      tools.className = 'page-tools';

      const makeBtn = (iconSvg, title, cls, handler) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = cls || '';
        b.title = title;
        b.setAttribute('aria-label', title);
        b.innerHTML = iconSvg;
        b.addEventListener('click', e => { e.stopPropagation(); handler(); });
        return b;
      };

      tools.append(
        makeBtn(ICONS.rotate, 'Rotate 90 degrees', '', () => callbacks.onRotate(i)),
        makeBtn(ICONS.crop, 'Custom crop box', '', () => callbacks.onCrop(i)),
        makeBtn(ICONS.download, 'Download this label', 'dl-one', () => callbacks.onDownloadOne(i)),
        makeBtn(ICONS.print, 'Print this label', 'pr-one', () => callbacks.onPrintOne(i)),
        makeBtn(ICONS.duplicate, 'Duplicate label', '', () => callbacks.onDuplicate(i)),
        makeBtn(ICONS.trash, 'Delete label', 'del', () => callbacks.onDelete(i)),
      );
      card.appendChild(tools);
      container.appendChild(card);

      if (i < previewPdf.numPages) {
        previewPdf.getPage(i + 1).then(pg => {
          const vp0 = pg.getViewport({ scale: 1 });
          const scale = Math.min(340 / vp0.width, 400 / vp0.height);
          const vp = pg.getViewport({ scale });
          canvas.width = vp.width;
          canvas.height = vp.height;
          return pg.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
        }).catch(() => {});
      }
    }
  }

  function setupCropDrawer(stage, canvas, rectEl) {
    let start = null;
    let currentRect = null;
    let pdfSize = { width: 595, height: 842 };
    let renderScale = 1;

    function posInCanvas(e) {
      const r = canvas.getBoundingClientRect();
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const clientY = e.touches ? e.touches[0].clientY : e.clientY;
      return {
        x: Math.max(0, Math.min(r.width, clientX - r.left)),
        y: Math.max(0, Math.min(r.height, clientY - r.top)),
        dispW: r.width,
        dispH: r.height,
      };
    }

    function drawBox(b) {
      if (!b || b.w < 6 || b.h < 6) {
        rectEl.style.display = 'none';
        return;
      }
      rectEl.style.display = 'block';
      rectEl.style.left = `${b.x}px`;
      rectEl.style.top = `${b.y}px`;
      rectEl.style.width = `${b.w}px`;
      rectEl.style.height = `${b.h}px`;
    }

    const onDown = e => { e.preventDefault(); start = posInCanvas(e); currentRect = null; drawBox(null); };
    const onMove = e => {
      if (!start) return;
      e.preventDefault();
      const p = posInCanvas(e);
      currentRect = {
        x: Math.min(start.x, p.x),
        y: Math.min(start.y, p.y),
        w: Math.abs(p.x - start.x),
        h: Math.abs(p.y - start.y),
        dispW: p.dispW,
        dispH: p.dispH,
      };
      drawBox(currentRect);
    };
    const onUp = () => { start = null; };

    stage.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    stage.addEventListener('touchstart', onDown, { passive: false });
    window.addEventListener('touchmove', onMove, { passive: false });
    window.addEventListener('touchend', onUp);

    async function loadPage(record) {
      const jsDoc = await pdfjsLib.getDocument({ data: record.fileBytes.slice(0) }).promise;
      const pg = await jsDoc.getPage(record.pageIndex + 1);
      const vp0 = pg.getViewport({ scale: 1 });
      pdfSize = { width: vp0.width, height: vp0.height };
      renderScale = Math.min(720 / vp0.width, 540 / vp0.height);
      const vp = pg.getViewport({ scale: renderScale });
      canvas.width = vp.width;
      canvas.height = vp.height;
      await pg.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
      currentRect = null;
      drawBox(null);
    }

    function getPdfCropRect() {
      if (!currentRect || currentRect.w < 10 || currentRect.h < 10) return null;
      const sx = pdfSize.width / currentRect.dispW;
      const sy = pdfSize.height / currentRect.dispH;
      const left = currentRect.x * sx;
      const right = (currentRect.x + currentRect.w) * sx;
      const top = pdfSize.height - (currentRect.y * sy);
      const bottom = pdfSize.height - ((currentRect.y + currentRect.h) * sy);
      return { left, bottom, right, top };
    }

    return { loadPage, getPdfCropRect, clear: () => { currentRect = null; drawBox(null); } };
  }

  return { renderGrid, setupCropDrawer };
})();
