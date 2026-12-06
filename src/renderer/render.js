/* Draws a slide (verse / lyrics) onto a 1920-wide stage that is scaled to fit
 * its container. Used by the HDMI output window and by the preview / live
 * monitors and theme thumbnails, so what you preview is what shows.
 *
 * Backgrounds: color | gradient | mesh | motion (aurora, rays, bokeh, stars,
 * waves) | image | video, plus optional film grain and vignette. */
(function () {
  const STAGE_W = 1920;

  function rgb(hex) {
    const h = String(hex || '#000000').replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6), 16) || 0;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const rgba = (hex, a) => `rgba(${rgb(hex).join(',')},${a})`;
  const mix = (a, b, t) => {
    const x = rgb(a), y = rgb(b);
    return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('');
  };

  const GRAIN = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='220' height='220'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 .55 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")";

  function bgKey(t) {
    return t ? [t.bgType, t.bgColor, t.bgColor2, t.accentColor, t.bgMedia, t.bgDim, t.motion, t.motionSpeed, t.grain, t.vignette].join('|') : 'none';
  }

  const div = (cls, style) => {
    const d = document.createElement('div');
    d.className = cls;
    if (style) Object.assign(d.style, style);
    return d;
  };

  // ---------- canvas particle backgrounds ----------
  function particles(bg, t, kind, live) {
    const c = document.createElement('canvas');
    c.className = 'sl-canvas';
    const W = 960, H = 540;
    c.width = W; c.height = H;
    bg.appendChild(c);
    const ctx = c.getContext('2d');
    const accent = t.accentColor || t.refColor || '#ffffff';
    const speed = t.motionSpeed || 1;
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const n = kind === 'bokeh' ? 34 : 140;
    const ps = Array.from({ length: n }, () => ({
      x: rnd() * W, y: rnd() * H,
      r: kind === 'bokeh' ? 14 + rnd() * 46 : 0.4 + rnd() * 1.4,
      v: (kind === 'bokeh' ? 6 + rnd() * 14 : 1 + rnd() * 4) * speed,
      a: kind === 'bokeh' ? 0.05 + rnd() * 0.16 : 0.25 + rnd() * 0.75,
      ph: rnd() * Math.PI * 2,
      col: rnd() < 0.5 ? accent : (kind === 'bokeh' ? t.bgColor2 || '#ffffff' : '#ffffff'),
    }));
    let last = performance.now(), raf = 0;
    function draw(now) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      ctx.clearRect(0, 0, W, H);
      for (const p of ps) {
        if (live) {
          p.y -= p.v * dt * (kind === 'bokeh' ? 1 : 0.4);
          p.x += Math.sin(now / 4000 + p.ph) * dt * 4;
          if (p.y < -p.r * 2) { p.y = H + p.r * 2; p.x = rnd() * W; }
        }
        const tw = kind === 'stars' ? 0.55 + 0.45 * Math.sin(now / 900 * speed + p.ph) : 1;
        if (kind === 'bokeh') {
          const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
          g.addColorStop(0, rgba(p.col, p.a));
          g.addColorStop(0.7, rgba(p.col, p.a * 0.6));
          g.addColorStop(1, rgba(p.col, 0));
          ctx.fillStyle = g;
        } else ctx.fillStyle = rgba(p.col, p.a * tw);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      if (live && c.isConnected) raf = requestAnimationFrame(draw);
    }
    // Wait until attached, then animate only while attached.
    requestAnimationFrame((now) => { last = now; draw(now); });
    return () => cancelAnimationFrame(raf);
  }

  function buildBackground(t, live) {
    const bg = div('sl-bg');
    if (!t) { bg.style.background = '#000'; return bg; }
    const c1 = t.bgColor || '#000', c2 = t.bgColor2 || c1, acc = t.accentColor || t.refColor || '#ffffff';
    const type = t.bgType || 'color';
    bg.style.setProperty('--sl-speed', String(1 / (t.motionSpeed || 1)));

    if (type === 'gradient') bg.style.background = `linear-gradient(135deg, ${c1}, ${c2})`;
    else if (type === 'mesh' || type === 'motion') {
      bg.style.background =
        `radial-gradient(60% 80% at 15% 20%, ${rgba(c2, 0.9)}, transparent 60%),` +
        `radial-gradient(50% 60% at 85% 85%, ${rgba(acc, 0.35)}, transparent 65%),` +
        `radial-gradient(70% 70% at 80% 10%, ${rgba(mix(c2, acc, 0.4), 0.45)}, transparent 70%), ${c1}`;
    } else bg.style.background = c1;

    if (type === 'motion') {
      const m = t.motion || 'aurora';
      if (m === 'aurora') {
        [[c2, '-10%', '-20%', 'sl-drift-a'], [acc, '45%', '30%', 'sl-drift-b'], [mix(c2, acc, 0.5), '10%', '50%', 'sl-drift-c']]
          .forEach(([col, x, y, anim]) => bg.appendChild(div('sl-blob ' + anim, {
            left: x, top: y, background: `radial-gradient(circle, ${rgba(col, 0.75)}, transparent 65%)`,
          })));
      } else if (m === 'rays') {
        bg.appendChild(div('sl-rays', {
          background: `repeating-conic-gradient(from 0deg at 50% -10%, ${rgba(acc, 0.14)} 0deg 4deg, transparent 4deg 13deg)`,
        }));
        bg.appendChild(div('sl-glow', { background: `radial-gradient(60% 50% at 50% 0%, ${rgba(acc, 0.35)}, transparent 70%)` }));
      } else if (m === 'waves') {
        [[0.35, 'sl-wave-a', 300], [0.25, 'sl-wave-b', 230], [0.18, 'sl-wave-c', 160]].forEach(([a, anim, h]) => {
          const w = div('sl-wave ' + anim, { height: h + 'px' });
          w.innerHTML = `<svg viewBox="0 0 1920 200" preserveAspectRatio="none"><path d="M0 100 C 240 30 480 170 720 100 S 1200 30 1440 100 S 1680 170 1920 100 V200 H0Z" fill="${rgba(mix(c2, acc, a), a + 0.25)}"/></svg>` +
            `<svg viewBox="0 0 1920 200" preserveAspectRatio="none"><path d="M0 100 C 240 30 480 170 720 100 S 1200 30 1440 100 S 1680 170 1920 100 V200 H0Z" fill="${rgba(mix(c2, acc, a), a + 0.25)}"/></svg>`;
          bg.appendChild(w);
        });
      } else if (m === 'bokeh' || m === 'stars') {
        particles(bg, t, m, live);
      }
    }

    if ((type === 'image' || type === 'video') && t.bgMedia) {
      let el;
      if (type === 'video') {
        el = document.createElement('video');
        Object.assign(el, { src: t.bgMedia, autoplay: live, muted: true, loop: true, playsInline: true });
        el.muted = true;
        if (live) el.play().catch(() => {});
      } else {
        el = document.createElement('img');
        el.src = t.bgMedia;
      }
      el.className = 'sl-media';
      bg.appendChild(el);
    }
    if (t.bgDim > 0) bg.appendChild(div('sl-dim', { background: `rgba(0,0,0,${t.bgDim})` }));
    if (t.vignette > 0) bg.appendChild(div('sl-dim', { background: `radial-gradient(ellipse at center, transparent 45%, rgba(0,0,0,${t.vignette}) 100%)` }));
    if (t.grain > 0) bg.appendChild(div('sl-grain', { backgroundImage: GRAIN, opacity: t.grain }));
    if (!live) bg.classList.add('sl-static');
    return bg;
  }

  const SHADOWS = {
    soft: '0 4px 18px rgba(0,0,0,.55), 0 1px 3px rgba(0,0,0,.6)',
    strong: '0 3px 10px rgba(0,0,0,.85), 0 0 2px rgba(0,0,0,.95)',
    glow: '0 0 28px rgba(255,255,255,.28), 0 2px 8px rgba(0,0,0,.5)',
  };

  function buildText(slide, t, stageH) {
    const lower = t.layout === 'lower';
    const wrap = div('sl-text ' + (lower ? 'sl-lower' : 'sl-full'));
    const pad = t.padding ?? 100;
    if (lower) {
      Object.assign(wrap.style, { left: pad + 'px', right: pad + 'px', bottom: Math.round(pad * 0.8) + 'px', maxHeight: Math.round(stageH * 0.36) + 'px', padding: '30px 44px' });
    } else wrap.style.inset = `${pad * 0.8}px ${pad}px`;

    const boxStyle = t.boxStyle || (t.boxOpacity > 0 ? 'solid' : 'none');
    // Full-screen layouts get a card that hugs the text; lower thirds use the whole bar.
    const holder = boxStyle !== 'none' && !lower ? div('sl-card') : wrap;
    if (holder !== wrap) wrap.appendChild(holder);
    if (boxStyle === 'solid') { holder.style.background = rgba(t.boxColor, t.boxOpacity ?? 0.8); holder.style.borderRadius = '22px'; }
    if (boxStyle === 'glass') { holder.classList.add('sl-glass'); holder.style.background = rgba(t.boxColor || '#000000', t.boxOpacity || 0.28); }
    if (holder !== wrap) holder.style.padding = '56px 76px';
    holder.style.alignItems = t.align === 'left' ? 'flex-start' : t.align === 'right' ? 'flex-end' : 'center';

    wrap.style.textAlign = t.align || 'center';
    wrap.style.alignItems = t.align === 'left' ? 'flex-start' : t.align === 'right' ? 'flex-end' : 'center';
    wrap.style.fontFamily = t.fontFamily;
    const sh = t.shadow === true ? 'soft' : t.shadow;
    if (sh && SHADOWS[sh]) wrap.style.textShadow = SHADOWS[sh];

    const body = div('sl-body', {
      color: t.textColor, fontWeight: t.fontWeight || 600,
      lineHeight: String(t.lineHeight || 1.28),
      letterSpacing: (t.letterSpacing || 0) + 'em',
      textTransform: t.textTransform || 'none',
    });
    body.style.setProperty('--sl-num', t.refColor || t.textColor);
    if (slide.html) body.innerHTML = slide.html; else body.textContent = slide.body || '';

    const refStyle = t.refStyle || 'plain';
    const ref = div('sl-ref sl-ref-' + refStyle);
    ref.textContent = slide.ref || '';
    ref.style.color = t.refColor;
    ref.style.setProperty('--sl-ref', t.refColor || '#fff');
    ref.style.fontSize = (t.refSize || 44) + 'px';
    if (!slide.ref) ref.style.display = 'none';

    if (t.refPosition === 'top') { holder.append(ref, body); ref.style.marginBottom = '0.55em'; }
    else { holder.append(body, ref); ref.style.marginTop = '0.7em'; }
    return { wrap, body, ref };
  }

  function fit(wrap, body, ref, t) {
    const max = t.maxFontSize || 80;
    let lo = 18, hi = max, best = lo;
    const fits = () => wrap.scrollHeight <= wrap.clientHeight + 1 && body.scrollWidth <= body.clientWidth + 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      body.style.fontSize = mid + 'px';
      if (fits()) { best = mid; lo = mid + 1; } else hi = mid - 1;
    }
    body.style.fontSize = best + 'px';
    if (ref.style.display !== 'none') ref.style.fontSize = Math.min(t.refSize || 44, Math.max(22, best * 0.8)) + 'px';
  }

  /** mount(container, { live }) — live=false renders a still image (thumbnails). */
  function mount(container, opts = {}) {
    const live = opts.live !== false;
    container.classList.add('sl-root');
    const stage = div('sl-stage');
    container.appendChild(stage);
    const black = div('sl-black');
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
        const nb = buildBackground(t, live);
        stage.insertBefore(nb, stage.firstChild);
        if (bgEl) { const old = bgEl; old.style.opacity = 0; setTimeout(() => old.remove(), 600); }
        bgEl = nb; curBgKey = k;
      }
      if (textEl) {
        const old = textEl;
        textEl = null;
        if (animate) { old.classList.add('sl-leave'); setTimeout(() => old.remove(), 260); } else old.remove();
      }
      if (slide && slide.kind === 'text' && t) {
        const { wrap, body, ref } = buildText(slide, t, stageH);
        const tr = t.transition || 'fade';
        if (animate) wrap.classList.add('sl-enter', 'sl-enter-' + tr);
        stage.appendChild(wrap);
        fit(wrap, body, ref, t);
        textEl = wrap;
        if (animate) requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.remove('sl-enter')));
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
