/* Interactive drag-and-drop thumbnail grid, selection checkboxes, single-label download & manual crop drawer */
window.LCPGrid = (() => {
  let dragIndex = -1;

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

      // Drag events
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

      // Thumbnail
      const thumb = document.createElement('div');
      thumb.className = 'page-thumb';
      thumb.title = 'Click to zoom preview';
      const canvas = document.createElement('canvas');
      thumb.appendChild(canvas);

      // Top-left checkbox + page number badge
      const topLeft = document.createElement('div');
      topLeft.className = 'page-top-left';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'page-select-cb';
      cb.title = 'Select this label for selective download';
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
        fl.textContent = 'CHECK';
        thumb.appendChild(fl);
      }

      thumb.addEventListener('click', () => callbacks.onZoom(i));
      card.appendChild(thumb);

      // Meta footer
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
      leftSpan.textContent = [rec.info.courier, rec.info.products[0]?.size].filter(Boolean).join(' · ') || `Page ${rec.pageIndex + 1}`;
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

      // 5 Action buttons: Rotate | Crop | Download Only This Label | Duplicate | Delete
      const tools = document.createElement('div');
      tools.className = 'page-tools';

      const rotBtn = document.createElement('button');
      rotBtn.title = 'Rotate 90°';
      rotBtn.textContent = '↻';
      rotBtn.addEventListener('click', e => { e.stopPropagation(); callbacks.onRotate(i); });

      const cropBtn = document.createElement('button');
      cropBtn.title = 'Manual Crop Box';
      cropBtn.textContent = '⊞';
      cropBtn.addEventListener('click', e => { e.stopPropagation(); callbacks.onCrop(i); });

      const dlBtn = document.createElement('button');
      dlBtn.className = 'dl-one';
      dlBtn.title = 'Download only this label (PDF)';
      dlBtn.textContent = '↓';
      dlBtn.addEventListener('click', e => { e.stopPropagation(); callbacks.onDownloadOne(i); });

      const dupBtn = document.createElement('button');
      dupBtn.title = 'Duplicate page';
      dupBtn.textContent = '⧉';
      dupBtn.addEventListener('click', e => { e.stopPropagation(); callbacks.onDuplicate(i); });

      const delBtn = document.createElement('button');
      delBtn.className = 'del';
      delBtn.title = 'Delete page';
      delBtn.textContent = '✕';
      delBtn.addEventListener('click', e => { e.stopPropagation(); callbacks.onDelete(i); });

      tools.append(rotBtn, cropBtn, dlBtn, dupBtn, delBtn);
      card.appendChild(tools);
      container.appendChild(card);

      // Render thumbnail asynchronously from preview PDF (1:1 with records)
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

  // Interactive manual crop rectangle drawer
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

    const onDown = e => {
      e.preventDefault();
      start = posInCanvas(e);
      currentRect = null;
      drawBox(null);
    };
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
