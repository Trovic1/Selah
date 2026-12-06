/* Draws a slide (verse / lyrics) onto a 1920-wide stage that is scaled to fit
 * its container. Used by the HDMI output window and by the small preview /
 * live monitors in the operator window, so what you preview is what shows. */
(function () {
  const STAGE_W = 1920;

  function hexToRgba(hex, a) {
    const h = (hex || '#000000').replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }

  function bgKey(t) {
    return t ? [t.bgType, t.bgColor, t.bgColor2, t.bgMedia, t.bgDim].join('|') : 'none';
  }

  function buildBackground(t) {
    const bg = document.createElement('div');
    bg.className = 'sl-bg';
    if (!t) { bg.style.background = '#000'; return bg; }
    if (t.bgType === 'gradient') bg.style.background = `linear-gradient(135deg, ${t.bgColor}, ${t.bgColor2})`;
    else bg.style.background = t.bgColor || '#000';
    if ((t.bgType === 'image' || t.bgType === 'video') && t.bgMedia) {
      let el;
      if (t.bgType === 'video') {
        el = document.createElement('video');
        Object.assign(el, { src: t.bgMedia, autoplay: true, muted: true, loop: true, playsInline: true });
        el.muted = true;
        el.play().catch(() => {});
      } else {
        el = document.createElement('img');
        el.src = t.bgMedia;
      }
      el.className = 'sl-media';
      bg.appendChild(el);
    }
    if (t.bgDim > 0) {
      const dim = document.createElement('div');
      dim.className = 'sl-dim';
      dim.style.background = `rgba(0,0,0,${t.bgDim})`;
      bg.appendChild(dim);
    }
    return bg;
  }

  function buildText(slide, t, stageH) {
    const lower = t.layout === 'lower';
    const wrap = document.createElement('div');
    wrap.className = 'sl-text ' + (lower ? 'sl-lower' : 'sl-full');
    const pad = t.padding ?? 100;
    if (lower) {
      wrap.style.left = pad + 'px';
      wrap.style.right = pad + 'px';
      wrap.style.bottom = Math.round(pad * 0.8) + 'px';
      wrap.style.maxHeight = Math.round(stageH * 0.36) + 'px';
      wrap.style.padding = '28px 40px';
    } else {
      wrap.style.inset = `${pad * 0.8}px ${pad}px`;
    }
    if (t.boxOpacity > 0) { wrap.style.background = hexToRgba(t.boxColor, t.boxOpacity); wrap.style.borderRadius = '14px'; }
    wrap.style.textAlign = t.align || 'center';
    wrap.style.alignItems = t.align === 'left' ? 'flex-start' : t.align === 'right' ? 'flex-end' : 'center';
    wrap.style.fontFamily = t.fontFamily;
    if (t.shadow) wrap.style.textShadow = '0 3px 10px rgba(0,0,0,.75), 0 0 2px rgba(0,0,0,.9)';

    const body = document.createElement('div');
    body.className = 'sl-body';
    body.style.color = t.textColor;
    body.style.fontWeight = t.fontWeight || 600;
    if (slide.html) body.innerHTML = slide.html; else body.textContent = slide.body || '';

    const ref = document.createElement('div');
    ref.className = 'sl-ref';
    ref.textContent = slide.ref || '';
    ref.style.color = t.refColor;
    ref.style.fontSize = (t.refSize || 44) + 'px';
    if (!slide.ref) ref.style.display = 'none';

    if (t.refPosition === 'top') { wrap.appendChild(ref); wrap.appendChild(body); ref.style.marginBottom = '0.5em'; }
    else { wrap.appendChild(body); wrap.appendChild(ref); ref.style.marginTop = '0.6em'; }
    return { wrap, body, ref };
  }

  function fit(wrap, body, ref, t) {
    const max = t.maxFontSize || 80;
    let lo = 18, hi = max, best = lo;
    const fits = () => wrap.scrollHeight <= wrap.clientHeight + 1 && body.scrollWidth <= body.clientWidth + 1;
    // For lower thirds the box grows with content up to max-height.
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      body.style.fontSize = mid + 'px';
      if (fits()) { best = mid; lo = mid + 1; } else hi = mid - 1;
    }
    body.style.fontSize = best + 'px';
    if (ref.style.display !== 'none') ref.style.fontSize = Math.min(t.refSize || 44, Math.max(22, best * 0.8)) + 'px';
  }

  function mount(container) {
    container.classList.add('sl-root');
    const stage = document.createElement('div');
    stage.className = 'sl-stage';
    container.appendChild(stage);
    const black = document.createElement('div');
    black.className = 'sl-black';
    let bgEl = null, curBgKey = null, textEl = null, current = null, stageH = 1080;

    function layout() {
      const w = container.clientWidth || 1, h = container.clientHeight || 1;
      const scale = w / STAGE_W;
      stageH = Math.round(h / scale);
      stage.style.width = STAGE_W + 'px';
      stage.style.height = stageH + 'px';
      stage.style.transform = `scale(${scale})`;
    }

    function show(slide, { animate = true } = {}) {
      current = slide;
      layout();
      const t = slide && slide.theme;
      const k = slide && slide.kind !== 'black' ? bgKey(t) : curBgKey;
      if (slide && slide.kind !== 'black' && k !== curBgKey) {
        const nb = buildBackground(t);
        stage.insertBefore(nb, stage.firstChild);
        if (bgEl) { const old = bgEl; old.style.opacity = 0; setTimeout(() => old.remove(), 400); }
        bgEl = nb; curBgKey = k;
      }
      if (textEl) {
        const old = textEl;
        textEl = null;
        if (animate) { old.style.opacity = 0; setTimeout(() => old.remove(), 250); } else old.remove();
      }
      if (slide && slide.kind === 'text' && t) {
        const { wrap, body, ref } = buildText(slide, t, stageH);
        if (animate) wrap.style.opacity = 0;
        stage.appendChild(wrap);
        fit(wrap, body, ref, t);
        textEl = wrap;
        if (animate) requestAnimationFrame(() => { wrap.style.opacity = 1; });
      }
      if (slide && slide.kind === 'black') stage.appendChild(black); else black.remove();
    }

    new ResizeObserver(() => { if (current) show(current, { animate: false }); else layout(); }).observe(container);
    // Re-fit once a bundled font finishes loading, so text is sized for the real font.
    if (document.fonts) document.fonts.addEventListener('loadingdone', () => { if (current) show(current, { animate: false }); });
    layout();
    return { show, get current() { return current; } };
  }

  window.SlideRender = { mount };
})();
