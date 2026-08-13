/* ============================================================
   PIXEVRA — Professional Photo Editor
   Vanilla JavaScript engine. No dependencies.
   ============================================================ */
'use strict';

(() => {

  /* ============================================================
     1. DOM references
     ============================================================ */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const viewport = $('#viewport');
  const vctx = viewport.getContext('2d', { willReadFrequently: false });
  const viewportWrap = $('#viewport-wrap');
  const dropOverlay = $('#drop-overlay');
  const fileOpen = $('#file-open');
  const filePlace = $('#file-place');
  const modalRoot = $('#modal-root');
  const toastsRoot = $('#toasts');

  const layerList = $('#layer-list');
  const historyList = $('#history-list');
  const toolOptions = $('#tool-options');
  const layerOpacityInput = $('#layer-opacity');
  const layerOpacityVal = $('#layer-opacity-val');

  const adj = {
    brightness: $('#adj-brightness'),
    contrast: $('#adj-contrast'),
    saturation: $('#adj-saturation'),
    blur: $('#adj-blur'),
  };
  const adjVal = {
    brightness: $('#adj-brightness-val'),
    contrast: $('#adj-contrast-val'),
    saturation: $('#adj-saturation-val'),
    blur: $('#adj-blur-val'),
  };

  const statusTool = $('#status-tool');
  const statusCursor = $('#status-cursor');
  const statusInfo = $('#status-info');
  const zoomLevelBtn = $('#zoom-level');

  /* ============================================================
     2. State
     ============================================================ */
  const state = {
    project: null,          // { name, width, height }
    layers: [],             // [{ id, name, visible, opacity, adjust, base(canvas), _cacheVersion, _cacheCanvas }]
    activeIndex: -1,
    tool: 'move',
    foreground: '#8b5cf6',
    zoom: 1,
    panX: 0,
    panY: 0,
    brush: { size: 24, hardness: 80, opacity: 100 },
    eraser: { size: 40, hardness: 80, opacity: 100 },
    shape: { type: 'rect', fill: '#8b5cf6', fillOpacity: 100, stroke: '#ffffff', strokeWidth: 0 },
    text: { family: 'Arial', size: 48, color: '#ffffff', bold: false, italic: false },
    crop: null,             // { x, y, w, h } image coords
    selection: null,        // { x, y, w, h } image coords (Select All)
    grid: false,
    history: [],            // snapshots
    historyIndex: -1,
    clipboard: null,        // cloned layer canvas
    prevTool: null,         // for space-hand
    adjustDragging: false,
    opacityDragPending: false,
  };

  let layerCounter = 0;
  let compositeCache = null;      // flattened canvas of all visible layers
  let compositeDirty = true;
  let checkerPattern = null;
  let drag = null;                // active pointer drag { tool, ... }
  let strokeCanvas = null;        // brush stroke accumulation canvas
  let previewCanvas = null;       // shape preview canvas (image-sized)
  let lastPointer = { x: 0, y: 0 }; // last screen pointer pos (status bar / zoom)
  let spaceHand = false;

  /* ============================================================
     3. Utilities
     ============================================================ */
  function hasProject() { return state.project !== null; }

  function activeLayer() {
    if (!hasProject()) return null;
    return state.layers[state.activeIndex] || null;
  }

  function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }

  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function cloneCanvas(src) {
    const c = makeCanvas(src.width, src.height);
    c.getContext('2d').drawImage(src, 0, 0);
    return c;
  }

  function hexToRgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
    if (!m) return { r: 0, g: 0, b: 0 };
    const n = parseInt(m[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  function rgbToHex(r, g, b) {
    return '#' + [r, g, b].map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
  }

  function setRangeFill(input) {
    if (!input || input.type !== 'range') return;
    const min = parseFloat(input.min) || 0;
    const max = parseFloat(input.max) || 100;
    const v = parseFloat(input.value);
    const pct = max === min ? 50 : ((v - min) / (max - min)) * 100;
    input.style.setProperty('--fill', pct + '%');
  }

  /* ------------------------------ Toast ------------------------------ */
  function toast(msg, type = 'info') {
    const el = document.createElement('div');
    el.className = 'toast' + (type !== 'info' ? ' ' + type : '');
    el.textContent = msg;
    toastsRoot.appendChild(el);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 260);
    }, 2600);
  }

  /* ------------------------------ Modal ------------------------------ */
  function openModal({ title, bodyHTML, okText = 'OK', cancelText = 'Cancel', onOk, wide = false, closeable = true }) {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';

    const modal = document.createElement('div');
    modal.className = 'modal' + (wide ? ' wide' : '');

    const head = document.createElement('div');
    head.className = 'modal-header';
    head.innerHTML = `<span class="modal-title"></span>`;
    head.firstElementChild.textContent = title;
    if (closeable) {
      const closeBtn = document.createElement('button');
      closeBtn.className = 'modal-close';
      closeBtn.type = 'button';
      closeBtn.textContent = '✕';
      closeBtn.title = 'Cancel';
      closeBtn.addEventListener('click', () => overlay.remove());
      head.appendChild(closeBtn);
    }
    modal.appendChild(head);

    const body = document.createElement('div');
    body.className = 'modal-body';
    body.innerHTML = bodyHTML;
    modal.appendChild(body);

    const footer = document.createElement('div');
    footer.className = 'modal-footer';
    if (cancelText) {
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn';
      cancelBtn.textContent = cancelText;
      cancelBtn.addEventListener('click', () => overlay.remove());
      footer.appendChild(cancelBtn);
    }
    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.className = 'btn primary';
    okBtn.textContent = okText;
    okBtn.addEventListener('click', () => {
      overlay.remove();
      if (onOk) onOk(modal);
    });
    footer.appendChild(okBtn);
    modal.appendChild(footer);

    overlay.appendChild(modal);
    modalRoot.appendChild(overlay);
    overlay.addEventListener('pointerdown', (e) => {
      if (e.target === overlay) overlay.remove();
    });
    return { overlay, modal, body, okBtn };
  }

  /* ============================================================
     4. Layers
     ============================================================ */
  function createLayer(name, fill = null) {
    const c = makeCanvas(state.project.width, state.project.height);
    if (fill) {
      const ctx = c.getContext('2d');
      ctx.fillStyle = fill;
      ctx.fillRect(0, 0, c.width, c.height);
    }
    return {
      id: 'layer-' + (++layerCounter),
      name: name || 'Layer ' + (layerCounter),
      visible: true,
      opacity: 100,
      adjust: neutralAdjust(),
      base: c,
      _cacheVersion: 0,
      _cacheCanvas: null,
    };
  }

  function neutralAdjust() {
    return { brightness: 100, contrast: 100, saturation: 100, blur: 0 };
  }
  function isNeutralAdjust(a) {
    return a.brightness === 100 && a.contrast === 100 && a.saturation === 100 && a.blur === 0;
  }

  function bumpLayer(layer) {
    layer._cacheVersion++;
    compositeDirty = true;
  }

  /* Apply brightness / contrast / saturation / blur to the layer's base canvas,
     returning the adjusted canvas (cached). */
  function getAdjustedCanvas(layer) {
    if (layer._cacheCanvas && layer._cacheVersion === layer._cacheVer) return layer._cacheCanvas;
    const src = layer.base;
    if (isNeutralAdjust(layer.adjust)) {
      layer._cacheCanvas = src;
      layer._cacheVer = layer._cacheVersion;
      return src;
    }
    const c = makeCanvas(src.width, src.height);
    const ctx = c.getContext('2d');
    const img = ctx.getImageData(0, 0, c.width, c.height);
    const d = img.data;
    const a = layer.adjust;

    const b = a.brightness / 100;
    const co = a.contrast / 100;
    const sat = a.saturation / 100;

    if (b !== 1 || co !== 1 || sat !== 1) {
      for (let i = 0; i < d.length; i += 4) {
        let r = d[i], g = d[i + 1], bl = d[i + 2];
        if (b !== 1) { r *= b; g *= b; bl *= b; }
        if (co !== 1) {
          r = (r - 128) * co + 128;
          g = (g - 128) * co + 128;
          bl = (bl - 128) * co + 128;
        }
        if (sat !== 1) {
          const lum = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
          r = lum + (r - lum) * sat;
          g = lum + (g - lum) * sat;
          bl = lum + (bl - lum) * sat;
        }
        d[i] = clamp(r, 0, 255);
        d[i + 1] = clamp(g, 0, 255);
        d[i + 2] = clamp(bl, 0, 255);
      }
      ctx.putImageData(img, 0, 0);
    }

    if (a.blur > 0) boxBlur(c, a.blur);

    layer._cacheCanvas = c;
    layer._cacheVer = layer._cacheVersion;
    return c;
  }

  /* Separable box blur (3 passes approximates Gaussian). */
  function boxBlur(canvas, radius) {
    const ctx = canvas.getContext('2d');
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const w = img.width, h = img.height;
    const data = img.data;
    const r = Math.max(1, Math.round(radius));
    const tmp = new Uint8ClampedArray(data.length);

    const windowSize = 2 * r + 1;

    function horizontal(src, dst) {
      for (let y = 0; y < h; y++) {
        const row = y * w * 4;
        let sr = 0, sg = 0, sb = 0, sa = 0;
        const clampX = (x) => clamp(x, 0, w - 1);
        for (let x = -r; x <= r; x++) {
          const i = row + clampX(x) * 4;
          sr += src[i]; sg += src[i + 1]; sb += src[i + 2]; sa += src[i + 3];
        }
        for (let x = 0; x < w; x++) {
          const i = row + x * 4;
          dst[i] = sr / windowSize;
          dst[i + 1] = sg / windowSize;
          dst[i + 2] = sb / windowSize;
          dst[i + 3] = sa / windowSize;
          const add = row + clampX(x + r + 1) * 4;
          const rem = row + clampX(x - r) * 4;
          sr += src[add] - src[rem];
          sg += src[add + 1] - src[rem + 1];
          sb += src[add + 2] - src[rem + 2];
          sa += src[add + 3] - src[rem + 3];
        }
      }
    }

    function vertical(src, dst) {
      for (let x = 0; x < w; x++) {
        let sr = 0, sg = 0, sb = 0, sa = 0;
        const clampY = (y) => clamp(y, 0, h - 1);
        for (let y = -r; y <= r; y++) {
          const i = clampY(y) * w * 4 + x * 4;
          sr += src[i]; sg += src[i + 1]; sb += src[i + 2]; sa += src[i + 3];
        }
        for (let y = 0; y < h; y++) {
          const i = y * w * 4 + x * 4;
          dst[i] = sr / windowSize;
          dst[i + 1] = sg / windowSize;
          dst[i + 2] = sb / windowSize;
          dst[i + 3] = sa / windowSize;
          const add = clampY(y + r + 1) * w * 4 + x * 4;
          const rem = clampY(y - r) * w * 4 + x * 4;
          sr += src[add] - src[rem];
          sg += src[add + 1] - src[rem + 1];
          sb += src[add + 2] - src[rem + 2];
          sa += src[add + 3] - src[rem + 3];
        }
      }
    }

    let src = data, dst = tmp;
    for (let p = 0; p < 3; p++) {
      horizontal(src, dst); [src, dst] = [dst, src];
      vertical(src, dst); [src, dst] = [dst, src];
    }
    data.set(src);
    ctx.putImageData(img, 0, 0);
  }

  /* Flatten visible layers into a single canvas (used for export & sampling). */
  function getComposite() {
    if (!hasProject()) return null;
    if (!compositeDirty && compositeCache) return compositeCache;
    if (!compositeCache) compositeCache = makeCanvas(state.project.width, state.project.height);
    const ctx = compositeCache.getContext('2d');
    ctx.clearRect(0, 0, compositeCache.width, compositeCache.height);
    for (const layer of state.layers) {
      if (!layer.visible) continue;
      ctx.globalAlpha = layer.opacity / 100;
      ctx.drawImage(getAdjustedCanvas(layer), 0, 0);
    }
    ctx.globalAlpha = 1;
    compositeDirty = false;
    return compositeCache;
  }

  /* ============================================================
     5. History (snapshot-based undo/redo)
     ============================================================ */
  const HISTORY_LIMIT = 40;

  function snapshotLayers() {
    return state.layers.map(l => ({
      id: l.id,
      name: l.name,
      visible: l.visible,
      opacity: l.opacity,
      adjust: { ...l.adjust },
      base: cloneCanvas(l.base),
    }));
  }

  function pushHistory(label) {
    if (!hasProject()) return;
    const snap = {
      label,
      project: { ...state.project },
      layers: snapshotLayers(),
      activeIndex: state.activeIndex,
    };
    state.history = state.history.slice(0, state.historyIndex + 1);
    state.history.push(snap);
    if (state.history.length > HISTORY_LIMIT) state.history.shift();
    state.historyIndex = state.history.length - 1;
    renderHistoryPanel();
  }

  function restoreSnapshot(snap) {
    state.project = { ...snap.project };
    state.activeIndex = typeof snap.activeIndex === 'number' ? clamp(snap.activeIndex, -1, snap.layers.length - 1) : -1;
    state.layers = snap.layers.map(l => ({
      id: l.id,
      name: l.name,
      visible: l.visible,
      opacity: l.opacity,
      adjust: { ...l.adjust },
      base: l.base, // already a fresh clone owned by the snapshot
      _cacheVersion: 0,
      _cacheCanvas: null,
    }));
    state.activeIndex = clamp(state.activeIndex, -1, state.layers.length - 1);
    state.crop = null;
    state.selection = null;
    compositeCache = null;
    compositeDirty = true;
    strokeCanvas = null;
    previewCanvas = null;
    fitIfNeeded();
    refreshAll();
  }

  function undo() {
    if (state.historyIndex <= 0) { toast('Nothing to undo'); return; }
    state.historyIndex--;
    restoreSnapshot(state.history[state.historyIndex]);
    renderHistoryPanel();
    toast('Undo: ' + state.history[state.historyIndex].label);
  }

  function redo() {
    if (state.historyIndex >= state.history.length - 1) { toast('Nothing to redo'); return; }
    state.historyIndex++;
    restoreSnapshot(state.history[state.historyIndex]);
    renderHistoryPanel();
    toast('Redo: ' + state.history[state.historyIndex].label);
  }

  function fitIfNeeded() {
    if (!hasProject()) return;
    if (state.history.length <= 1 && state.historyIndex <= 0) fitToWindow();
  }

  /* ============================================================
     6. Rendering
     ============================================================ */
  function checker() {
    if (checkerPattern) return checkerPattern;
    const c = makeCanvas(16, 16);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#232833';
    ctx.fillRect(0, 0, 16, 16);
    ctx.fillStyle = '#1a1f2a';
    ctx.fillRect(0, 0, 8, 8);
    ctx.fillRect(8, 8, 8, 8);
    checkerPattern = vctx.createPattern(c, 'repeat');
    return checkerPattern;
  }

  function render() {
    const dpr = window.devicePixelRatio || 1;
    const w = viewportWrap.clientWidth;
    const h = viewportWrap.clientHeight;
    if (viewport.width !== Math.round(w * dpr) || viewport.height !== Math.round(h * dpr)) {
      viewport.width = Math.round(w * dpr);
      viewport.height = Math.round(h * dpr);
    }
    vctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // background
    vctx.fillStyle = '#0a0d14';
    vctx.fillRect(0, 0, w, h);

    if (!hasProject()) {
      vctx.fillStyle = 'rgba(139,92,246,0.9)';
      vctx.font = '800 30px "Inter", system-ui, sans-serif';
      vctx.textAlign = 'center';
      vctx.textBaseline = 'middle';
      vctx.fillText('PIXEVRA', w / 2, h / 2 - 22);
      vctx.fillStyle = 'rgba(139,147,170,0.9)';
      vctx.font = '14px "Inter", system-ui, sans-serif';
      vctx.fillText('Open an image (Ctrl+O) or create a new project (Ctrl+N)', w / 2, h / 2 + 16);
      return;
    }

    vctx.save();
    vctx.translate(state.panX, state.panY);
    vctx.scale(state.zoom, state.zoom);
    vctx.imageSmoothingEnabled = state.zoom <= 1;

    // image bounds
    const iw = state.project.width, ih = state.project.height;

    // checkerboard behind the image
    vctx.save();
    vctx.beginPath();
    vctx.rect(0, 0, iw, ih);
    vctx.clip();
    vctx.fillStyle = checker();
    vctx.fillRect(0, 0, iw, ih);
    vctx.restore();

    // composite
    const comp = getComposite();
    if (comp) vctx.drawImage(comp, 0, 0);

    // stroke preview (brush / eraser)
    if (strokeCanvas) vctx.drawImage(strokeCanvas, 0, 0);

    // shape preview
    if (previewCanvas) vctx.drawImage(previewCanvas, 0, 0);

    // selection (Select All)
    if (state.selection) drawSelectionOverlay(vctx);

    // grid
    if (state.grid) {
      const step = 16 * state.zoom;
      if (step >= 8) {
        vctx.strokeStyle = 'rgba(120,140,200,0.22)';
        vctx.lineWidth = 1 / state.zoom;
        vctx.beginPath();
        for (let x = 0; x <= iw; x += 16) { vctx.moveTo(x, 0); vctx.lineTo(x, ih); }
        for (let y = 0; y <= ih; y += 16) { vctx.moveTo(0, y); vctx.lineTo(iw, y); }
        vctx.stroke();
      }
    }

    // image border + shadow
    vctx.strokeStyle = 'rgba(255,255,255,0.35)';
    vctx.lineWidth = 1 / state.zoom;
    vctx.strokeRect(0, 0, iw, ih);

    vctx.restore();

    // crop overlay (screen space)
    if (state.crop) drawCropOverlay(vctx, w, h);
  }

  function drawSelectionOverlay(ctx) {
    const s = state.selection;
    ctx.strokeStyle = 'rgba(34,211,238,0.9)';
    ctx.lineWidth = 1.4 / state.zoom;
    ctx.setLineDash([6 / state.zoom, 4 / state.zoom]);
    ctx.lineDashOffset = -((Date.now() / 90) % 10);
    ctx.strokeRect(s.x, s.y, s.w, s.h);
    ctx.setLineDash([]);
  }

  function drawCropOverlay(ctx, vw, vh) {
    const c = state.crop;
    const sx = c.x * state.zoom + state.panX;
    const sy = c.y * state.zoom + state.panY;
    const sw = c.w * state.zoom;
    const sh = c.h * state.zoom;

    // dim outside region
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(0, 0, vw, sy);
    ctx.fillRect(0, sy + sh, vw, vh - sy - sh);
    ctx.fillRect(0, sy, sx, sh);
    ctx.fillRect(sx + sw, sy, vw - sx - sw, sh);

    // border
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(sx, sy, sw, sh);

    // rule of thirds guides
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1;
    for (let i = 1; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(sx + sw * i / 3, sy); ctx.lineTo(sx + sw * i / 3, sy + sh);
      ctx.moveTo(sx, sy + sh * i / 3); ctx.lineTo(sx + sw, sy + sh * i / 3);
      ctx.stroke();
    }

    // handles
    const hd = 8;
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    const corners = [[sx, sy], [sx + sw, sy], [sx, sy + sh], [sx + sw, sy + sh]];
    for (const [hx, hy] of corners) {
      ctx.beginPath();
      ctx.rect(hx - hd / 2, hy - hd / 2, hd, hd);
      ctx.fill();
      ctx.stroke();
    }

    // size label
    const label = `${Math.round(c.w)} × ${Math.round(c.h)} px`;
    ctx.font = '12px "JetBrains Mono", Consolas, monospace';
    const tw = ctx.measureText(label).width;
    const lx = sx + sw / 2 - tw / 2;
    const ly = sy - 24;
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.fillRect(lx - 6, ly - 14, tw + 12, 20);
    ctx.fillStyle = '#fff';
    ctx.fillText(label, lx, ly);
  }

  /* ============================================================
     7. Zoom & pan
     ============================================================ */
  function zoomAt(cx, cy, factor) {
    if (!hasProject()) return;
    const z1 = clamp(state.zoom * factor, 0.02, 32);
    state.panX = cx - ((cx - state.panX) / state.zoom) * z1;
    state.panY = cy - ((cy - state.panY) / state.zoom) * z1;
    state.zoom = z1;
    render();
    updateZoomUI();
  }

  function zoomCenter(factor) {
    zoomAt(viewportWrap.clientWidth / 2, viewportWrap.clientHeight / 2, factor);
  }

  function fitToWindow() {
    if (!hasProject()) return;
    const pad = 48;
    const w = viewportWrap.clientWidth, h = viewportWrap.clientHeight;
    if (w <= 0 || h <= 0) return;
    state.zoom = clamp(Math.min((w - pad) / state.project.width, (h - pad) / state.project.height), 0.02, 8);
    state.panX = (w - state.project.width * state.zoom) / 2;
    state.panY = (h - state.project.height * state.zoom) / 2;
    render();
    updateZoomUI();
  }

  function setZoom100() {
    if (!hasProject()) return;
    state.zoom = 1;
    const w = viewportWrap.clientWidth, h = viewportWrap.clientHeight;
    state.panX = (w - state.project.width) / 2;
    state.panY = (h - state.project.height) / 2;
    render();
    updateZoomUI();
  }

  function updateZoomUI() {
    zoomLevelBtn.textContent = Math.round(state.zoom * 100) + '%';
  }

  /* ============================================================
     8. Tool management
     ============================================================ */
  const TOOL_LABELS = {
    move: 'Move',
    brush: 'Brush',
    eraser: 'Eraser',
    crop: 'Crop',
    text: 'Text',
    shape: 'Shape',
    eyedropper: 'Eyedropper',
    hand: 'Hand',
    zoom: 'Zoom',
  };

  function setTool(tool) {
    if (tool === state.tool && tool !== 'shape') return;
    // cancel a pending crop when switching tools
    if (tool !== 'crop' && state.crop) state.crop = null;
    state.tool = tool;
    $$('.tool-btn').forEach(b => b.classList.toggle('active', b.dataset.tool === tool));
    statusTool.textContent = TOOL_LABELS[tool];
    updateViewportCursor();
    renderToolOptions();
    render();
  }

  function updateViewportCursor() {
    viewport.classList.remove('cursor-move', 'cursor-hand', 'cursor-zoom', 'cursor-text', 'cursor-crop');
    if (state.tool === 'move' || state.tool === 'hand') viewport.classList.add('cursor-hand');
    else if (state.tool === 'zoom') viewport.classList.add('cursor-zoom');
    else if (state.tool === 'text') viewport.classList.add('cursor-text');
    else if (state.tool === 'crop') viewport.classList.add('cursor-crop');
  }

  /* ============================================================
     9. Panels
     ============================================================ */
  function refreshAll() {
    renderLayersPanel();
    renderHistoryPanel();
    renderToolOptions();
    updateAdjustUI();
    updateStatus();
    render();
  }

  function renderLayersPanel() {
    if (!layerList) return;
    layerList.innerHTML = '';
    const n = state.layers.length;
    // display top layer first (highest index at top of list)
    for (let i = n - 1; i >= 0; i--) {
      const layer = state.layers[i];
      const row = document.createElement('div');
      row.className = 'layer-row' + (i === state.activeIndex ? ' active' : '') + (layer.visible ? '' : ' hidden');
      row.dataset.index = i;

      const eye = document.createElement('button');
      eye.type = 'button';
      eye.className = 'eye-btn';
      eye.title = layer.visible ? 'Hide layer' : 'Show layer';
      eye.innerHTML = layer.visible
        ? '<svg viewBox="0 0 24 24"><path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="12" r="2.8" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>'
        : '<svg viewBox="0 0 24 24"><path d="M4 4l16 16M9.9 5.2C10.6 5.1 11.3 5 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4M6.6 6.6A17.6 17.6 0 0 0 2 12s3.5 7 10 7c1.9 0 3.5-.5 4.9-1.3" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
      eye.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleLayerVisibility(i);
      });
      row.appendChild(eye);

      const thumb = document.createElement('div');
      thumb.className = 'layer-thumb';
      const tc = makeCanvas(34, 34);
      const tctx = tc.getContext('2d');
      tctx.imageSmoothingEnabled = true;
      tctx.drawImage(getAdjustedCanvas(layer), 0, 0, 34, 34);
      thumb.appendChild(tc);
      row.appendChild(thumb);

      const meta = document.createElement('div');
      meta.className = 'layer-meta';
      const nameEl = document.createElement('div');
      nameEl.className = 'layer-name';
      nameEl.textContent = layer.name;
      nameEl.title = 'Double-click to rename';
      nameEl.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        renameLayer(i);
      });
      meta.appendChild(nameEl);
      const sub = document.createElement('div');
      sub.className = 'layer-sub';
      sub.textContent = layer.opacity + '%';
      meta.appendChild(sub);
      row.appendChild(meta);

      row.addEventListener('click', (e) => {
        if (e.target !== eye && !nameEl.contains(e.target)) selectLayer(i);
      });

      layerList.appendChild(row);
    }

    layerOpacityInput.disabled = !hasProject();
    layerOpacityInput.value = activeLayer() ? activeLayer().opacity : 100;
    layerOpacityVal.textContent = (activeLayer() ? activeLayer().opacity : 100) + '%';
  }

  function selectLayer(i) {
    if (!hasProject()) return;
    state.activeIndex = clamp(i, 0, state.layers.length - 1);
    renderLayersPanel();
    renderToolOptions();
    updateAdjustUI();
    render();
    updateStatus();
  }

  function toggleLayerVisibility(i) {
    if (!hasProject()) return;
    state.layers[i].visible = !state.layers[i].visible;
    compositeDirty = true;
    pushHistory('Layer visibility');
    renderLayersPanel();
    render();
  }

  function renameLayer(i) {
    const layer = state.layers[i];
    if (!layer) return;
    const name = prompt('Layer name:', layer.name);
    if (name && name.trim()) {
      layer.name = name.trim();
      pushHistory('Rename layer');
      renderLayersPanel();
    }
  }

  /* ------------------------------ History panel ------------------------------ */
  function renderHistoryPanel() {
    historyList.innerHTML = '';
    state.history.forEach((snap, i) => {
      const row = document.createElement('div');
      row.className = 'history-row' + (i === state.historyIndex ? ' current' : '') + (i > state.historyIndex ? ' future' : '');
      row.innerHTML = `<span class="h-dot"></span><span class="h-label"></span>`;
      row.querySelector('.h-label').textContent = snap.label;
      row.addEventListener('click', () => {
        state.historyIndex = i;
        restoreSnapshot(snap);
        renderHistoryPanel();
      });
      historyList.appendChild(row);
    });
  }

  /* ------------------------------ Properties panel ------------------------------ */
  function renderToolOptions() {
    if (!hasProject()) {
      toolOptions.innerHTML = `<div class="prop-note">Open an image or create a new project to start editing.</div>`;
      return;
    }
    const layer = activeLayer();
    const layerName = layer ? layer.name : '—';
    const html = [];
    html.push(`<div class="field-row" style="margin-bottom:10px"><label>Active layer</label><span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text)">${escapeHtml(layerName)}</span></div>`);

    switch (state.tool) {
      case 'brush': {
        const b = state.brush;
        html.push(`
          <div class="slider-row"><label>Size</label><input type="range" min="1" max="400" value="${b.size}" data-bind="size" data-tool="brush"><span class="slider-val">${b.size}px</span></div>
          <div class="slider-row"><label>Hardness</label><input type="range" min="0" max="100" value="${b.hardness}" data-bind="hardness" data-tool="brush"><span class="slider-val">${b.hardness}%</span></div>
          <div class="slider-row"><label>Opacity</label><input type="range" min="1" max="100" value="${b.opacity}" data-bind="opacity" data-tool="brush"><span class="slider-val">${b.opacity}%</span></div>
          <div class="field-row"><label>Color</label><input type="color" value="${state.foreground}" data-bind="color"></div>
          <div class="prop-note">Paint on the active layer. Hold <kbd>[</kbd> / <kbd>]</kbd> to resize the brush.</div>`);
        break;
      }
      case 'eraser': {
        const e = state.eraser;
        html.push(`
          <div class="slider-row"><label>Size</label><input type="range" min="1" max="400" value="${e.size}" data-bind="size" data-tool="eraser"><span class="slider-val">${e.size}px</span></div>
          <div class="slider-row"><label>Hardness</label><input type="range" min="0" max="100" value="${e.hardness}" data-bind="hardness" data-tool="eraser"><span class="slider-val">${e.hardness}%</span></div>
          <div class="slider-row"><label>Opacity</label><input type="range" min="1" max="100" value="${e.opacity}" data-bind="opacity" data-tool="eraser"><span class="slider-val">${e.opacity}%</span></div>
          <div class="prop-note">Erases to transparency on the active layer.</div>`);
        break;
      }
      case 'crop': {
        html.push(`
          <div class="prop-note">Drag on the canvas to select a crop region.<br>Press <kbd>Enter</kbd> to apply, <kbd>Esc</kbd> to cancel.</div>
          <div style="display:flex;gap:8px;margin-top:10px">
            <button class="btn primary" id="btn-apply-crop" style="flex:1" ${state.crop ? '' : 'disabled'}>Apply Crop</button>
            <button class="btn" id="btn-cancel-crop" style="flex:1" ${state.crop ? '' : 'disabled'}>Cancel</button>
          </div>`);
        break;
      }
      case 'text': {
        const t = state.text;
        html.push(`
          <div class="prop-note">Click on the canvas to place text, then style it in the dialog.</div>
          <div class="field-row" style="margin-top:10px"><label>Font</label><select data-bind="family" data-tool="text">
            ${['Arial', 'Helvetica', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Georgia', 'Times New Roman', 'Courier New', 'Impact'].map(f =>
              `<option value="${f}" ${t.family === f ? 'selected' : ''}>${f}</option>`).join('')}
          </select></div>
          <div class="slider-row"><label>Size</label><input type="range" min="8" max="300" value="${t.size}" data-bind="size" data-tool="text"><span class="slider-val">${t.size}px</span></div>
          <div class="field-row"><label>Color</label><input type="color" value="${t.color}" data-bind="color" data-tool="text"></div>
          <div class="check-row"><input type="checkbox" data-bind="bold" data-tool="text" ${t.bold ? 'checked' : ''}><span>Bold</span></div>
          <div class="check-row"><input type="checkbox" data-bind="italic" data-tool="text" ${t.italic ? 'checked' : ''}><span>Italic</span></div>`);
        break;
      }
      case 'shape': {
        const s = state.shape;
        html.push(`
          <div class="field-row"><label>Type</label><select data-bind="type" data-tool="shape">
            <option value="rect" ${s.type === 'rect' ? 'selected' : ''}>Rectangle</option>
            <option value="ellipse" ${s.type === 'ellipse' ? 'selected' : ''}>Ellipse</option>
          </select></div>
          <div class="field-row"><label>Fill</label><input type="color" value="${s.fill}" data-bind="fill" data-tool="shape"></div>
          <div class="slider-row"><label>Fill Op.</label><input type="range" min="0" max="100" value="${s.fillOpacity}" data-bind="fillOpacity" data-tool="shape"><span class="slider-val">${s.fillOpacity}%</span></div>
          <div class="field-row"><label>Stroke</label><input type="color" value="${s.stroke}" data-bind="stroke" data-tool="shape"></div>
          <div class="slider-row"><label>Stroke W.</label><input type="range" min="0" max="40" value="${s.strokeWidth}" data-bind="strokeWidth" data-tool="shape"><span class="slider-val">${s.strokeWidth}px</span></div>
          <div class="prop-note">Drag on the canvas to draw. Hold <kbd>Shift</kbd> for a perfect square / circle.</div>`);
        break;
      }
      case 'eyedropper': {
        html.push(`
          <div class="prop-note">Click anywhere on the image to sample its color. The sampled color becomes your brush color.</div>
          <div class="swatch-row" style="margin-top:10px">
            <span class="swatch" style="background:${state.foreground}"></span>
            <code>${state.foreground.toUpperCase()}</code>
          </div>`);
        break;
      }
      case 'hand':
        html.push(`<div class="prop-note">Drag to pan the canvas. Hold <kbd>Space</kbd> temporarily with any tool, or use the middle mouse button.</div>`);
        break;
      case 'zoom':
        html.push(`<div class="prop-note">Click to zoom in, <kbd>Alt</kbd>+click to zoom out.<br>Drag with <kbd>Ctrl</kbd>+wheel to zoom too.</div>`);
        break;
      case 'move':
        html.push(`<div class="prop-note">Drag to move the active layer's content. Use arrow keys to nudge (<kbd>Shift</kbd> = 10px).</div>`);
        break;
    }
    toolOptions.innerHTML = html.join('');

    // wire property controls
    $$('input[type="range"], input[type="color"], select, input[type="checkbox"]', toolOptions).forEach(el => {
      el.addEventListener('input', onToolOptionInput);
      el.addEventListener('change', onToolOptionInput);
    });
    const applyCrop = $('#btn-apply-crop', toolOptions);
    if (applyCrop) applyCrop.addEventListener('click', applyCropAction);
    const cancelCrop = $('#btn-cancel-crop', toolOptions);
    if (cancelCrop) cancelCrop.addEventListener('click', () => { state.crop = null; render(); renderToolOptions(); });
    $$('input[type="range"]', toolOptions).forEach(setRangeFill);
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function onToolOptionInput(e) {
    const el = e.target;
    const bind = el.dataset.bind;
    const tool = el.dataset.tool;
    const toolState = state[tool];
    if (!toolState) return;

    const val = (el.type === 'checkbox') ? el.checked : (el.type === 'range' || el.type === 'number') ? parseFloat(el.value) : el.value;

    if (tool === 'brush' && bind === 'color') { state.foreground = val; }
    else if (tool === 'text' && bind === 'color') { state.text.color = val; }
    else { toolState[bind] = val; }

    const row = el.closest('.slider-row');
    if (row && row.querySelector('.slider-val')) row.querySelector('.slider-val').textContent = val + (bind === 'size' || bind === 'strokeWidth' ? 'px' : '%');
    if (bind === 'type') setTool('shape');
  }

  function updateAdjustUI() {
    const layer = activeLayer();
    const disabled = !layer;
    for (const key of ['brightness', 'contrast', 'saturation', 'blur']) {
      adj[key].disabled = disabled;
      const v = layer ? layer.adjust[key] : (key === 'blur' ? 0 : 100);
      adj[key].value = v;
      adjVal[key].textContent = key === 'blur' ? v + 'px' : v;
      setRangeFill(adj[key]);
    }
  }

  function updateStatus() {
    statusTool.textContent = TOOL_LABELS[state.tool];
    updateZoomUI();
    if (!hasProject()) {
      statusInfo.textContent = '';
      statusCursor.textContent = '';
      return;
    }
    const n = state.layers.length;
    const vis = state.layers.filter(l => l.visible).length;
    statusInfo.textContent = `${state.project.width} × ${state.project.height}px · ${n} layer${n === 1 ? '' : 's'} (${vis} visible)`;
  }

  /* ============================================================
     10. Pointer interaction — tools
     ============================================================ */
  function getImageCoords(e) {
    const rect = viewport.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    lastPointer = { x: sx, y: sy };
    return {
      x: (sx - state.panX) / state.zoom,
      y: (sy - state.panY) / state.zoom,
      sx, sy,
    };
  }

  function onPointerDown(e) {
    if (e.button !== 0 && e.button !== 1) return;
    if (!hasProject()) {
      toast('Open an image or create a project first', 'warn');
      return;
    }

    const p = getImageCoords(e);

    // middle mouse always pans
    if (e.button === 1) {
      e.preventDefault();
      drag = { tool: 'hand', sx: p.sx, sy: p.sy, startPanX: state.panX, startPanY: state.panY };
      viewport.classList.add('dragging');
      return;
    }

    switch (state.tool) {
      case 'brush':
      case 'eraser': startStroke(e, p); break;
      case 'shape': startShape(e, p); break;
      case 'move': startMove(e, p); break;
      case 'crop': startCrop(e, p); break;
      case 'text': placeText(e, p); break;
      case 'eyedropper': pickColor(p); break;
      case 'hand': drag = { tool: 'hand', sx: p.sx, sy: p.sy, startPanX: state.panX, startPanY: state.panY }; viewport.classList.add('dragging'); break;
      case 'zoom': {
        const factor = e.altKey ? 1 / 1.25 : 1.25;
        zoomAt(p.sx, p.sy, factor);
        break;
      }
    }
  }

  function onPointerMove(e) {
    const p = getImageCoords(e);
    if (drag) {
      switch (drag.tool) {
        case 'brush':
        case 'eraser': {
          stampLine(drag, p.x, p.y);
          render();
          break;
        }
        case 'shape': {
          updateShapePreview(drag, p);
          render();
          break;
        }
        case 'move': {
          updateMove(drag, p);
          break;
        }
        case 'crop': {
          updateCrop(drag, p);
          render();
          break;
        }
        case 'hand': {
          state.panX = drag.startPanX + (p.sx - drag.sx);
          state.panY = drag.startPanY + (p.sy - drag.sy);
          render();
          break;
        }
      }
    } else if (hasProject()) {
      statusCursor.textContent = `x: ${Math.round(clamp(p.x, 0, state.project.width))}, y: ${Math.round(clamp(p.y, 0, state.project.height))}`;
    }
  }

  function onPointerUp(e) {
    if (!drag) return;
    const p = getImageCoords(e);
    switch (drag.tool) {
      case 'brush':
      case 'eraser': commitStroke(drag, p); break;
      case 'shape': commitShape(drag, p); break;
      case 'move': /* already applied live */ break;
      case 'crop': finishCrop(drag, p); break;
    }
    drag = null;
    viewport.classList.remove('dragging');
    render();
  }

  /* ------------------------------ Brush / Eraser ------------------------------ */
  const stampCache = new Map();

  function getStamp(size, hardness, color) {
    const key = Math.round(size) + '|' + Math.round(hardness) + '|' + color;
    let s = stampCache.get(key);
    if (s) return s;
    const pad = 2;
    const dim = Math.ceil(size) + pad * 2;
    const c = makeCanvas(dim, dim);
    const ctx = c.getContext('2d');
    const r = size / 2;
    const inner = r * (hardness / 100);
    const grad = ctx.createRadialGradient(dim / 2, dim / 2, inner, dim / 2, dim / 2, r);
    const { r: cr, g: cg, b: cb } = hexToRgb(color);
    if (hardness >= 100) {
      ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
      ctx.beginPath();
      ctx.arc(dim / 2, dim / 2, r, 0, Math.PI * 2);
      ctx.fill();
    } else {
      grad.addColorStop(0, `rgba(${cr},${cg},${cb},1)`);
      grad.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, dim, dim);
    }
    if (stampCache.size > 60) stampCache.clear();
    stampCache.set(key, c);
    return c;
  }

  function startStroke(e, p) {
    const layer = activeLayer();
    if (!layer) return;
    const isEraser = state.tool === 'eraser';
    strokeCanvas = makeCanvas(state.project.width, state.project.height);
    const opts = isEraser ? state.eraser : state.brush;
    drag = {
      tool: isEraser ? 'eraser' : 'brush',
      lastX: p.x, lastY: p.y,
      size: opts.size,
      hardness: opts.hardness,
      opacity: opts.opacity,
      color: isEraser ? '#000000' : state.foreground,
      painted: false,
    };
    stampLine(drag, p.x, p.y);
    render();
  }

  function stampLine(drag, x1, y1) {
    const step = Math.max(1, drag.size * 0.2);
    const dx = x1 - drag.lastX, dy = y1 - drag.lastY;
    const dist = Math.hypot(dx, dy);
    const n = Math.max(1, Math.ceil(dist / step));
    const ctx = strokeCanvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    const stamp = getStamp(drag.size, drag.hardness, drag.color);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = drag.lastX + dx * t - drag.size / 2;
      const y = drag.lastY + dy * t - drag.size / 2;
      ctx.drawImage(stamp, x, y);
      drag.painted = true;
    }
    drag.lastX = x1;
    drag.lastY = y1;
  }

  function commitStroke() {
    if (!strokeCanvas) return;
    const layer = activeLayer();
    if (layer && drag && drag.painted) {
      const ctx = layer.base.getContext('2d');
      ctx.globalAlpha = drag.opacity / 100;
      ctx.globalCompositeOperation = drag.tool === 'eraser' ? 'destination-out' : 'source-over';
      ctx.drawImage(strokeCanvas, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      bumpLayer(layer);
      pushHistory(drag.tool === 'eraser' ? 'Eraser' : 'Brush');
    }
    strokeCanvas = null;
  }

  /* ------------------------------ Shapes ------------------------------ */
  function startShape(e, p) {
    const layer = activeLayer();
    if (!layer) return;
    previewCanvas = makeCanvas(state.project.width, state.project.height);
    drag = { tool: 'shape', x0: p.x, y0: p.y, shift: e.shiftKey };
  }

  function updateShapePreview(drag, p) {
    const ctx = previewCanvas.getContext('2d');
    ctx.clearRect(0, 0, previewCanvas.width, previewCanvas.height);
    drawShape(ctx, drag, p.x, p.y);
  }

  function drawShape(ctx, drag, x1, y1) {
    const s = state.shape;
    const x0 = drag.x0, y0 = drag.y0;
    let w = x1 - x0, h = y1 - y0;
    if (drag.shift) {
      const m = Math.max(Math.abs(w), Math.abs(h));
      w = Math.sign(w || 1) * m;
      h = Math.sign(h || 1) * m;
    }
    const x = Math.min(x0, x0 + w);
    const y = Math.min(y0, y0 + h);
    const sw = Math.abs(w), sh = Math.abs(h);

    ctx.save();
    ctx.globalAlpha = s.fillOpacity / 100;
    if (s.type === 'rect') {
      if (s.fillOpacity > 0) { ctx.fillStyle = s.fill; ctx.fillRect(x, y, sw, sh); }
    } else {
      if (s.fillOpacity > 0) {
        ctx.beginPath();
        ctx.ellipse(x + sw / 2, y + sh / 2, sw / 2, sh / 2, 0, 0, Math.PI * 2);
        ctx.fillStyle = s.fill;
        ctx.fill();
      }
    }
    ctx.restore();

    if (s.strokeWidth > 0) {
      ctx.save();
      ctx.strokeStyle = s.stroke;
      ctx.lineWidth = s.strokeWidth;
      if (s.type === 'rect') {
        ctx.strokeRect(x, y, sw, sh);
      } else {
        ctx.beginPath();
        ctx.ellipse(x + sw / 2, y + sh / 2, sw / 2, sh / 2, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function commitShape(drag, p) {
    if (!previewCanvas) return;
    const layer = activeLayer();
    if (layer && Math.hypot(p.x - drag.x0, p.y - drag.y0) > 2) {
      const ctx = layer.base.getContext('2d');
      drawShape(ctx, drag, p.x, p.y);
      bumpLayer(layer);
      pushHistory('Shape');
    }
    previewCanvas = null;
  }

  /* ------------------------------ Move ------------------------------ */
  function startMove(e, p) {
    const layer = activeLayer();
    if (!layer) return;
    drag = { tool: 'move', x0: p.x, y0: p.y, moved: false };
  }

  function updateMove(drag, p) {
    const layer = activeLayer();
    if (!layer) return;
    const dx = p.x - drag.x0, dy = p.y - drag.y0;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
    const w = layer.base.width, h = layer.base.height;
    const tmp = makeCanvas(w, h);
    tmp.getContext('2d').drawImage(layer.base, dx, dy);
    layer.base = tmp;
    bumpLayer(layer);
    if (!drag.moved) {
      pushHistory('Move layer');
      drag.moved = true;
    }
    drag.x0 = p.x;
    drag.y0 = p.y;
    render();
  }

  function nudgeLayer(dx, dy) {
    const layer = activeLayer();
    if (!layer) return;
    const tmp = makeCanvas(layer.base.width, layer.base.height);
    tmp.getContext('2d').drawImage(layer.base, dx, dy);
    layer.base = tmp;
    bumpLayer(layer);
    pushHistory('Nudge');
    render();
  }

  /* ------------------------------ Crop ------------------------------ */
  function startCrop(e, p) {
    drag = { tool: 'crop', x0: clamp(p.x, 0, state.project.width), y0: clamp(p.y, 0, state.project.height) };
  }

  function updateCrop(drag, p) {
    const x1 = clamp(p.x, 0, state.project.width);
    const y1 = clamp(p.y, 0, state.project.height);
    state.crop = {
      x: Math.min(drag.x0, x1),
      y: Math.min(drag.y0, y1),
      w: Math.abs(x1 - drag.x0),
      h: Math.abs(y1 - drag.y0),
    };
    renderToolOptions(); // enable Apply button
  }

  function finishCrop(drag, p) {
    if (!state.crop || state.crop.w < 2 || state.crop.h < 2) {
      state.crop = null;
      renderToolOptions();
      return;
    }
    renderToolOptions();
    toast('Crop ready — press Enter to apply or Esc to cancel', 'warn');
  }

  function applyCropAction() {
    if (!state.crop) return;
    const c = state.crop;
    const nx = Math.round(c.x), ny = Math.round(c.y), nw = Math.round(c.w), nh = Math.round(c.h);
    for (const layer of state.layers) {
      const nc = makeCanvas(nw, nh);
      nc.getContext('2d').drawImage(layer.base, -nx, -ny);
      layer.base = nc;
      bumpLayer(layer);
    }
    state.project.width = nw;
    state.project.height = nh;
    state.crop = null;
    compositeCache = null;
    pushHistory('Crop');
    fitToWindow();
    refreshAll();
    toast('Image cropped');
  }

  /* ------------------------------ Text ------------------------------ */
  function placeText(e, p) {
    const layer = activeLayer();
    if (!layer) return;
    const x = Math.round(clamp(p.x, 0, state.project.width));
    const y = Math.round(clamp(p.y, 0, state.project.height));
    const t = state.text;

    openModal({
      title: 'Add Text',
      okText: 'Add Text',
      bodyHTML: `
        <textarea id="text-input" placeholder="Type your text here…"></textarea>
        <div class="field-row"><label>Font</label><select id="text-family">
          ${['Arial', 'Helvetica', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Georgia', 'Times New Roman', 'Courier New', 'Impact'].map(f =>
            `<option value="${f}" ${t.family === f ? 'selected' : ''}>${f}</option>`).join('')}
        </select></div>
        <div class="field-row"><label>Size</label><input type="number" id="text-size" min="8" max="300" value="${t.size}"></div>
        <div class="field-row"><label>Color</label><input type="color" id="text-color" value="${t.color}"></div>
        <div class="check-row"><input type="checkbox" id="text-bold" ${t.bold ? 'checked' : ''}><span>Bold</span></div>
        <div class="check-row"><input type="checkbox" id="text-italic" ${t.italic ? 'checked' : ''}><span>Italic</span></div>`,
      onOk: (modal) => {
        const input = $('#text-input', modal);
        const text = input ? input.value : '';
        if (!text.trim()) return;
        const family = $('#text-family', modal).value;
        const size = clamp(parseFloat($('#text-size', modal).value) || 48, 8, 300);
        const color = $('#text-color', modal).value;
        const bold = $('#text-bold', modal).checked;
        const italic = $('#text-italic', modal).checked;
        state.text = { family, size, color, bold, italic };
        const ctx = layer.base.getContext('2d');
        ctx.font = `${italic ? 'italic ' : ''}${bold ? '700 ' : ''}${size}px ${family}`;
        ctx.fillStyle = color;
        ctx.textBaseline = 'top';
        const lines = text.split('\n');
        lines.forEach((ln, i) => ctx.fillText(ln, x, y + i * size * 1.25));
        bumpLayer(layer);
        pushHistory('Text');
        refreshAll();
        toast('Text added');
      },
    });
    const input = $('#text-input');
    if (input) setTimeout(() => input.focus(), 50);
  }

  /* ------------------------------ Eyedropper ------------------------------ */
  function pickColor(p) {
    const comp = getComposite();
    if (!comp) return;
    const x = clamp(Math.round(p.x), 0, comp.width - 1);
    const y = clamp(Math.round(p.y), 0, comp.height - 1);
    const data = comp.getContext('2d').getImageData(x, y, 1, 1).data;
    state.foreground = rgbToHex(data[0], data[1], data[2]);
    renderToolOptions();
    toast('Sampled ' + state.foreground.toUpperCase());
  }

  /* ============================================================
     11. Layer actions
     ============================================================ */
  function newLayer() {
    if (!hasProject()) { toast('Create a project first', 'warn'); return; }
    state.layers.push(createLayer('Layer ' + (state.layers.length + 1)));
    state.activeIndex = state.layers.length - 1;
    compositeDirty = true;
    pushHistory('New layer');
    refreshAll();
  }

  function duplicateLayer() {
    const layer = activeLayer();
    if (!layer) return;
    const copy = createLayer(layer.name + ' copy');
    copy.base = cloneCanvas(layer.base);
    copy.visible = layer.visible;
    copy.opacity = layer.opacity;
    copy.adjust = { ...layer.adjust };
    state.layers.splice(state.activeIndex + 1, 0, copy);
    state.activeIndex++;
    compositeDirty = true;
    pushHistory('Duplicate layer');
    refreshAll();
  }

  function deleteLayer() {
    if (!hasProject()) return;
    if (state.layers.length <= 1) { toast('Cannot delete the last layer', 'warn'); return; }
    state.layers.splice(state.activeIndex, 1);
    state.activeIndex = clamp(state.activeIndex, 0, state.layers.length - 1);
    compositeDirty = true;
    pushHistory('Delete layer');
    refreshAll();
  }

  function clearLayer() {
    const layer = activeLayer();
    if (!layer) return;
    layer.base.getContext('2d').clearRect(0, 0, layer.base.width, layer.base.height);
    bumpLayer(layer);
    pushHistory('Clear layer');
    refreshAll();
  }

  function moveLayerUp() {
    if (!hasProject()) return;
    if (state.activeIndex >= state.layers.length - 1) { toast('Layer already on top', 'warn'); return; }
    const [l] = state.layers.splice(state.activeIndex, 1);
    state.layers.splice(state.activeIndex + 1, 0, l);
    state.activeIndex++;
    compositeDirty = true;
    pushHistory('Reorder layer');
    renderLayersPanel();
    render();
  }

  function moveLayerDown() {
    if (!hasProject()) return;
    if (state.activeIndex <= 0) { toast('Layer already at bottom', 'warn'); return; }
    const [l] = state.layers.splice(state.activeIndex, 1);
    state.layers.splice(state.activeIndex - 1, 0, l);
    state.activeIndex--;
    compositeDirty = true;
    pushHistory('Reorder layer');
    renderLayersPanel();
    render();
  }

  function mergeDown() {
    const layer = activeLayer();
    if (!layer) return;
    const below = state.layers[state.activeIndex - 1];
    if (!below) { toast('Cannot merge the bottom layer', 'warn'); return; }
    const merged = makeCanvas(state.project.width, state.project.height);
    const ctx = merged.getContext('2d');
    ctx.drawImage(getAdjustedCanvas(below), 0, 0);
    ctx.globalAlpha = layer.opacity / 100;
    ctx.drawImage(getAdjustedCanvas(layer), 0, 0);
    ctx.globalAlpha = 1;
    below.base = merged;
    below.adjust = neutralAdjust();
    below.visible = true;
    below.opacity = 100;
    state.layers.splice(state.activeIndex, 1);
    state.activeIndex--;
    bumpLayer(below);
    compositeDirty = true;
    pushHistory('Merge down');
    refreshAll();
    toast('Layers merged');
  }

  function flatten() {
    if (!hasProject()) return;
    if (state.layers.length <= 1) { toast('Already a single layer', 'warn'); return; }
    const flat = makeCanvas(state.project.width, state.project.height);
    const ctx = flat.getContext('2d');
    for (const layer of state.layers) {
      if (!layer.visible) continue;
      ctx.globalAlpha = layer.opacity / 100;
      ctx.drawImage(getAdjustedCanvas(layer), 0, 0);
    }
    ctx.globalAlpha = 1;
    state.layers = [createLayer('Background', null)];
    state.layers[0].base = flat;
    state.activeIndex = 0;
    compositeDirty = true;
    pushHistory('Flatten image');
    refreshAll();
    toast('Image flattened');
  }

  function copyLayer() {
    const layer = activeLayer();
    if (!layer) return;
    state.clipboard = cloneCanvas(layer.base);
    state.clipboardOpacity = layer.opacity;
    toast('Layer copied');
  }

  function pasteLayer() {
    if (!state.clipboard) { toast('Nothing to paste', 'warn'); return; }
    if (!hasProject()) { toast('Create a project first', 'warn'); return; }
    const copy = createLayer('Pasted layer');
    copy.base = cloneCanvas(state.clipboard);
    copy.opacity = state.clipboardOpacity || 100;
    state.layers.push(copy);
    state.activeIndex = state.layers.length - 1;
    compositeDirty = true;
    pushHistory('Paste layer');
    refreshAll();
    toast('Layer pasted');
  }

  /* ============================================================
     12. Adjustments & filters
     ============================================================ */
  function applyAdjustToActive(key, value) {
    const layer = activeLayer();
    if (!layer) return;
    layer.adjust[key] = value;
    bumpLayer(layer);
    if (!state.adjustDragging) {
      pushHistory('Adjustment');
      state.adjustDragging = true;
    }
    adjVal[key].textContent = key === 'blur' ? value + 'px' : value;
    render();
  }

  function resetAdjustments() {
    const layer = activeLayer();
    if (!layer) return;
    if (isNeutralAdjust(layer.adjust)) return;
    layer.adjust = neutralAdjust();
    bumpLayer(layer);
    pushHistory('Reset adjustments');
    updateAdjustUI();
    render();
    toast('Adjustments reset');
  }

  function applyPixelOp(fn, label) {
    const layer = activeLayer();
    if (!layer) return;
    const ctx = layer.base.getContext('2d');
    const img = ctx.getImageData(0, 0, layer.base.width, layer.base.height);
    const d = img.data;
    fn(d);
    ctx.putImageData(img, 0, 0);
    bumpLayer(layer);
    pushHistory(label);
    refreshAll();
    toast(label);
  }

  function invertOp(d) {
    for (let i = 0; i < d.length; i += 4) {
      d[i] = 255 - d[i];
      d[i + 1] = 255 - d[i + 1];
      d[i + 2] = 255 - d[i + 2];
    }
  }

  function grayscaleOp(d) {
    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      d[i] = d[i + 1] = d[i + 2] = lum;
    }
  }

  function sepiaOp(d) {
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      d[i] = clamp(r * 0.393 + g * 0.769 + b * 0.189, 0, 255);
      d[i + 1] = clamp(r * 0.349 + g * 0.686 + b * 0.168, 0, 255);
      d[i + 2] = clamp(r * 0.272 + g * 0.534 + b * 0.131, 0, 255);
    }
  }

  /* ------------------------------ Image-level ops ------------------------------ */
  function flipHorizontal() {
    if (!hasProject()) return;
    for (const layer of state.layers) {
      const c = makeCanvas(layer.base.width, layer.base.height);
      const ctx = c.getContext('2d');
      ctx.translate(c.width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(layer.base, 0, 0);
      layer.base = c;
      bumpLayer(layer);
    }
    compositeCache = null;
    pushHistory('Flip horizontal');
    refreshAll();
  }

  function flipVertical() {
    if (!hasProject()) return;
    for (const layer of state.layers) {
      const c = makeCanvas(layer.base.width, layer.base.height);
      const ctx = c.getContext('2d');
      ctx.translate(0, c.height);
      ctx.scale(1, -1);
      ctx.drawImage(layer.base, 0, 0);
      layer.base = c;
      bumpLayer(layer);
    }
    compositeCache = null;
    pushHistory('Flip vertical');
    refreshAll();
  }

  function rotateImage(cw) {
    if (!hasProject()) return;
    for (const layer of state.layers) {
      const w = layer.base.width, h = layer.base.height;
      const c = makeCanvas(h, w);
      const ctx = c.getContext('2d');
      ctx.translate(c.width / 2, c.height / 2);
      ctx.rotate(cw ? Math.PI / 2 : -Math.PI / 2);
      ctx.drawImage(layer.base, -w / 2, -h / 2);
      layer.base = c;
      bumpLayer(layer);
    }
    state.project.width = state.project.height;
    state.project.height = state.layers[0].base.height;
    compositeCache = null;
    pushHistory(cw ? 'Rotate clockwise' : 'Rotate counter-clockwise');
    fitToWindow();
    refreshAll();
  }

  /* ============================================================
     13. File I/O
     ============================================================ */
  function loadImageFile(file, asPlace) {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        if (!asPlace) {
          state.project = { name: stripExt(file.name) || 'Untitled', width: img.naturalWidth, height: img.naturalHeight };
          state.layers = [createLayer('Background', null)];
          state.layers[0].base.getContext('2d').drawImage(img, 0, 0);
          state.activeIndex = 0;
          state.crop = null;
          state.selection = null;
          compositeCache = null;
          compositeDirty = true;
          strokeCanvas = null;
          previewCanvas = null;
          pushHistory('Open image');
          fitToWindow();
          refreshAll();
          toast(`Opened “${file.name}” (${img.naturalWidth} × ${img.naturalHeight})`, 'success');
        } else {
          if (!hasProject()) { toast('Create or open a project first', 'warn'); return; }
          const layer = createLayer(stripExt(file.name));
          const ctx = layer.base.getContext('2d');
          const x = Math.max(0, Math.round((layer.base.width - img.naturalWidth) / 2));
          const y = Math.max(0, Math.round((layer.base.height - img.naturalHeight) / 2));
          ctx.drawImage(img, x, y);
          state.layers.push(layer);
          state.activeIndex = state.layers.length - 1;
          compositeDirty = true;
          pushHistory('Place image');
          refreshAll();
          toast('Image placed as a new layer', 'success');
        }
      };
      img.onerror = () => toast('Could not read that image file', 'error');
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  function loadProjectFile(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (!data || data.app !== 'Pixevra' || !Array.isArray(data.layers)) throw new Error('bad format');
        state.project = { name: data.name || 'Untitled', width: data.width, height: data.height };

        let pending = data.layers.length;
        const onLayerReady = () => {
          pending--;
          if (pending === 0) {
            state.activeIndex = state.layers.length - 1;
            state.crop = null;
            state.selection = null;
            compositeCache = null;
            compositeDirty = true;
            pushHistory('Open project');
            fitToWindow();
            refreshAll();
            toast(`Project “${file.name}” loaded`, 'success');
          }
        };

        state.layers = data.layers.map(l => {
          const layer = createLayer(l.name, null);
          layer.visible = l.visible !== false;
          layer.opacity = typeof l.opacity === 'number' ? l.opacity : 100;
          layer.adjust = { ...neutralAdjust(), ...(l.adjust || {}) };
          const img = new Image();
          img.onload = () => {
            layer.base.getContext('2d').drawImage(img, 0, 0);
            bumpLayer(layer);
            onLayerReady();
          };
          img.onerror = () => onLayerReady();
          img.src = l.image;
          return layer;
        });
        if (pending === 0) onLayerReady();
      } catch (err) {
        toast('Not a valid Pixevra project file', 'error');
      }
    };
    reader.readAsText(file);
  }

  function openFiles(files) {
    for (const file of files) {
      const isProject = /\.(pixevra|json)$/i.test(file.name);
      if (isProject) { loadProjectFile(file); return; }
      loadImageFile(file, false);
      return; // open the first file as a document
    }
  }

  function stripExt(name) {
    return name.replace(/\.[^.]+$/, '');
  }

  function downloadBlob(blob, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 500);
  }

  function saveProject() {
    if (!hasProject()) { toast('Nothing to save', 'warn'); return; }
    const data = {
      app: 'Pixevra',
      version: 1,
      name: state.project.name,
      width: state.project.width,
      height: state.project.height,
      layers: state.layers.map(l => ({
        name: l.name,
        visible: l.visible,
        opacity: l.opacity,
        adjust: l.adjust,
        image: l.base.toDataURL('image/png'),
      })),
    };
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    downloadBlob(blob, state.project.name + '.pixevra');
    toast('Project saved', 'success');
  }

  function exportImage(type) {
    if (!hasProject()) { toast('Nothing to export', 'warn'); return; }
    const c = makeCanvas(state.project.width, state.project.height);
    const ctx = c.getContext('2d');
    if (type === 'jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
    }
    for (const layer of state.layers) {
      if (!layer.visible) continue;
      ctx.globalAlpha = layer.opacity / 100;
      ctx.drawImage(getAdjustedCanvas(layer), 0, 0);
    }
    ctx.globalAlpha = 1;
    c.toBlob((blob) => {
      if (!blob) { toast('Export failed', 'error'); return; }
      downloadBlob(blob, state.project.name + (type === 'jpeg' ? '.jpg' : '.png'));
      toast('Exported ' + type.toUpperCase(), 'success');
    }, type === 'jpeg' ? 'image/jpeg' : 'image/png', type === 'jpeg' ? 0.95 : undefined);
  }

  /* ------------------------------ New project ------------------------------ */
  function newProject() {
    openModal({
      title: 'New Project',
      okText: 'Create',
      bodyHTML: `
        <div class="field-row"><label>Name</label><input type="text" id="np-name" value="Untitled"></div>
        <div class="field-row"><label>Width</label><input type="number" id="np-width" value="1280" min="1" max="8192"></div>
        <div class="field-row"><label>Height</label><input type="number" id="np-height" value="800" min="1" max="8192"></div>
        <div class="field-row"><label>Background</label>
          <select id="np-bg">
            <option value="white">White</option>
            <option value="transparent">Transparent</option>
          </select></div>`,
      onOk: (modal) => {
        const w = clamp(parseInt($('#np-width', modal).value, 10) || 1280, 1, 8192);
        const h = clamp(parseInt($('#np-height', modal).value, 10) || 800, 1, 8192);
        const name = $('#np-name', modal).value.trim() || 'Untitled';
        const bg = $('#np-bg', modal).value;
        state.project = { name, width: w, height: h };
        state.layers = [createLayer('Background', bg === 'white' ? '#ffffff' : null)];
        state.activeIndex = 0;
        state.crop = null;
        state.selection = null;
        compositeCache = null;
        compositeDirty = true;
        strokeCanvas = null;
        previewCanvas = null;
        pushHistory('New project');
        fitToWindow();
        refreshAll();
        toast('New project created', 'success');
      },
    });
    const nameInput = $('#np-name');
    if (nameInput) setTimeout(() => nameInput.focus(), 50);
  }

  /* ------------------------------ Image size ------------------------------ */
  function imageSizeDialog() {
    if (!hasProject()) { toast('Open an image first', 'warn'); return; }
    const pw = state.project.width, ph = state.project.height;
    openModal({
      title: 'Image Size',
      okText: 'Resize',
      bodyHTML: `
        <div class="field-row"><label>Width</label><input type="number" id="is-width" value="${pw}" min="1" max="16384"></div>
        <div class="field-row"><label>Height</label><input type="number" id="is-height" value="${ph}" min="1" max="16384"></div>
        <div class="check-row"><input type="checkbox" id="is-keep" checked><span>Keep aspect ratio</span></div>`,
      onOk: (modal) => {
        const keep = $('#is-keep', modal).checked;
        let nw = clamp(parseInt($('#is-width', modal).value, 10) || pw, 1, 16384);
        let nh = clamp(parseInt($('#is-height', modal).value, 10) || ph, 1, 16384);
        if (keep && pw > 0 && ph > 0) {
          const ratio = ph / pw;
          nh = Math.round(nw * ratio);
          $('#is-height', modal).value = nh;
        }
        if (nw === pw && nh === ph) return;
        for (const layer of state.layers) {
          const c = makeCanvas(nw, nh);
          c.getContext('2d').drawImage(layer.base, 0, 0, nw, nh);
          layer.base = c;
          bumpLayer(layer);
        }
        state.project.width = nw;
        state.project.height = nh;
        compositeCache = null;
        pushHistory('Image size');
        fitToWindow();
        refreshAll();
        toast(`Image resized to ${nw} × ${nh}`);
      },
    });
  }

  /* ============================================================
     14. Menus
     ============================================================ */
  function setupMenus() {
    const menus = $$('.menu');

    function closeAll(except) {
      menus.forEach(m => {
        if (m !== except) m.classList.remove('open');
      });
    }

    $$('.menu-title').forEach(title => {
      title.addEventListener('click', (e) => {
        e.stopPropagation();
        const menu = title.closest('.menu');
        const isOpen = menu.classList.contains('open');
        closeAll();
        if (!isOpen) menu.classList.add('open');
      });
      title.addEventListener('mouseenter', () => {
        if ($$('.menu.open').length > 0) {
          closeAll();
          title.closest('.menu').classList.add('open');
        }
      });
    });

    document.addEventListener('pointerdown', (e) => {
      if (!e.target.closest('.menu')) closeAll();
    });

    $$('.menu-item[data-action]').forEach(item => {
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        closeAll();
        const action = item.dataset.action;
        if (ACTIONS[action]) ACTIONS[action]();
      });
    });
  }

  /* ------------------------------ Actions ------------------------------ */
  function focusAdjust(key) {
    $$('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === 'properties'));
    $$('.tab-panel').forEach(p => p.classList.toggle('active', p.id === 'tab-properties'));
    const layer = activeLayer();
    if (!layer) { toast('Select a layer first', 'warn'); return; }
    adj[key].focus();
  }

  const ACTIONS = {
    new: () => newProject(),
    open: () => fileOpen.click(),
    place: () => filePlace.click(),
    save: () => saveProject(),
    'export-png': () => exportImage('png'),
    'export-jpeg': () => exportImage('jpeg'),
    undo: () => undo(),
    redo: () => redo(),
    'copy-layer': () => copyLayer(),
    'paste-layer': () => pasteLayer(),
    'duplicate-layer': () => duplicateLayer(),
    'delete-layer': () => deleteLayer(),
    'clear-layer': () => clearLayer(),
    'image-size': () => imageSizeDialog(),
    'flip-h': () => flipHorizontal(),
    'flip-v': () => flipVertical(),
    'rotate-cw': () => rotateImage(true),
    'rotate-ccw': () => rotateImage(false),
    'new-layer': () => newLayer(),
    'merge-down': () => mergeDown(),
    flatten: () => flatten(),
    'select-all': () => {
      if (!hasProject()) { toast('Open an image first', 'warn'); return; }
      state.selection = { x: 0, y: 0, w: state.project.width, h: state.project.height };
      render();
      toast('Selected all');
    },
    deselect: () => {
      state.selection = null;
      state.crop = null;
      render();
      renderToolOptions();
    },
    brightness: () => focusAdjust('brightness'),
    contrast: () => focusAdjust('contrast'),
    saturation: () => focusAdjust('saturation'),
    blur: () => focusAdjust('blur'),
    invert: () => applyPixelOp(invertOp, 'Invert'),
    grayscale: () => applyPixelOp(grayscaleOp, 'Grayscale'),
    sepia: () => applyPixelOp(sepiaOp, 'Sepia'),
    'reset-adjust': () => resetAdjustments(),
    'zoom-in': () => zoomCenter(1.25),
    'zoom-out': () => zoomCenter(1 / 1.25),
    'zoom-fit': () => fitToWindow(),
    'zoom-100': () => setZoom100(),
    'toggle-grid': () => { state.grid = !state.grid; render(); toast(state.grid ? 'Grid on' : 'Grid off'); },
    about: () => showAbout(),
    shortcuts: () => showShortcuts(),
  };

  function showAbout() {
    openModal({
      title: 'About',
      okText: 'Close',
      cancelText: null,
      bodyHTML: `
        <div class="about-hero">
          <svg viewBox="0 0 48 48" style="width:64px;height:64px">
            <defs><linearGradient id="ab-grad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stop-color="#a78bfa"/><stop offset="1" stop-color="#22d3ee"/>
            </linearGradient></defs>
            <polygon points="24 3 43.4 13.5 43.4 34.5 24 45 4.6 34.5 4.6 13.5" fill="none" stroke="url(#ab-grad)" stroke-width="3" stroke-linejoin="round"/>
            <polygon points="24 10.5 37.5 19.5 37.5 33.3 24 42.3 10.5 33.3 10.5 19.5" fill="none" stroke="url(#ab-grad)" stroke-width="1.4" opacity=".5"/>
            <circle cx="24" cy="24" r="4.2" fill="url(#ab-grad)"/>
          </svg>
          <div class="about-name">PIXEVRA</div>
          <div class="about-tag">Professional Photo Editor</div>
          <div class="about-ver">Version 1.0 · Browser-based · No data leaves your device</div>
        </div>
        <div class="about-body">
          <p><strong>Pixevra</strong> is a professional photo editor that runs entirely in your browser. Every pixel is processed locally on your device — nothing is uploaded anywhere.</p>
          <p style="margin-top:8px">Layer-based editing, adjustable brush and eraser tools, shapes, text, cropping, filters and adjustments, undo/redo history, and project save/export — all in vanilla JavaScript.</p>
          <p style="margin-top:8px">All edits stay private. Images never leave your machine.</p>
        </div>`,
    });
  }

  function showShortcuts() {
    const rows = [
      ['New Project', 'Ctrl+N'], ['Open…', 'Ctrl+O'], ['Place Image', 'Ctrl+Shift+P'],
      ['Save Project', 'Ctrl+S'], ['Export PNG', 'Ctrl+Shift+E'],
      ['Undo', 'Ctrl+Z'], ['Redo', 'Ctrl+Y / Ctrl+Shift+Z'],
      ['Copy Layer', 'Ctrl+C'], ['Paste Layer', 'Ctrl+V'], ['Duplicate Layer', 'Ctrl+J'],
      ['Merge Down', 'Ctrl+E'], ['New Layer', 'Ctrl+Shift+N'],
      ['Select All', 'Ctrl+A'], ['Deselect', 'Esc'],
      ['Zoom In / Out', 'Ctrl++ / Ctrl+-'], ['Fit to Window', 'Ctrl+0'], ['Actual Size', 'Ctrl+1'],
      ['Toggle Grid', "Ctrl+'"],
      ['Tools', 'V Move · B Brush · E Eraser · C Crop · T Text · R Rect · O Ellipse · I Eyedropper · H Hand · Z Zoom'],
      ['Brush size', '[ and ]'],
      ['Nudge layer', 'Arrow keys (Shift = 10px)'],
      ['Temporary hand', 'Hold Space or middle mouse'],
      ['Apply crop', 'Enter'],
    ];
    const table = rows.map(([k, v]) =>
      `<tr><td>${k}</td><td><kbd>${v}</kbd></td></tr>`).join('');
    openModal({
      title: 'Keyboard Shortcuts',
      okText: 'Close',
      cancelText: null,
      wide: true,
      bodyHTML: `<table class="shortcut-table"><thead><tr><th>Action</th><th>Shortcut</th></tr></thead><tbody>${table}</tbody></table>`,
    });
  }

  /* ============================================================
     15. Event wiring
     ============================================================ */
  function setupUI() {
    // toolbar
    $$('.tool-btn').forEach(btn => {
      btn.addEventListener('click', () => setTool(btn.dataset.tool));
    });

    // sidebar tabs
    $$('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        $$('.tab-btn').forEach(b => b.classList.toggle('active', b === btn));
        $$('.tab-panel').forEach(p => p.classList.toggle('active', p.id === 'tab-' + btn.dataset.tab));
      });
    });

    // layer panel buttons
    $('#btn-layer-new').addEventListener('click', newLayer);
    $('#btn-layer-dup').addEventListener('click', duplicateLayer);
    $('#btn-layer-del').addEventListener('click', deleteLayer);
    $('#btn-layer-up').addEventListener('click', moveLayerUp);
    $('#btn-layer-down').addEventListener('click', moveLayerDown);

    // layer opacity slider
    layerOpacityInput.addEventListener('pointerdown', () => {
      state.opacityDragPending = !!activeLayer();
    });
    layerOpacityInput.addEventListener('input', () => {
      const layer = activeLayer();
      if (!layer) return;
      layer.opacity = parseFloat(layerOpacityInput.value);
      layerOpacityVal.textContent = layer.opacity + '%';
      compositeDirty = true;
      if (state.opacityDragPending) {
        pushHistory('Layer opacity');
        state.opacityDragPending = false;
      }
      renderLayersPanel();
      render();
      updateStatus();
    });

    // adjustment sliders
    for (const key of Object.keys(adj)) {
      adj[key].addEventListener('pointerdown', () => { state.adjustDragging = false; });
      adj[key].addEventListener('input', () => {
        const v = parseFloat(adj[key].value);
        applyAdjustToActive(key, v);
        setRangeFill(adj[key]);
      });
    }
    window.addEventListener('pointerup', () => { state.adjustDragging = false; });
    $('#btn-reset-adjust').addEventListener('click', resetAdjustments);

    // keep slider progress fills in sync anywhere in the app
    document.addEventListener('input', (e) => {
      if (e.target && e.target.type === 'range') setRangeFill(e.target);
    });

    // zoom controls
    $('#zoom-in').addEventListener('click', () => zoomCenter(1.25));
    $('#zoom-out').addEventListener('click', () => zoomCenter(1 / 1.25));
    $('#zoom-fit').addEventListener('click', fitToWindow);
    zoomLevelBtn.addEventListener('click', () => {
      if (!hasProject()) return;
      const pct = prompt('Zoom (%)', String(Math.round(state.zoom * 100)));
      if (pct === null) return;
      const z = clamp(parseFloat(pct) / 100 || 1, 0.02, 32);
      zoomCenter(z / state.zoom);
    });

    // file inputs
    fileOpen.addEventListener('change', () => {
      if (fileOpen.files.length) openFiles(fileOpen.files);
      fileOpen.value = '';
    });
    filePlace.addEventListener('change', () => {
      if (filePlace.files.length) loadImageFile(filePlace.files[0], true);
      filePlace.value = '';
    });

    // drag & drop
    let dragDepth = 0;
    window.addEventListener('dragenter', (e) => {
      e.preventDefault();
      dragDepth++;
      dropOverlay.classList.remove('hidden');
    });
    window.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropOverlay.classList.add('dragover');
    });
    window.addEventListener('dragleave', () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) {
        dropOverlay.classList.add('hidden');
        dropOverlay.classList.remove('dragover');
      }
    });
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      dragDepth = 0;
      dropOverlay.classList.add('hidden');
      dropOverlay.classList.remove('dragover');
      if (e.dataTransfer.files && e.dataTransfer.files.length) {
        openFiles(e.dataTransfer.files);
      }
    });

    // viewport pointer events
    viewport.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    // wheel: ctrl = zoom, plain = pan
    viewport.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (!hasProject()) return;
      if (e.ctrlKey || e.metaKey) {
        const rect = viewport.getBoundingClientRect();
        zoomAt(e.clientX - rect.left, e.clientY - rect.top, e.deltaY < 0 ? 1.12 : 1 / 1.12);
      } else {
        const mult = 1 / state.zoom;
        state.panX -= e.deltaX * mult * 0.4;
        state.panY -= e.deltaY * mult * 0.4;
        render();
      }
    }, { passive: false });

    window.addEventListener('resize', () => {
      if (hasProject() && state.history.length <= 1) fitToWindow();
      else render();
    });

    // spacebar hand
    window.addEventListener('keydown', (e) => {
      if (isTyping(e.target)) return;
      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        if (state.tool !== 'hand' && !spaceHand) {
          state.prevTool = state.tool;
          setTool('hand');
          spaceHand = true;
        }
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space' && spaceHand) {
        spaceHand = false;
        if (state.tool === 'hand' && state.prevTool) setTool(state.prevTool);
        state.prevTool = null;
      }
    });

    // keyboard shortcuts
    window.addEventListener('keydown', onKeyDown);
  }

  function isTyping(target) {
    return target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
  }

  function onKeyDown(e) {
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();

    if (isTyping(e.target)) {
      // still allow Escape to close crop etc.
      if (e.key === 'Escape' && state.crop) { state.crop = null; render(); renderToolOptions(); }
      return;
    }

    if (mod && key === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (mod && key === 'y') { e.preventDefault(); redo(); return; }
    if (mod && key === 's') { e.preventDefault(); saveProject(); return; }
    if (mod && key === 'o') { e.preventDefault(); fileOpen.click(); return; }
    if (mod && e.shiftKey && key === 'n') { e.preventDefault(); newLayer(); return; }
    if (mod && key === 'n') { e.preventDefault(); newProject(); return; }
    if (mod && key === 'v') { e.preventDefault(); pasteLayer(); return; }
    if (mod && key === 'c') { e.preventDefault(); copyLayer(); return; }
    if (mod && key === 'j') { e.preventDefault(); duplicateLayer(); return; }
    if (mod && key === 'e') { e.preventDefault(); e.shiftKey ? exportImage('png') : mergeDown(); return; }
    if (mod && key === 'a') { e.preventDefault(); ACTIONS['select-all'](); return; }
    if (mod && key === '0') { e.preventDefault(); fitToWindow(); return; }
    if (mod && key === '1') { e.preventDefault(); setZoom100(); return; }
    if (mod && (key === '=' || key === '+')) { e.preventDefault(); zoomCenter(1.25); return; }
    if (mod && key === '-') { e.preventDefault(); zoomCenter(1 / 1.25); return; }
    if (mod && key === "'") { e.preventDefault(); ACTIONS['toggle-grid'](); return; }
    if (mod && e.shiftKey && key === 'p') { e.preventDefault(); filePlace.click(); return; }
    if (mod && e.shiftKey && key === 'n') { e.preventDefault(); newLayer(); return; }

    // Enter applies crop
    if (e.key === 'Enter' && state.crop) { e.preventDefault(); applyCropAction(); return; }
    // Escape cancels crop / selection
    if (e.key === 'Escape') {
      if (state.crop) { state.crop = null; renderToolOptions(); render(); }
      else if (state.selection) { state.selection = null; render(); }
      return;
    }

    // arrow keys nudge active layer
    const arrows = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
    if (arrows[key] && hasProject()) {
      e.preventDefault();
      const mult = e.shiftKey ? 10 : 1;
      nudgeLayer(arrows[key][0] * mult, arrows[key][1] * mult);
      return;
    }

    // tool shortcuts
    if (!mod) {
      const toolKeys = { v: 'move', b: 'brush', e: 'eraser', c: 'crop', t: 'text', r: 'shape', i: 'eyedropper', h: 'hand', z: 'zoom' };
      if (toolKeys[key]) {
        if (key === 'r') { state.shape.type = 'rect'; setTool('shape'); }
        else if (key === 'o') { state.shape.type = 'ellipse'; setTool('shape'); }
        else setTool(toolKeys[key]);
        return;
      }
      if (key === '[') { resizeBrush(-5); return; }
      if (key === ']') { resizeBrush(5); return; }
    }
  }

  function resizeBrush(delta) {
    if (state.tool !== 'brush' && state.tool !== 'eraser') {
      toast('Switch to Brush or Eraser to resize', 'warn');
      return;
    }
    const tool = state.tool === 'eraser' ? state.eraser : state.brush;
    tool.size = clamp(tool.size + delta, 1, 400);
    renderToolOptions();
    toast((state.tool === 'eraser' ? 'Eraser' : 'Brush') + ' size: ' + tool.size + 'px');
  }

  /* ============================================================
     16. Init
     ============================================================ */
  function init() {
    setupMenus();
    setupUI();
    setTool('move');
    render();
    updateStatus();
    // quick welcome
    setTimeout(() => toast('Welcome to Pixevra — open an image to get started', 'info'), 300);
  }

  init();

})();
