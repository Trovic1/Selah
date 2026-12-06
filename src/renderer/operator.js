/* Operator window: Bible browser, songs, themes, preview/live, AI detection. */
(async function () {
  const { BOOKS } = window.Books;
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const el = (tag, attrs = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null) continue;
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'html') e.innerHTML = v;
      else e.setAttribute(k, v);
    }
    kids.flat().forEach((c) => c != null && e.append(c));
    return e;
  };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const uid = () => Math.random().toString(36).slice(2, 10);
  const icon = (name, size) => {
    const t = document.createElement('template');
    t.innerHTML = Icons.icon(name, size);
    return t.content.firstChild;
  };
  Icons.hydrate();

  const VERSIONS = [
    { code: 'KJV', name: 'King James Version' },
    { code: 'WEB', name: 'World English Bible' },
    { code: 'ASV', name: 'American Standard Version' },
    { code: 'ESV', name: 'English Standard Version', online: true, keyField: 'esvKey' },
    { code: 'NIV', name: 'New International Version', online: true, keyField: 'apiBibleKey' },
    { code: 'NKJV', name: 'New King James Version', online: true, keyField: 'apiBibleKey' },
    { code: 'NLT', name: 'New Living Translation', online: true },
  ];
  const versionInfo = (code) => VERSIONS.find((v) => v.code === code);

  // ---------------- state ----------------
  const data = await window.api.store.get();
  const S = data.settings;
  const bibles = {};
  const state = {
    version: 'KJV',
    book: 42, chapter: 3,              // what the center list shows
    mode: 'bible',                     // 'bible' | 'song'
    songId: null,
    sel: null,                         // {start, end} verse selection in center list
    preview: null, live: null,         // {meta, slide}
    context: null,                     // parser context for "verse 18" follow-ups
    black: false,
  };

  function saveSettings() { window.api.store.set('settings', S); }
  function saveThemes() { window.api.store.set('themes', data.themes); }
  function saveSongs() { window.api.store.set('songs', data.songs); }

  let toastTimer;
  function toast(msg, err) {
    const t = $('#toast');
    t.replaceChildren(icon(err ? 'circle-alert' : 'check', 16), document.createTextNode(msg));
    t.className = 'toast' + (err ? ' err' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add('hidden'), err ? 6000 : 2500);
  }

  const isAvailable = (code) => {
    const v = versionInfo(code);
    return !!v && (!v.online || !v.keyField || !!(S[v.keyField] || '').trim());
  };

  async function loadBible(code) {
    if (bibles[code]) return bibles[code];
    if (versionInfo(code).online) {
      // Online versions start empty (same shape as the KJV) and fill in a chapter at a time.
      const kjv = await loadBible('KJV');
      bibles[code] = { code, online: true, books: kjv.books.map((b) => b.map(() => null)) };
    } else {
      const r = await fetch(`../../data/bibles/${code.toLowerCase()}.json`);
      bibles[code] = await r.json();
    }
    return bibles[code];
  }
  await loadBible('KJV');
  if (isAvailable(S.version)) { state.version = S.version; await loadBible(state.version); }

  const pending = new Map();
  /** Makes sure a chapter of an online version is downloaded. Returns false if it couldn't be. */
  async function ensureChapter(code, book, chapter) {
    const bib = await loadBible(code);
    if (!bib.online || bib.books[book][chapter - 1]) return true;
    const key = `${code}:${book}:${chapter}`;
    if (!pending.has(key)) {
      pending.set(key, window.api.bible.online(code, book, chapter)
        .then((verses) => { bib.books[book][chapter - 1] = verses; return true; })
        .catch((e) => { toast(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), true); return false; })
        .finally(() => pending.delete(key)));
    }
    return pending.get(key);
  }

  const struct = () => bibles.KJV;
  const chapterCount = (b) => struct().books[b].length;
  const verseCount = (b, c) => (struct().books[b][c - 1] || []).length;
  const validate = (b, c, v) => {
    const ch = struct().books[b] && struct().books[b][c - 1];
    return !!ch && (v == null || (v >= 1 && v <= ch.length));
  };
  const verseText = (code, b, c, v) => (((bibles[code] || struct()).books[b] || [])[c - 1] || [])[v - 1] || '';

  const themeById = (id) => data.themes.find((t) => t.id === id) || data.themes[0];

  // ---------------- slides ----------------
  const bookLabel = (b) => (b === 18 ? 'Psalm' : BOOKS[b].name);

  function scriptureSlide(meta) {
    const code = meta.version || state.version;
    const b = bibles[code] ? code : state.version;
    const from = meta.verse || 1;
    const to = meta.verseEnd || from;
    const ref = `${bookLabel(meta.book)} ${meta.chapter}:${from}${to > from ? '-' + to : ''}`;
    let html = '';
    for (let v = from; v <= to; v++) {
      const t = esc(verseText(b, meta.book, meta.chapter, v) || '(This verse is not included in this translation.)');
      html += (to > from ? `<sup>${v}</sup>` : '') + t + (v < to ? ' ' : '');
    }
    return { kind: 'text', html, ref: `${ref} (${b})`, theme: themeById(S.scriptureTheme) };
  }

  function rangeFits(meta) {
    if (!meta.verseEnd || !S.combineShortRanges) return !meta.verseEnd;
    let len = 0;
    for (let v = meta.verse; v <= meta.verseEnd; v++) len += verseText(state.version, meta.book, meta.chapter, v).length;
    return len <= 420;
  }

  function songSlides(song) {
    return String(song.lyrics || '').replace(/\r\n/g, '\n').split(/\n\s*\n/).map((block) => {
      const lines = block.trim().split('\n');
      let label = '';
      if (/^(verse|chorus|bridge|pre-?chorus|tag|intro|outro|ending|refrain|vamp|coda|interlude)\b[\s\d:.-]*$/i.test(lines[0].trim()) && lines.length > 1) {
        label = lines.shift().trim();
      }
      return { label, text: lines.join('\n').trim() };
    }).filter((s) => s.text);
  }

  function songSlide(song, i) {
    const sl = songSlides(song)[i];
    return { kind: 'text', body: sl ? sl.text : '', ref: '', theme: themeById(S.songTheme) };
  }

  function buildSlide(meta) {
    if (meta.type === 'verse') return scriptureSlide(meta);
    if (meta.type === 'song') {
      const song = data.songs.find((s) => s.id === meta.songId);
      return song ? songSlide(song, meta.index) : null;
    }
    return null;
  }

  function metaLabel(meta) {
    if (!meta) return '';
    if (meta.type === 'verse') {
      const r = `${bookLabel(meta.book)} ${meta.chapter}:${meta.verse}${meta.verseEnd ? '-' + meta.verseEnd : ''}`;
      return `${r} · ${meta.version || state.version}`;
    }
    const song = data.songs.find((s) => s.id === meta.songId);
    return song ? `${song.title} · ${meta.index + 1}/${songSlides(song).length}` : '';
  }

  // ---------------- monitors ----------------
  const previewR = SlideRender.mount($('#previewMon'));
  const liveR = SlideRender.mount($('#liveMon'));
  previewR.show({ kind: 'black' }, { animate: false });
  liveR.show({ kind: 'black' }, { animate: false });

  let previewSeq = 0;
  async function setPreview(meta) {
    const seq = ++previewSeq;
    if (meta && meta.type === 'verse') {
      $('#previewLabel').textContent = 'Loading…';
      const ok = await ensureChapter(state.version, meta.book, meta.chapter);
      if (seq !== previewSeq) return;
      if (!ok) { $('#previewLabel').textContent = metaLabel(state.preview && state.preview.meta); return; }
    }
    if (meta && meta.type === 'verse' && meta.verseEnd && !rangeFits(meta)) meta = { ...meta, verseEnd: null };
    if (meta && meta.type === 'verse') meta = { ...meta, version: state.version };
    const slide = meta ? buildSlide(meta) : null;
    state.preview = meta ? { meta, slide } : null;
    previewR.show(slide || { kind: 'black' });
    $('#previewLabel').textContent = metaLabel(meta);
    markCenter();
  }

  async function goLive(meta) {
    const m = meta || (state.preview && state.preview.meta);
    if (!m) return;
    if (meta && m.type === 'verse' && !(await ensureChapter(m.version || state.version, m.book, m.chapter))) return;
    const slide = meta ? buildSlide(m) : state.preview.slide;
    state.live = { meta: m, slide };
    state.everShown = true;
    state.black = false;
    await window.api.output.show(slide);
    liveR.show(slide);
    $('#liveLabel').textContent = metaLabel(m);
    updateLiveState();
    if (m.type === 'verse') state.context = { book: m.book, chapter: m.chapter };
    markCenter();
  }

  function clearLive() {
    const theme = state.live && state.live.slide && state.live.slide.theme || themeById(S.scriptureTheme);
    const slide = { kind: 'clear', theme };
    state.live = null;
    state.black = false;
    window.api.output.show(slide);
    liveR.show(slide);
    $('#liveLabel').textContent = '';
    updateLiveState();
    markCenter();
  }

  function updateLiveState() {
    const onAir = !!state.live && !state.black;
    $('#liveCard').classList.toggle('is-live', onAir);
    $('#outputPill').classList.toggle('is-live', onAir);
    const badge = $('#liveState');
    badge.className = 'state-badge' + (state.black ? ' black' : '');
    badge.textContent = state.black ? 'BLACK' : state.live ? '' : state.everShown ? 'CLEAR' : 'NOTHING SHOWN';
    badge.classList.toggle('hidden', !badge.textContent);
    $('#blackBtn').classList.toggle('on', state.black);
    $('#blackBtn').setAttribute('aria-pressed', String(state.black));
  }

  function toggleBlack() {
    state.black = !state.black;
    const slide = state.black ? { kind: 'black' } : (state.live ? state.live.slide : { kind: 'clear', theme: themeById(S.scriptureTheme) });
    window.api.output.show(slide);
    liveR.show(slide);
    updateLiveState();
  }

  function stepLive(dir) {
    const cur = state.live ? state.live.meta : state.preview && state.preview.meta;
    if (!cur) return;
    let next = null;
    if (cur.type === 'verse') {
      let { book, chapter } = cur;
      let verse = dir > 0 ? (cur.verseEnd || cur.verse) + 1 : cur.verse - 1;
      if (verse > verseCount(book, chapter)) {
        if (chapter < chapterCount(book)) { chapter++; verse = 1; } else return;
      } else if (verse < 1) {
        if (chapter > 1) { chapter--; verse = verseCount(book, chapter); } else return;
      }
      next = { type: 'verse', book, chapter, verse, verseEnd: null, version: state.version };
      if (state.mode === 'bible' && (state.book !== book || state.chapter !== chapter)) showChapter(book, chapter);
      state.sel = { start: verse, end: verse };
    } else if (cur.type === 'song') {
      const song = data.songs.find((s) => s.id === cur.songId);
      if (!song) return;
      const i = cur.index + dir;
      if (i < 0 || i >= songSlides(song).length) return;
      next = { type: 'song', songId: cur.songId, index: i };
    }
    if (!next) return;
    if (state.live) { setPreview(next).then(() => goLive(next)); } else setPreview(next);
    scrollToCurrent();
  }

  // ---------------- version selector ----------------
  function renderVersions() {
    const seg = $('#versionSeg');
    seg.innerHTML = '';
    VERSIONS.forEach((v) => seg.append(el('button', {
      class: (v.code === state.version ? 'active' : '') + (v.online ? ' online' : '') + (isAvailable(v.code) ? '' : ' needs-key'),
      title: v.name + (v.online ? (isAvailable(v.code) ? ' — online (needs internet)' : ' — add a free API key in Settings to use') : ' — offline'),
      role: 'radio', 'aria-checked': String(v.code === state.version),
      onclick: () => setVersion(v.code),
    }, v.code, v.online ? el('span', { class: 'online-dot', 'aria-hidden': 'true' }) : null)));
  }

  async function setVersion(code, fromAI) {
    if (!isAvailable(code)) {
      if (!fromAI) { toast(`${code} needs a free API key. Add it under Settings → Bible versions.`, true); openSettings('bibles'); }
      return false;
    }
    await loadBible(code);
    state.version = code;
    S.version = code;
    saveSettings();
    renderVersions();
    if (state.mode === 'bible') renderCenter();
    if (state.preview && state.preview.meta.type === 'verse') setPreview({ ...state.preview.meta });
    if (fromAI) toast(`Switched to ${code}`);
    return true;
  }

  // ---------------- Bible browser ----------------
  const ABBR = ['Gen', 'Exo', 'Lev', 'Num', 'Deu', 'Josh', 'Judg', 'Ruth', '1 Sam', '2 Sam', '1 Ki', '2 Ki', '1 Chr', '2 Chr',
    'Ezra', 'Neh', 'Est', 'Job', 'Psa', 'Prov', 'Eccl', 'Song', 'Isa', 'Jer', 'Lam', 'Ezek', 'Dan', 'Hos', 'Joel', 'Amos',
    'Obad', 'Jonah', 'Mic', 'Nah', 'Hab', 'Zeph', 'Hag', 'Zech', 'Mal', 'Matt', 'Mark', 'Luke', 'John', 'Acts', 'Rom',
    '1 Cor', '2 Cor', 'Gal', 'Eph', 'Phil', 'Col', '1 Th', '2 Th', '1 Tim', '2 Tim', 'Titus', 'Phlm', 'Heb', 'Jas',
    '1 Pet', '2 Pet', '1 Jn', '2 Jn', '3 Jn', 'Jude', 'Rev'];
  const abbrev = (name) => ABBR[BOOKS.findIndex((b) => b.name === name)];

  function renderBooks() {
    const GENRES = [[0, 4, 'law', 'Law'], [5, 16, 'history', 'History'], [17, 21, 'poetry', 'Poetry & Wisdom'], [22, 26, 'major', 'Major Prophets'],
      [27, 38, 'minor', 'Minor Prophets'], [39, 42, 'gospel', 'Gospels'], [43, 43, 'history', 'History'], [44, 56, 'paul', "Paul's Letters"],
      [57, 64, 'general', 'General Letters'], [65, 65, 'prophecy', 'Prophecy']];
    const genre = (i) => GENRES.find(([a, b]) => i >= a && i <= b);
    const mk = (b) => el('button', { title: `${b.name} · ${genre(b.index)[3]}`, 'data-book': b.index, 'data-genre': genre(b.index)[2], onclick: () => pickBook(b.index) }, abbrev(b.name));
    $('#otGrid').replaceChildren(...BOOKS.slice(0, 39).map(mk));
    $('#ntGrid').replaceChildren(...BOOKS.slice(39).map(mk));
  }

  function pickBook(b) {
    $('#bookPicker').classList.add('hidden');
    $('#chapterPicker').classList.remove('hidden');
    $('#chapterBook').textContent = BOOKS[b].name;
    const n = chapterCount(b);
    $('#chapterGrid').replaceChildren(...Array.from({ length: n }, (_, i) => el('button', {
      class: state.book === b && state.chapter === i + 1 ? 'cur' : '',
      onclick: () => { showChapter(b, i + 1); state.sel = null; renderCenter(); },
    }, String(i + 1))));
    if (n === 1) showChapter(b, 1);
  }

  $('#backToBooks').onclick = () => {
    $('#chapterPicker').classList.add('hidden');
    $('#bookPicker').classList.remove('hidden');
  };

  function showChapter(book, chapter) {
    state.mode = 'bible';
    state.book = book;
    state.chapter = chapter;
    $$('#chapterGrid button').forEach((b, i) => b.classList.toggle('cur', i + 1 === chapter && $('#chapterBook').textContent === BOOKS[book].name));
    renderCenter();
  }

  function renderCenter() {
    const list = $('#centerList');
    $('#editSong').classList.toggle('hidden', state.mode !== 'song');
    $('#prevChapter').classList.toggle('hidden', state.mode !== 'bible');
    $('#nextChapter').classList.toggle('hidden', state.mode !== 'bible');
    if (state.mode === 'bible') {
      $('#centerTitle').textContent = `${bookLabel(state.book)} ${state.chapter}`;
      const vi = versionInfo(state.version);
      $('#centerSub').textContent = vi.name + (vi.online ? ' · online' : '');
      if (!bibles[state.version].books[state.book][state.chapter - 1]) {
        const want = `${state.version}:${state.book}:${state.chapter}`;
        list.replaceChildren(...Array.from({ length: 6 }, () => el('div', { class: 'verse skeleton' }, el('div', { class: 'n' }), el('div', { class: 't' }))));
        ensureChapter(state.version, state.book, state.chapter).then((ok) => {
          if (`${state.version}:${state.book}:${state.chapter}` !== want || state.mode !== 'bible') return;
          if (ok) renderCenter();
          else list.replaceChildren(emptyState('circle-alert', `Couldn't load ${state.version}`, 'Check the internet connection and API key, or switch to KJV, WEB or ASV.'));
        });
        return;
      }
      const verses = bibles[state.version].books[state.book][state.chapter - 1] || [];
      list.replaceChildren(...verses.map((t, i) => el('div', {
        class: 'verse' + (t ? '' : ' empty'), 'data-v': i + 1,
        onclick: (e) => clickVerse(i + 1, e),
        ondblclick: () => { clickVerse(i + 1, {}).then(() => goLive()); },
      }, el('div', { class: 'n' }, String(i + 1)), el('div', { class: 't' }, t || '(not in this translation)'),
        el('span', { class: 'row-end' }, el('span', { class: 'tag' }),
          el('button', { class: 'row-go', title: 'Show on screen', 'aria-label': `Show verse ${i + 1} on screen`,
            onclick: (e) => { e.stopPropagation(); clickVerse(i + 1, {}).then(() => goLive()); } }, icon('cast', 15))))));
    } else {
      const song = data.songs.find((s) => s.id === state.songId);
      $('#centerTitle').textContent = song ? song.title : 'Song';
      $('#centerSub').textContent = song ? [song.author, song.ccli && `CCLI ${song.ccli}`].filter(Boolean).join(' · ') : '';
      const slides = song ? songSlides(song) : [];
      list.replaceChildren(...slides.map((s, i) => el('div', {
        class: 'slide-card', 'data-i': i,
        onclick: () => setPreview({ type: 'song', songId: song.id, index: i }),
        ondblclick: () => { const m = { type: 'song', songId: song.id, index: i }; setPreview(m); goLive(m); },
      }, el('div', { class: 'lbl' }, el('span', {}, s.label || `Slide ${i + 1}`), el('span', { class: 'tag' })), s.text)));
      if (!slides.length) list.replaceChildren(emptyState('music', 'This song has no lyrics yet.', 'Click "Edit song" to add some.'));
    }
    markCenter();
  }

  async function clickVerse(v, e) {
    if (e.shiftKey && state.sel) {
      const a = Math.min(state.sel.start, v), b = Math.max(state.sel.end, v);
      state.sel = { start: a, end: b };
    } else state.sel = { start: v, end: v };
    await setPreview({ type: 'verse', book: state.book, chapter: state.chapter, verse: state.sel.start, verseEnd: state.sel.end > state.sel.start ? state.sel.end : null });
  }

  function markCenter() {
    const pm = state.preview && state.preview.meta, lm = state.live && state.live.meta;
    if (state.mode === 'bible') {
      $$('#centerList .verse').forEach((d) => {
        const v = +d.dataset.v;
        const inM = (m) => m && m.type === 'verse' && m.book === state.book && m.chapter === state.chapter && v >= m.verse && v <= (m.verseEnd || m.verse);
        d.classList.toggle('preview', inM(pm));
        d.classList.toggle('live', inM(lm));
        d.classList.toggle('sel', !!state.sel && v >= state.sel.start && v <= state.sel.end);
        setTag(d, inM(lm) ? 'live' : inM(pm) ? 'prev' : null);
      });
    } else {
      $$('#centerList .slide-card').forEach((d) => {
        const i = +d.dataset.i;
        const isP = !!pm && pm.type === 'song' && pm.songId === state.songId && pm.index === i;
        const isL = !!lm && lm.type === 'song' && lm.songId === state.songId && lm.index === i;
        d.classList.toggle('preview', isP);
        d.classList.toggle('live', isL);
        setTag(d, isL ? 'live' : isP ? 'prev' : null);
      });
    }
  }

  function setTag(row, kind) {
    const tag = row.querySelector('.tag');
    if (!tag) return;
    tag.className = 'tag' + (kind ? ` row-tag ${kind}` : '');
    tag.textContent = kind === 'live' ? 'Live' : kind === 'prev' ? 'Preview' : '';
  }

  function emptyState(ic, title, hint) {
    return el('div', { class: 'empty-state' }, icon(ic, 22), el('b', {}, title), hint ? el('span', {}, hint) : null);
  }

  function scrollToCurrent() {
    const t = $('#centerList .preview') || $('#centerList .live');
    if (t) t.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function openReference(ref, { preview = true } = {}) {
    showChapter(ref.book, ref.chapter);
    const v = ref.verse || 1;
    state.sel = { start: v, end: ref.verseEnd || v };
    setTimeout(scrollToCurrent, 60);
    if (preview) return setPreview({ type: 'verse', book: ref.book, chapter: ref.chapter, verse: v, verseEnd: ref.verseEnd || null });
    markCenter();
  }

  $('#prevChapter').onclick = () => {
    if (state.chapter > 1) showChapter(state.book, state.chapter - 1);
    else if (state.book > 0) showChapter(state.book - 1, chapterCount(state.book - 1));
  };
  $('#nextChapter').onclick = () => {
    if (state.chapter < chapterCount(state.book)) showChapter(state.book, state.chapter + 1);
    else if (state.book < 65) showChapter(state.book + 1, 1);
  };

  // search box: references or words
  let searchTimer;
  $('#bibleSearch').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 180); });
  $('#bibleSearch').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const ref = RefParser.parseTyped(e.target.value, validate);
      if (ref) { openReference(ref); e.target.select(); $('#searchResults').classList.add('hidden'); }
      else { const first = $('#searchResults .r'); if (first) first.click(); }
      e.preventDefault();
      e.stopPropagation();
    }
    if (e.key === 'Escape') { e.target.value = ''; runSearch(); e.target.blur(); e.stopPropagation(); }
  });

  function runSearch() {
    const q = $('#bibleSearch').value.trim();
    const box = $('#searchResults');
    if (!q) { box.classList.add('hidden'); return; }
    const ref = RefParser.parseTyped(q, validate);
    const items = [];
    if (ref) items.push({ ref, text: verseText(state.version, ref.book, ref.chapter, ref.verse || 1) });
    const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
    if (words.length && q.length >= 3) {
      const B = (bibles[state.version].online ? bibles.KJV : bibles[state.version]).books;
      outer: for (let b = 0; b < B.length; b++) for (let c = 0; c < B[b].length; c++) for (let v = 0; v < B[b][c].length; v++) {
        const t = B[b][c][v].toLowerCase();
        if (words.every((w) => t.includes(w))) {
          items.push({ ref: { book: b, chapter: c + 1, verse: v + 1, label: `${BOOKS[b].name} ${c + 1}:${v + 1}` }, text: B[b][c][v] });
          if (items.length >= 150) break outer;
        }
      }
    }
    const hl = (t) => {
      let s = esc(t);
      words.forEach((w) => { s = s.replace(new RegExp(`(${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'), '<mark>$1</mark>'); });
      return s;
    };
    box.replaceChildren(...(items.length ? items.map((it) => el('div', {
      class: 'r', onclick: () => openReference(it.ref),
      ondblclick: () => { openReference(it.ref).then(() => goLive()); },
      html: `<b>${esc(it.ref.label)}</b>${hl(it.text)}`,
    })) : [el('div', { class: 'muted small empty' }, 'No matches')]));
    box.classList.remove('hidden');
  }

  // ---------------- songs ----------------
  function renderSongs() {
    const q = $('#songSearch').value.trim().toLowerCase();
    const songs = data.songs
      .filter((s) => !q || s.title.toLowerCase().includes(q) || (s.lyrics || '').toLowerCase().includes(q))
      .sort((a, b) => a.title.localeCompare(b.title));
    $('#songList').replaceChildren(...songs.map((s) => el('div', {
      class: 'item' + (state.mode === 'song' && state.songId === s.id ? ' cur' : ''),
      onclick: () => { state.mode = 'song'; state.songId = s.id; renderSongs(); renderCenter(); },
      ondblclick: () => editSong(s.id),
      role: 'option', tabindex: '0', 'aria-selected': String(state.mode === 'song' && state.songId === s.id),
      onkeydown: (e) => { if (e.key === 'Enter') e.currentTarget.click(); },
    }, icon('music', 16), el('span', {}, s.title))));
    if (!songs.length) $('#songList').append(emptyState('music', q ? 'No songs match.' : 'No songs yet.', q ? '' : 'Add one with "New song" or import .txt files.'));
  }
  $('#songSearch').addEventListener('input', renderSongs);

  let editingSong = null;
  function editSong(id) {
    const s = id ? data.songs.find((x) => x.id === id) : { id: uid(), title: '', author: '', ccli: '', lyrics: '' };
    editingSong = { ...s, isNew: !id };
    $('#songDlgTitle').textContent = id ? 'Edit song' : 'New song';
    $('#songTitle').value = s.title; $('#songAuthor').value = s.author || ''; $('#songCcli').value = s.ccli || '';
    $('#songLyrics').value = s.lyrics || '';
    $('#deleteSong').classList.toggle('hidden', !id);
    $('#songDlg').showModal();
    $('#songTitle').focus();
  }
  $('#newSong').onclick = () => editSong(null);
  $('#editSong').onclick = () => state.songId && editSong(state.songId);
  $('#cancelSong').onclick = () => $('#songDlg').close();
  $('#cancelSongX').onclick = () => $('#songDlg').close();
  $('#saveSong').onclick = () => {
    const s = {
      id: editingSong.id, title: $('#songTitle').value.trim() || 'Untitled',
      author: $('#songAuthor').value.trim(), ccli: $('#songCcli').value.trim(), lyrics: $('#songLyrics').value,
    };
    const i = data.songs.findIndex((x) => x.id === s.id);
    if (i >= 0) data.songs[i] = s; else data.songs.push(s);
    saveSongs();
    $('#songDlg').close();
    state.mode = 'song'; state.songId = s.id;
    renderSongs(); renderCenter();
    toast(`Saved "${s.title}"`);
  };
  $('#deleteSong').onclick = () => {
    if (!confirm(`Delete "${editingSong.title}"?`)) return;
    data.songs = data.songs.filter((x) => x.id !== editingSong.id);
    saveSongs();
    $('#songDlg').close();
    if (state.songId === editingSong.id) { state.mode = 'bible'; state.songId = null; }
    renderSongs(); renderCenter();
  };
  $('#importSongs').onclick = async () => {
    const list = await window.api.songs.importFiles();
    list.forEach((s) => data.songs.push({ id: uid(), title: s.title, author: '', ccli: '', lyrics: s.lyrics }));
    if (list.length) { saveSongs(); renderSongs(); toast(`Imported ${list.length} song${list.length > 1 ? 's' : ''}`); }
  };

  // ---------------- themes ----------------
  const SAMPLE = {
    verse: () => ({ kind: 'text', body: 'For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life.', ref: 'John 3:16 (KJV)' }),
    long: () => ({ kind: 'text', html: '<sup>4</sup>Charity suffereth long, and is kind; charity envieth not; charity vaunteth not itself, is not puffed up, <sup>5</sup>Doth not behave itself unseemly, seeketh not her own, is not easily provoked, thinketh no evil; <sup>6</sup>Rejoiceth not in iniquity, but rejoiceth in the truth; <sup>7</sup>Beareth all things, believeth all things, hopeth all things, endureth all things.', ref: '1 Corinthians 13:4-7 (KJV)' }),
    song: () => ({ kind: 'text', body: 'Amazing grace, how sweet the sound\nThat saved a wretch like me\nI once was lost, but now am found\nWas blind, but now I see', ref: '' }),
  };

  const MOTION_NAMES = { aurora: 'Aurora', rays: 'Light rays', bokeh: 'Bokeh', stars: 'Starfield', waves: 'Waves' };
  function themeTag(t) {
    if (t.layout === 'lower') return 'Lower third';
    if (t.bgType === 'motion') return 'Motion · ' + (MOTION_NAMES[t.motion] || 'Aurora');
    return { mesh: 'Mesh gradient', gradient: 'Gradient', image: 'Image', video: 'Video', color: 'Solid' }[t.bgType] || 'Solid';
  }

  function thumb(t, sample = 'verse', liveOnHover = false) {
    const mon = el('div', { class: 'monitor thumb' });
    let r = null, liveR2 = null;
    requestAnimationFrame(() => {
      r = SlideRender.mount(mon, { live: false });
      r.show({ ...SAMPLE[sample](), theme: t }, { animate: false });
    });
    if (liveOnHover && t.bgType === 'motion') {
      const holder = el('div', { class: 'thumb-live' });
      mon.append(holder);
      mon.addEventListener('mouseenter', () => {
        holder.replaceChildren();
        liveR2 = SlideRender.mount(holder);
        liveR2.show({ ...SAMPLE[sample](), theme: t }, { animate: false });
        holder.classList.add('on');
      });
      mon.addEventListener('mouseleave', () => { holder.classList.remove('on'); setTimeout(() => { if (!holder.classList.contains('on')) holder.replaceChildren(); }, 300); });
    }
    return mon;
  }

  function useTheme(t, kind) {
    if (kind === 'scripture') S.scriptureTheme = t.id; else S.songTheme = t.id;
    saveSettings(); renderThemes(); refreshSlides();
    toast(`"${t.name}" is now the ${kind} theme`);
  }

  function renderThemes() {
    const slot = (label, id, kind) => {
      const t = themeById(id);
      return el('div', { class: 'now-using' },
        el('div', { class: 'section-label' }, label),
        el('div', { class: 'theme-card' }, thumb(t, kind === 'songs' ? 'song' : 'verse'),
          el('div', { class: 'meta' }, el('div', { class: 'name-row' }, el('b', {}, t.name),
            el('button', { class: 'icon-btn', 'aria-label': `Edit ${t.name}`, title: 'Edit theme', onclick: () => editTheme(t.id) }, icon('pencil', 16))),
          el('span', { class: 'theme-tag' }, themeTag(t)))));
    };
    $('#themeList').replaceChildren(slot('Scripture theme', S.scriptureTheme, 'scripture'), slot('Song theme', S.songTheme, 'songs'));
    if ($('#galleryDlg').open) renderGallery();
  }

  function renderGallery() {
    $('#galleryGrid').replaceChildren(...data.themes.map((t) => {
      const useS = S.scriptureTheme === t.id, useM = S.songTheme === t.id;
      return el('div', { class: 'g-card' + (useS || useM ? ' in-use' : '') }, thumb(t, t.layout === 'lower' ? 'verse' : 'verse', true),
        el('div', { class: 'g-meta' },
          el('div', { class: 'name-row' }, el('b', {}, t.name),
            useS ? el('span', { class: 'pill gold' }, 'Scripture') : null,
            useM ? el('span', { class: 'pill' }, 'Songs') : null),
          el('span', { class: 'theme-tag' }, themeTag(t)),
          el('div', { class: 'btn-row' }, el('span', { class: 'use-label' }, 'Use for'),
            el('button', { class: 'btn' + (useS ? ' on' : ''), disabled: useS ? '' : null, onclick: () => useTheme(t, 'scripture') }, useS ? 'Scripture ✓' : 'Scripture'),
            el('button', { class: 'btn' + (useM ? ' on' : ''), disabled: useM ? '' : null, onclick: () => useTheme(t, 'song') }, useM ? 'Songs ✓' : 'Songs'),
            el('div', { class: 'spacer' }),
            el('button', { class: 'icon-btn bordered', title: 'Duplicate', 'aria-label': `Duplicate ${t.name}`, onclick: () => duplicateTheme(t) }, icon('plus', 16)),
            el('button', { class: 'icon-btn bordered', title: 'Edit', 'aria-label': `Edit ${t.name}`, onclick: () => editTheme(t.id) }, icon('pencil', 16)))));
    }));
  }

  function duplicateTheme(t) {
    const copy = { ...JSON.parse(JSON.stringify(t)), id: uid(), name: t.name + ' (copy)', builtIn: false };
    data.themes.push(copy);
    saveThemes();
    renderGallery();
    editTheme(copy.id);
  }

  $('#openGallery').onclick = () => { renderGallery(); $('#galleryDlg').showModal(); };
  $('#closeGallery').onclick = () => $('#galleryDlg').close();

  function refreshSlides() {
    if (state.preview) setPreview(state.preview.meta);
  }

  // The first five are bundled with Selah, so they look the same on every computer.
  const FONTS = [['Inter, sans-serif', 'Inter (built in)'], ['Montserrat, sans-serif', 'Montserrat (built in)'],
    ['Lora, serif', 'Lora (built in)'], ['Playfair Display, serif', 'Playfair Display (built in)'], ['Oswald, sans-serif', 'Oswald (built in)'],
    ['Segoe UI, Arial, sans-serif', 'Segoe UI'], ['Arial, sans-serif', 'Arial'], ['Calibri, sans-serif', 'Calibri'],
    ['Georgia, serif', 'Georgia'], ['Times New Roman, serif', 'Times New Roman'], ['Cambria, serif', 'Cambria'],
    ['Trebuchet MS, sans-serif', 'Trebuchet MS'], ['Verdana, sans-serif', 'Verdana'], ['Impact, sans-serif', 'Impact']];
  const FIELDS = [
    ['#General'],
    ['name', 'Name', 'text'],
    [['layout', 'Layout', 'select', [['full', 'Full screen'], ['lower', 'Lower third (bottom bar)']]],
      ['transition', 'Text animation', 'select', [['fade', 'Fade'], ['rise', 'Rise up'], ['blur', 'Soft focus'], ['zoom', 'Zoom']]]],
    ['#Background'],
    ['bgType', 'Background', 'select', [['motion', 'Motion (animated)'], ['mesh', 'Mesh gradient'], ['gradient', 'Linear gradient'], ['color', 'Solid colour'], ['image', 'Image'], ['video', 'Video (loops)']]],
    [['motion', 'Animation', 'select', [['aurora', 'Aurora'], ['rays', 'Light rays'], ['bokeh', 'Bokeh lights'], ['stars', 'Starfield'], ['waves', 'Waves']]],
      ['motionSpeed', 'Speed', 'range', 0.4, 2, 0.1]],
    [['bgColor', 'Base colour', 'color'], ['bgColor2', 'Second colour', 'color']],
    ['accentColor', 'Glow / accent colour', 'color'],
    ['bgMedia', 'Image / video file', 'media'],
    ['bgDim', 'Darken background', 'range', 0, 0.85, 0.05],
    [['vignette', 'Vignette', 'range', 0, 0.8, 0.05], ['grain', 'Film grain', 'range', 0, 0.3, 0.01]],
    ['#Text'],
    ['fontFamily', 'Font', 'font'],
    [['textColor', 'Text colour', 'color'], ['fontWeight', 'Weight', 'select', [['300', 'Light'], ['400', 'Normal'], ['500', 'Medium'], ['600', 'Semi-bold'], ['700', 'Bold'], ['800', 'Extra bold']]]],
    ['maxFontSize', 'Max text size', 'range', 30, 140, 2],
    [['lineHeight', 'Line spacing', 'range', 1, 1.8, 0.02], ['letterSpacing', 'Letter spacing', 'range', -0.03, 0.2, 0.01]],
    [['align', 'Alignment', 'select', [['center', 'Centre'], ['left', 'Left'], ['right', 'Right']]],
      ['textTransform', 'Case', 'select', [['none', 'Normal'], ['uppercase', 'UPPERCASE']]]],
    ['shadow', 'Text shadow', 'select', [['none', 'None'], ['soft', 'Soft'], ['strong', 'Strong'], ['glow', 'Glow']]],
    ['#Reference'],
    [['refStyle', 'Style', 'select', [['plain', 'Plain'], ['pill', 'Pill badge'], ['line', 'Line + caps'], ['caps', 'Small caps']]],
      ['refPosition', 'Position', 'select', [['bottom', 'Below text'], ['top', 'Above text']]]],
    [['refColor', 'Colour', 'color'], ['refSize', 'Size', 'range', 20, 80, 2]],
    ['#Text box'],
    ['boxStyle', 'Box', 'select', [['none', 'None'], ['solid', 'Solid'], ['glass', 'Frosted glass']]],
    [['boxColor', 'Box colour', 'color'], ['boxOpacity', 'Box opacity', 'range', 0, 1, 0.05]],
    ['padding', 'Margins', 'range', 20, 260, 5],
  ];
  // Fields that only make sense for some settings.
  const WHEN = {
    motion: (t) => t.bgType === 'motion', motionSpeed: (t) => t.bgType === 'motion',
    bgColor2: (t) => ['gradient', 'mesh', 'motion'].includes(t.bgType),
    accentColor: (t) => ['mesh', 'motion'].includes(t.bgType),
    bgDim: (t) => ['image', 'video'].includes(t.bgType),
    boxColor: (t) => (t.boxStyle || 'none') !== 'none', boxOpacity: (t) => (t.boxStyle || 'none') !== 'none',
  };
  const REBUILD = new Set(['bgType', 'boxStyle']);

  let editingTheme = null, themeSample = 'verse', themePrev = null;
  function editTheme(id) {
    const t = id ? data.themes.find((x) => x.id === id) : { ...themeById(S.scriptureTheme), id: uid(), name: 'New theme', builtIn: false };
    editingTheme = JSON.parse(JSON.stringify(t));
    editingTheme._new = !id;
    $('#deleteTheme').classList.toggle('hidden', !id || data.themes.length <= 1);
    $('#themeDlgTitle').textContent = id ? `Edit theme — ${t.name}` : 'New theme';
    buildThemeForm();
    $('#themeDlg').showModal();
    if (!themePrev) themePrev = SlideRender.mount($('#themePreview'));
    requestAnimationFrame(updateThemePreview);
  }
  function updateThemePreview() {
    if (themePrev) themePrev.show({ ...SAMPLE[themeSample](), theme: { ...editingTheme } }, { animate: false });
  }
  $$('[data-sample]').forEach((b) => (b.onclick = () => {
    themeSample = b.dataset.sample;
    $$('[data-sample]').forEach((x) => x.classList.toggle('active', x === b));
    updateThemePreview();
  }));

  function field([key, label, type, a, b, c]) {
    const t = editingTheme;
    if (WHEN[key] && !WHEN[key](t)) return null;
    const set = (v) => { t[key] = v; updateThemePreview(); };
    let input;
    if (type === 'text') input = el('input', { value: t[key] ?? '' }), input.oninput = () => set(input.value);
    else if (type === 'color') input = el('input', { type: 'color', value: t[key] || (key === 'accentColor' ? t.refColor : null) || '#000000' }), input.oninput = () => set(input.value);
    else if (type === 'range') {
      input = el('input', { type: 'range', min: a, max: b, step: c, value: t[key] ?? (key === 'motionSpeed' || key === 'lineHeight' ? (key === 'lineHeight' ? 1.28 : 1) : key === 'letterSpacing' ? 0 : a) });
      const fmt = (v) => (key === 'lineHeight' ? v.toFixed(2) : key === 'letterSpacing' ? v.toFixed(2) + 'em' : key === 'motionSpeed' ? v.toFixed(1) + '×' : b <= 1 ? Math.round(v * 100) + '%' : v + 'px');
      const out = el('output', {}, fmt(+input.value));
      input.oninput = () => { set(+input.value); out.textContent = fmt(+input.value); };
      return el('label', { class: 'field' }, el('span', {}, label), el('div', { class: 'range-row' }, input, out));
    } else if (type === 'check') {
      input = el('input', { type: 'checkbox' }); input.checked = !!t[key]; input.onchange = () => set(input.checked);
      return el('label', { class: 'check', style: 'margin-top:26px' }, input, el('span', {}, label));
    } else if (type === 'select') {
      input = el('select', {}, ...a.map(([v, l]) => el('option', { value: v }, l)));
      input.value = String(t[key] === true ? 'soft' : t[key] === false ? 'none' : t[key] ?? a[0][0]);
      input.onchange = () => { set(/^\d+$/.test(input.value) ? +input.value : input.value); if (REBUILD.has(key)) buildThemeForm(); };
    } else if (type === 'font') {
      const known = FONTS.some(([v]) => v === t[key]);
      input = el('select', {}, ...FONTS.map(([v, l]) => el('option', { value: v, style: `font-family:${v}` }, l)),
        known ? null : el('option', { value: t[key] || '' }, t[key] || 'Custom'));
      input.value = t[key] || FONTS[0][0];
      input.onchange = () => set(input.value);
    } else if (type === 'media') {
      if (t.bgType !== 'image' && t.bgType !== 'video') return null;
      const name = el('small', {}, t.bgMedia ? decodeURIComponent(t.bgMedia.split('/').pop()).replace(/^\d+-/, '') : 'No file chosen');
      const btn = el('button', { class: 'btn', type: 'button', onclick: async () => {
        const r = await window.api.media.pick();
        if (r) { t.bgMedia = r.url; t.bgType = r.type; buildThemeForm(); updateThemePreview(); }
      } }, icon('folder-open', 16), 'Choose file');
      return el('div', { class: 'field' }, el('span', {}, label), el('div', { class: 'btn-row' }, btn, name));
    }
    return el('label', { class: 'field' }, el('span', {}, label), input);
  }

  function buildThemeForm() {
    const form = $('#themeForm');
    const sets = [];
    let cur = null;
    for (const f of FIELDS) {
      if (typeof f[0] === 'string' && f[0].startsWith('#')) {
        cur = el('fieldset', {}, el('legend', {}, f[0].slice(1)));
        sets.push(cur);
        continue;
      }
      const node = Array.isArray(f[0]) ? el('div', { class: 'two' }, ...f.map(field).filter(Boolean)) : field(f);
      if (node) cur.append(node);
    }
    form.replaceChildren(...sets);
  }

  $('#newTheme').onclick = () => editTheme(null);
  $('#themeDlg').addEventListener('close', () => { if ($('#galleryDlg').open) renderGallery(); });
  $('#cancelTheme').onclick = () => $('#themeDlg').close();
  $('#cancelThemeX').onclick = () => $('#themeDlg').close();
  $('#saveTheme').onclick = () => {
    const t = { ...editingTheme };
    delete t._new;
    const i = data.themes.findIndex((x) => x.id === t.id);
    if (i >= 0) data.themes[i] = t; else data.themes.push(t);
    saveThemes();
    $('#themeDlg').close();
    renderThemes();
    refreshSlides();
    toast(`Saved "${t.name}"`);
  };
  $('#deleteTheme').onclick = () => {
    if (!confirm(`Delete theme "${editingTheme.name}"?`)) return;
    data.themes = data.themes.filter((x) => x.id !== editingTheme.id);
    if (S.scriptureTheme === editingTheme.id) S.scriptureTheme = data.themes[0].id;
    if (S.songTheme === editingTheme.id) S.songTheme = data.themes[0].id;
    saveThemes(); saveSettings();
    $('#themeDlg').close();
    renderThemes();
    refreshSlides();
  };

  // ---------------- tabs ----------------
  $$('.tabs button').forEach((b) => (b.onclick = () => {
    $$('.tabs button').forEach((x) => { x.classList.toggle('active', x === b); x.setAttribute('aria-selected', String(x === b)); });
    $$('.tab').forEach((t) => t.classList.toggle('hidden', t.id !== 'tab-' + b.dataset.tab));
    if (b.dataset.tab === 'themes') renderThemes();
    if (b.dataset.tab === 'songs') renderSongs();
  }));

  // ---------------- output / displays ----------------
  async function renderDisplays() {
    const displays = await window.api.displays.list();
    const st = await window.api.output.state();
    const sel = $('#displaySel');
    sel.replaceChildren(...displays.map((d) => el('option', { value: d.id }, d.label)));
    const nonPrimary = displays.find((d) => !d.primary);
    sel.value = String(S.outputDisplayId ?? st.displayId ?? (nonPrimary ? nonPrimary.id : displays[0].id));
    const tg = $('#outputToggle');
    tg.setAttribute('aria-checked', String(!!S.outputEnabled));
    tg.querySelector('.switch-text').textContent = S.outputEnabled ? (st.windowed ? 'Window' : 'On') : 'Off';
    tg.title = st.windowed ? 'Only one screen found, so the output is shown in a window. Plug in the HDMI screen.' : 'Turn the output on / off';
  }
  $('#displaySel').onchange = async () => {
    S.outputDisplayId = +$('#displaySel').value;
    saveSettings();
    await window.api.store.set('settings', S);
    await window.api.output.reopen();
    renderDisplays();
  };
  $('#outputToggle').onclick = async () => {
    S.outputEnabled = !S.outputEnabled;
    await window.api.store.set('settings', S);
    await window.api.output.reopen();
    renderDisplays();
  };
  window.api.displays.onChanged(renderDisplays);
  window.api.output.onState(renderDisplays);

  // ---------------- AI listening ----------------
  const transcript = [];
  const suggestions = [];
  let prevChunkText = '';
  let queue = [];
  let busy = false;

  const listener = new AudioListener({
    onLevel: (lvl, speech) => {
      $('#meterFill').style.width = Math.round(lvl * 100) + '%';
      $('#meterFill').classList.toggle('speech', speech);
    },
    onChunk: (wav) => {
      queue.push(wav);
      if (queue.length > 3) queue.splice(0, queue.length - 3); // never fall far behind live speech
      pump();
    },
    getSensitivity: () => S.sensitivity ?? 0.5,
  });

  async function pump() {
    if (busy) return;
    busy = true;
    while (queue.length) {
      const wav = queue.shift();
      try {
        const { text, ms } = await window.api.whisper.transcribe(wav, prevChunkText);
        handleTranscript(cleanText(text), ms);
      } catch (e) {
        addTranscript(`<span class="note">${esc(e.message)}</span>`);
        if (/not running/.test(e.message)) { stopListening(); break; }
      }
    }
    busy = false;
  }

  function cleanText(t) {
    return String(t || '')
      .replace(/\[[^\]]*\]|\([^)]*(music|applause|laugh|silence|inaudible|blank)[^)]*\)/gi, ' ')
      .replace(/\s+/g, ' ').trim();
  }

  function addTranscript(html) {
    transcript.push(html);
    if (transcript.length > 40) transcript.shift();
    const box = $('#transcript');
    box.innerHTML = transcript.length ? transcript.map((h) => `<p>${h}</p>`).join('') : '<p class="placeholder">What the AI hears will appear here.</p>';
    box.scrollTop = box.scrollHeight;
  }

  async function handleTranscript(text) {
    if (!text || /^(thank you\.?|you|\.)$/i.test(text)) return;
    const boundary = prevChunkText.length + 1;
    const combined = (prevChunkText + ' ' + text).trim();
    prevChunkText = text.slice(-200);

    const res = RefParser.parse(combined, { validate, context: state.context });
    // Only act on what is new in this chunk (old text is only there to catch
    // references split across two chunks).
    const newStart = RefParser.normalize(combined.slice(0, boundary)).length;
    const refs = res.refs.filter((r) => r.end > newStart);
    const versions = res.versions.filter((v) => v.end > newStart);

    let html = esc(text);
    const notes = [];

    for (const v of versions) {
      if (!versionInfo(v.code)) notes.push(`${v.code} isn't available — staying on ${state.version}`);
      else if (!isAvailable(v.code)) notes.push(`${v.code} needs an API key (Settings) — staying on ${state.version}`);
      else if (S.autoVersion && v.code !== state.version) { await setVersion(v.code, true); }
    }
    for (const r of refs) {
      html += ` <span class="hit">→ ${esc(r.label.replace(/^Psalms /, 'Psalm '))}</span>`;
      addSuggestion(r);
    }
    if (res.context && refs.length) state.context = res.context;
    notes.forEach((n) => { html += ` <span class="note">(${esc(n)})</span>`; });
    addTranscript(html);
  }

  function addSuggestion(r) {
    const now = Date.now();
    const dupe = suggestions.find((s) => s.label === r.label.replace(/^Psalms /, 'Psalm ') && now - s.time < 45000);
    if (dupe) { dupe.time = now; renderSuggestions(dupe.id); return; }
    const s = { id: uid(), label: r.label.replace(/^Psalms /, 'Psalm '), time: now, contextual: !!r.contextual, ref: { book: r.book, chapter: r.chapter, verse: r.verse, verseEnd: r.verseEnd } };
    suggestions.unshift(s);
    if (suggestions.length > 25) suggestions.pop();
    renderSuggestions(s.id);
    if (S.autoPreview) {
      if (state.mode === 'bible') openReference(s.ref);
      else setPreview({ type: 'verse', book: r.book, chapter: r.chapter, verse: r.verse || 1, verseEnd: r.verseEnd || null });
    }
  }

  function renderSuggestions(freshId) {
    const box = $('#suggestions');
    if (!suggestions.length) {
      box.replaceChildren(emptyState('sparkles', 'No verses detected yet', 'When the preacher mentions a verse, it appears here.'));
      return;
    }
    box.replaceChildren(...suggestions.map((s) => {
      const v = s.ref.verse || 1;
      const txt = verseText(state.version, s.ref.book, s.ref.chapter, v) || verseText('KJV', s.ref.book, s.ref.chapter, v);
      return el('div', { class: 'sug' + (s.id === freshId ? ' fresh' : '') },
        el('div', { class: 'ref' }, s.label,
          s.contextual ? el('span', { class: 'ctx', title: 'Worked out from the chapter that was just read' }, 'Follow-up') : null,
          el('span', { class: 'meta' }, `${state.version} · ${timeAgo(s.time)}`)),
        el('div', { class: 'acts' },
          el('button', { class: 'btn', onclick: () => openReference(s.ref), 'aria-label': `Preview ${s.label}` }, 'Preview'),
          el('button', { class: 'btn primary', onclick: () => { openReference(s.ref).then(() => goLive()); }, 'aria-label': `Show ${s.label} on screen` }, icon('cast', 14), 'Show')),
        el('div', { class: 'txt' }, txt));
    }));
    setTimeout(() => $$('.sug.fresh').forEach((x) => x.classList.remove('fresh')), 4000);
  }

  function timeAgo(t) {
    const s = Math.round((Date.now() - t) / 1000);
    return s < 10 ? 'just now' : s < 60 ? `${s}s ago` : `${Math.round(s / 60)} min ago`;
  }
  setInterval(() => { if (suggestions.length) $$('.sug .meta').forEach((m, i) => { m.textContent = `${state.version} · ${timeAgo(suggestions[i].time)}`; }); }, 15000);

  function setEngineStatus(text, warn) {
    $('#engineStatus').textContent = text;
    $('#engineStatus').classList.toggle('warn', !!warn);
  }

  function setListenState(st, label) {
    const b = $('#listenBtn');
    b.dataset.state = st;
    b.setAttribute('aria-pressed', String(st === 'listening'));
    $('#listenLabel').textContent = label;
    b.querySelector('.listen-icon').innerHTML = Icons.icon(st === 'loading' ? 'audio-lines' : st === 'listening' ? 'mic' : 'mic', 16);
  }

  async function startListening() {
    const models = await window.api.whisper.models();
    const m = models.find((x) => x.name === S.model);
    if (!m || !m.installed) {
      toast('Download a speech model first. Opening setup.', true);
      openSettings();
      return;
    }
    setListenState('loading', 'Starting…');
    try {
      setEngineStatus('Loading speech model…');
      await window.api.whisper.start(S.model);
      await listener.start(S.micDeviceId);
      setListenState('listening', 'Listening');
      setEngineStatus(`Model ${S.model}`);
      addTranscript('<span class="placeholder">Listening…</span>');
    } catch (e) {
      listener.stop();
      setListenState('error', 'Start listening');
      setEngineStatus('Not running', true);
      toast(e.message, true);
    }
  }

  function stopListening() {
    listener.stop();
    queue = [];
    setListenState('idle', 'Start listening');
    setEngineStatus('');
  }

  $('#listenBtn').onclick = () => (listener.running ? stopListening() : startListening());
  window.api.whisper.onEvent((ev) => {
    if (ev.type === 'engine' && ev.state === 'stopped' && listener.running) {
      stopListening();
      toast('The speech engine stopped unexpectedly. See Settings → Advanced → engine log.', true);
    }
    if (ev.type === 'download') updateDownload(ev);
  });

  $('#autoPreview').checked = S.autoPreview !== false;
  $('#autoVersion').checked = S.autoVersion !== false;
  $('#autoPreview').onchange = (e) => { S.autoPreview = e.target.checked; saveSettings(); };
  $('#autoVersion').onchange = (e) => { S.autoVersion = e.target.checked; saveSettings(); };

  // ---------------- settings ----------------
  async function openSettings(section) {
    const mics = await AudioListener.devices();
    $('#micSel').replaceChildren(el('option', { value: '' }, 'System default'), ...mics.map((m) => el('option', { value: m.id }, m.label)));
    $('#micSel').value = S.micDeviceId || '';
    await renderModels();
    $('#sensitivity').value = S.sensitivity ?? 0.5;
    $('#threads').value = S.threads || 0;
    $('#whisperPath').value = S.whisperPath || '';
    $('#combineRanges').checked = !!S.combineShortRanges;
    $('#esvKey').value = S.esvKey || '';
    $('#apiBibleKey').value = S.apiBibleKey || '';
    $('#nivBibleId').value = S.nivBibleId || '';
    $('#nkjvBibleId').value = S.nkjvBibleId || '';
    $('#nltKey').value = S.nltKey || '';
    keyStatus();
    if (!$('#settingsDlg').open) $('#settingsDlg').showModal();
    if (section === 'bibles') $('#setBibles').scrollIntoView({ block: 'start' });
  }

  async function renderModels() {
    const models = await window.api.whisper.models();
    $('#modelSel').replaceChildren(...models.map((m) => el('option', { value: m.name },
      `${m.name} — ${m.size}${m.installed ? ' ✓ installed' : ''}`)));
    $('#modelSel').value = S.model;
    const cur = models.find((m) => m.name === S.model) || models[0];
    $('#modelInfo').innerHTML = `${esc(cur.note)}<br>` + (cur.installed
      ? '<span class="ok">Installed and ready.</span>'
      : `Not downloaded yet: ${esc(cur.size)}, needs internet once.`);
    const dl = $('#downloadModel');
    dl.disabled = cur.installed || cur.downloading;
    dl.lastChild.textContent = cur.downloading ? 'Downloading…' : cur.installed ? 'Downloaded' : `Download (${cur.size})`;
    updateSetupCard(models);
  }

  async function updateSetupCard(models) {
    models = models || await window.api.whisper.models();
    const ready = models.some((m) => m.name === S.model && m.installed);
    $('#stepModel').classList.toggle('done', ready);
    $('#stepInput').classList.toggle('done', !!S.micDeviceId);
    $('#aiSetup').classList.toggle('hidden', ready);
  }
  $('#openSetup').onclick = () => openSettings();

  function updateDownload(ev) {
    const bar = $('#downloadProgress');
    if (ev.error) { bar.classList.add('hidden'); toast('Download failed: ' + ev.error, true); renderModels(); return; }
    bar.classList.remove('hidden');
    bar.firstElementChild.style.width = ev.total ? (100 * ev.got / ev.total).toFixed(1) + '%' : '50%';
    if (ev.done) { bar.classList.add('hidden'); toast(`Model ${ev.name} downloaded`); renderModels(); }
  }

  $('#settingsBtn').onclick = openSettings;
  $('#closeSettings').onclick = () => $('#settingsDlg').close();
  $('#closeSettingsX').onclick = () => $('#settingsDlg').close();
  $('#settingsDlg').addEventListener('close', () => updateSetupCard());
  $('#micSel').onchange = (e) => { S.micDeviceId = e.target.value; saveSettings(); updateSetupCard(); if (listener.running) listener.start(S.micDeviceId); };
  $('#modelSel').onchange = async (e) => {
    S.model = e.target.value; saveSettings(); renderModels();
    if (listener.running) { stopListening(); toast('Model changed — press Start listening again.'); }
  };
  $('#downloadModel').onclick = async () => {
    $('#downloadModel').disabled = true;
    $('#downloadModel').lastChild.textContent = 'Downloading…';
    try { await window.api.whisper.download(S.model); } catch {}
    renderModels();
  };
  $('#importModel').onclick = async () => { await window.api.whisper.importModel(S.model); renderModels(); };
  $('#sensitivity').oninput = (e) => { S.sensitivity = +e.target.value; saveSettings(); };
  $('#threads').onchange = (e) => { S.threads = +e.target.value || 0; saveSettings(); };
  $('#whisperPath').onchange = (e) => { S.whisperPath = e.target.value.trim(); saveSettings(); };
  $('#pickWhisper').onclick = async () => {
    const p = await window.api.whisper.pickBinary();
    if (p) { $('#whisperPath').value = p; S.whisperPath = p; saveSettings(); }
  };
  $('#showLog').onclick = async () => {
    $('#engineLog').textContent = (await window.api.whisper.log()) || '(empty)';
    $('#engineLog').classList.toggle('hidden');
  };
  const STATUS_EL = { ESV: '#esvStatus', NIV: '#nivStatus', NKJV: '#nivStatus', NLT: '#nltStatus' };
  function keyStatus(code, text, kind) {
    const set = (id, has, none = 'Not set up') => { const e = $(id); e.textContent = has ? 'Key saved' : none; e.className = 'key-status' + (has ? ' ok' : ''); };
    set('#esvStatus', !!(S.esvKey || '').trim());
    set('#nivStatus', !!(S.apiBibleKey || '').trim());
    set('#nltStatus', !!(S.nltKey || '').trim(), 'Free tier');
    if (code) { const e = $(STATUS_EL[code]); e.textContent = text; e.className = 'key-status ' + kind; }
  }
  const saveKey = (field) => (e) => { S[field] = e.target.value.trim(); saveSettings(); keyStatus(); renderVersions(); };
  $('#esvKey').onchange = saveKey('esvKey');
  $('#apiBibleKey').onchange = saveKey('apiBibleKey');
  $('#nltKey').onchange = saveKey('nltKey');
  $('#nivBibleId').onchange = (e) => { S.nivBibleId = e.target.value.trim(); saveSettings(); };
  $('#nkjvBibleId').onchange = (e) => { S.nkjvBibleId = e.target.value.trim(); saveSettings(); };
  async function testKey(code) {
    for (const f of ['esvKey', 'apiBibleKey', 'nltKey', 'nivBibleId', 'nkjvBibleId']) S[f] = $('#' + f).value.trim();
    await window.api.store.set('settings', S);
    renderVersions();
    keyStatus(code, 'Testing…', '');
    try {
      const v = await window.api.bible.test(code);
      keyStatus(code, 'Working ✓', 'ok');
      toast(`${code} works: "${String(v).slice(0, 60)}…"`);
    } catch (e) {
      keyStatus(code, 'Failed', 'err');
      toast(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), true);
    }
  }
  $('#testEsv').onclick = () => testKey('ESV');
  $('#testNiv').onclick = () => testKey('NIV');
  $('#testNkjv').onclick = () => testKey('NKJV');
  $('#testNlt').onclick = () => testKey('NLT');
  $('#combineRanges').onchange = (e) => { S.combineShortRanges = e.target.checked; saveSettings(); };

  // ---------------- buttons & keyboard ----------------
  $('#goLive').onclick = () => goLive();
  $('#clearBtn').onclick = clearLive;
  $('#blackBtn').onclick = toggleBlack;
  $('#prevBtn').onclick = () => stepLive(-1);
  $('#nextBtn').onclick = () => stepLive(1);

  // A mouse click shouldn't leave focus on a button: otherwise the next Enter
  // presses that button instead of putting the preview live. Keyboard focus is kept.
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('button, summary');
    if (b && e.detail > 0 && !b.closest('dialog')) b.blur();
  });

  document.addEventListener('keydown', (e) => {
    if ($$('dialog[open]').length) return;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    const onButton = /^(BUTTON|SUMMARY)$/.test(document.activeElement.tagName) || document.activeElement.getAttribute('role') === 'option';
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      $$('.tabs button')[0].click();
      $('#bibleSearch').focus(); $('#bibleSearch').select();
      return;
    }
    if (typing) return;
    if ((e.key === 'Enter' || e.key === ' ') && onButton) return;
    if (e.key === 'Enter') { e.preventDefault(); goLive(); }
    else if (e.key === 'Escape') clearLive();
    else if (e.key.toLowerCase() === 'b') toggleBlack();
    else if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); stepLive(1); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') { e.preventDefault(); stepLive(-1); }
  });

  // ---------------- start ----------------
  renderVersions();
  renderBooks();
  showChapter(42, 3);
  renderDisplays();
  renderSuggestions();
  $('#transcript').innerHTML = '<p class="placeholder">What the AI hears will appear here.</p>';
  updateSetupCard();
  updateLiveState();
  // Preload the other versions in the background so switching is instant.
  setTimeout(() => VERSIONS.filter((v) => !v.online).forEach((v) => loadBible(v.code)), 800);
  window.__app = { state, setPreview, goLive, handleTranscript, openReference, setVersion, suggestions };
})();
