(() => {
  const $ = (s) => document.querySelector(s);

  // Theme toggle removed — theme is fixed to dark.

  // Mobile hamburger menu
  const hamburger = document.getElementById('navHamburger');
  const mobileMenu = document.getElementById('mobileMenu');
  if (hamburger && mobileMenu) {
    hamburger.addEventListener('click', () => {
      const isOpen = mobileMenu.classList.toggle('open');
      hamburger.classList.toggle('active');
      hamburger.setAttribute('aria-expanded', isOpen);
      mobileMenu.setAttribute('aria-hidden', !isOpen);
      document.body.style.overflow = isOpen ? 'hidden' : '';
    });
    mobileMenu.querySelectorAll('a').forEach((a) => {
      a.addEventListener('click', () => {
        mobileMenu.classList.remove('open');
        hamburger.classList.remove('active');
        hamburger.setAttribute('aria-expanded', 'false');
        mobileMenu.setAttribute('aria-hidden', 'true');
        document.body.style.overflow = '';
      });
    });
  }

  // Background music — subtle, quiet, on/off via nav button
  const bgMusic = $('#bgMusic');
  const soundBtn = $('#navSound');
  const soundIcon = $('#navSoundIcon');
  if (bgMusic && soundBtn) {
    bgMusic.volume = 0.12; // barely audible
    soundBtn.addEventListener('click', () => {
      if (bgMusic.paused) {
        bgMusic.play().then(() => {
          soundBtn.classList.add('playing');
          soundIcon.textContent = '\u23F8';
        }).catch(() => {});
      } else {
        bgMusic.pause();
        soundBtn.classList.remove('playing');
        soundIcon.textContent = '\u266B';
      }
    });
  }

  // Nav backdrop on scroll
  const nav = document.querySelector('.nav');
  const onScroll = () => nav.classList.toggle('scrolled', window.scrollY > 20);
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });

  // Editorial grid — photos of varying sizes
  const IMG_COUNT = 24;
  const GALLERY_V = 3;
  const titles = [
    'Feeding Hour', 'First Bite', 'The Hollow Ones', 'Patient Zero', 'Night of the Dead',
    'Rot & Rebirth', 'The Crawl', 'Empty Streets', 'Last Standing', 'The Bridge',
    'Twilight of the Undead', 'Into the Horde', 'Cold Grave', 'The Return', 'Bright Rot',
    'Bone Parade', 'The Procession', 'Grave Bloom', 'Carnival of Flesh', 'Silent Choir',
    'Dust & Teeth', 'Second Death', 'The Watchers', 'Mouth of Night'
  ];
  const srcOf = (i) => `images/z${String(i + 1).padStart(2, '0')}.webp?v=${GALLERY_V}`;

  const stage = $('#editStage');
  const grid = document.createElement('div');
  grid.className = 'edit-grid';
  stage.appendChild(grid);

  // The grid used to ship one 480w preview and let retina screens fall back to the
  // 768w full-size file (110-145 KB each). AVIF at the same visual quality is roughly
  // half the bytes, and three tiers (360/480/768) mean every screen picks the file it
  // actually needs instead of always reaching for the biggest one.
  const stemOf = (i) => `z${String(i + 1).padStart(2, '0')}`;
  const avifAt = (i, w) => `images/sm/${stemOf(i)}-${w}.avif?v=${GALLERY_V}`;
  const avifFull = (i) => `images/avif/${stemOf(i)}-768.avif?v=${GALLERY_V}`;
  const webpAt = (i, w) => `images/sm/${stemOf(i)}-${w}.webp?v=${GALLERY_V}`;
  const SIZES = '(max-width: 480px) 46vw, (max-width: 820px) 47vw, (max-width: 1440px) 31vw, 444px';

  // ordered list of gallery items, used by the lightbox to page between photos
  const gallery = [];

  for (let i = 0; i < IMG_COUNT; i++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'card edit-card';
    btn.setAttribute('aria-label', `Open photo: ${titles[i]}`);
    const eager = i < 3 ? 'eager' : 'lazy';
    const fetchPrio = i < 3 ? 'high' : 'low';
    btn.innerHTML = `
      <picture>
        <source type="image/avif" media="(max-width: 480px)" srcset="${avifAt(i, 360)} 360w, ${avifAt(i, 480)} 480w" sizes="46vw" />
        <source type="image/avif" srcset="${avifAt(i, 360)} 360w, ${avifAt(i, 480)} 480w, ${avifFull(i)} 768w" sizes="${SIZES}" />
        <img src="${webpAt(i, 480)}" srcset="${webpAt(i, 360)} 360w, ${webpAt(i, 480)} 480w, ${srcOf(i)} 768w" sizes="${SIZES}" alt="" width="768" height="1376" loading="${eager}" fetchpriority="${fetchPrio}" decoding="async" data-full="${srcOf(i)}" />
      </picture>
    `;
    grid.appendChild(btn);
    gallery.push({ src: srcOf(i), alt: titles[i] });
  }

  // Hover distortion on cards (2D port of experiment-space shader — applied to the card itself)
  const prefersFine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const isTouchDevice = /Android|iPhone|iPad|iPod|webOS|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) || navigator.maxTouchPoints > 1;
  const isNarrow = () => window.innerWidth <= 820;
  if (prefersFine) {
    const easeSmooth = (a, b, x) => {
      const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const DUR = 520;

    document.querySelectorAll('#featured .card').forEach((card) => {
      const img = card.querySelector('img');
      const canvas = document.createElement('canvas');
      canvas.className = 'card-effect';
      canvas.setAttribute('aria-hidden', 'true');
      card.appendChild(canvas);
      const ctx = canvas.getContext('2d');
      const src = document.createElement('canvas');
      const sctx = src.getContext('2d');
      let raf = 0, running = false;
      let p = 0, startT = 0, ready = false;

      // Full-res copy for the hover distortion. It is kept in a detached Image instead
      // of being written back into the grid <img>: a <picture> with a matching <source>
      // ignores img.src, so swapping src no longer changes what is on screen.
      const fullSrc = img.dataset.full || img.currentSrc || img.src;
      let fullImg = null, fullLoading = false;
      const ensureFull = () => {
        if (fullImg && fullImg.naturalWidth) return Promise.resolve(true);
        if (!fullSrc || fullLoading) return Promise.resolve(false);
        fullLoading = true;
        return new Promise((resolve) => {
          const hi = new Image();
          hi.decoding = 'async';
          hi.onload = () => { fullImg = hi; fullLoading = false; resolve(true); };
          hi.onerror = () => { fullLoading = false; resolve(false); };
          hi.src = fullSrc;
        });
      };

      const measure = () => {
        const r = card.getBoundingClientRect();
        canvas.width = Math.max(1, Math.round(r.width * dpr));
        canvas.height = Math.max(1, Math.round(r.height * dpr));
        src.width = canvas.width;
        src.height = canvas.height;
      };

      const sample = () => {
        measure();
        const source = (fullImg && fullImg.naturalWidth) ? fullImg : img;
        if (!source.complete || !source.naturalWidth) { ready = false; return false; }
        sctx.setTransform(1, 0, 0, 1, 0, 0);
        sctx.clearRect(0, 0, src.width, src.height);
        const ir = source.naturalWidth / source.naturalHeight;
        const cr = src.width / src.height;
        let dw = src.width, dh = src.height, dx = 0, dy = 0;
        if (ir > cr) { dw = src.height * ir; dh = src.height; dx = (src.width - dw) / 2; }
        else { dw = src.width; dh = src.width / ir; dy = (src.height - dh) / 2; }
        sctx.drawImage(source, dx, dy, dw, dh);
        ready = true;
        return true;
      };

      const draw = (now) => {
        const W = canvas.width, H = canvas.height;
        const tile = Math.max(10, Math.round(Math.min(W, H) / dpr / 26)) * dpr;
        const cols = Math.ceil(W / tile), rows = Math.ceil(H / tile);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, W, H);
        const pp = easeSmooth(0, 1, p);
        const time = now * 0.001;
        const amt = Math.sin(pp * Math.PI) * 0.045;
        for (let r = 0; r < rows; r++) {
          const v = (r * tile + tile / 2) / H;
          const dy = r * tile;
          for (let c = 0; c < cols; c++) {
            const u = (c * tile + tile / 2) / W;
            const dmx = c * tile;
            const waves = Math.sin(v * 28 + time * 2) * Math.sin(u * 10 - time * 1.3);
            const sx = (u + waves * amt) * W - tile / 2;
            const sy = (v + waves * amt * 0.6) * H - tile / 2;
            ctx.drawImage(src, sx, sy, tile, tile, dmx, dy, tile, tile);
          }
        }
      };

      const tick = (now) => {
        if (!running) { raf = 0; return; }
        const k = Math.min(1, (now - startT) / DUR);
        p = easeSmooth(0, 1, k);
        draw(now);
        if (k >= 1) {
          running = false;
          raf = 0;
        } else {
          raf = requestAnimationFrame(tick);
        }
      };

      const enter = () => {
        // A lazy card may not have its grid image yet; that load is unavoidable, but
        // the timer must start when the effect actually starts, not at mouseenter.
        if (!(img.complete && img.naturalWidth)) {
          img.addEventListener('load', () => {
            if (card.matches(':hover') || card.matches(':focus-within')) enter();
          }, { once: true });
          return;
        }
        // Start from the image already shown in the grid — waiting for the full-res
        // copy used to delay the effect by the whole download and left startT so far
        // in the past that the first frame was already the last one (zero amplitude).
        if (!ready && !sample()) return;
        stop();
        running = true;
        p = 0;
        startT = performance.now();
        canvas.style.opacity = '1';
        raf = requestAnimationFrame(tick);
        // Swap in the sharper full-res copy in the background, without holding the
        // animation. If it lands after the run, the next hover picks it up.
        if (!(fullImg && fullImg.naturalWidth)) {
          ensureFull().then(() => {
            if (fullImg && fullImg.naturalWidth && running) sample();
            else ready = false;
          });
        }
      };

      const leave = () => {
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        running = false;
        canvas.style.opacity = '0';
        // Free the backing store. Keeping one full-size canvas per card alive after a
        // hover pass costs ~100 MB on a Retina display for no visible benefit — the
        // next hover re-samples the image.
        canvas.width = 0;
        canvas.height = 0;
        src.width = 0;
        src.height = 0;
        ready = false;
      };

      const stop = () => { if (raf) cancelAnimationFrame(raf); raf = 0; running = false; };

      card.addEventListener('mouseenter', enter);
      card.addEventListener('focus', enter);
      card.addEventListener('mouseleave', leave);
      card.addEventListener('blur', leave);
      card.addEventListener('touchstart', stop, { passive: true });
      window.addEventListener('resize', () => { if (canvas.width && !running) sample(); });
    });
  }

  // --- Forever dripping blood (ambient background layer over the whole site) ---
  const forever = (() => {
    const cv = document.createElement('canvas');
    cv.className = 'forever-blood';
    cv.setAttribute('aria-hidden', 'true');
    document.body.appendChild(cv);
    const cx = cv.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let W = 0, H = 0, raf = 0;
    const drips = [];
    const MAXD = 220;

    const size = () => {
      W = cv.width = Math.max(1, Math.round(window.innerWidth * dpr));
      H = cv.height = Math.max(1, Math.round(window.innerHeight * dpr));
    };

    const make = (fromTop) => {
      const dense = isTouchDevice || isNarrow(); // on touch/mobile or narrow viewport: heavier ambient rain
      return {
        x: Math.random() * W,
        y: fromTop ? -Math.random() * H * 0.4 : Math.random() * H,
        vx: (Math.random() - 0.5) * 0.8,
        vy: (dense ? 0.7 : 0.5) + Math.random() * 1.6,
        r: (Math.random() * 3 + 2) * dpr * 0.6 * (dense ? 1.25 : 1),
        phase: Math.random() * Math.PI * 2,
        wob: (Math.random() * 1.1 + 0.2) * dpr,
        alpha: (dense ? 0.22 : 0.15) + Math.random() * 0.45
      };
    };

    const seeded = () => {
      const dense = isTouchDevice || isNarrow();
      const n = Math.round(W ? Math.min(MAXD, W / (dense ? 16 : 22 * dpr)) : 40);
      drips.length = 0;
      for (let i = 0; i < n; i++) drips.push(make(true));
    };

    const step = () => {
      const t = performance.now() * 0.001;
      for (let i = drips.length - 1; i >= 0; i--) {
        const d = drips[i];
        d.vy += 0.03;
        d.y += d.vy;
        d.x += d.vx + Math.sin(t * 2 + d.phase) * d.wob * 0.02;
        if (d.y > H + d.r * 4) { drips[i] = make(true); }
        // occasional bleed trail
        if (Math.random() < 0.004 && drips.length < MAXD) {
          drips.push({ x: d.x, y: d.y - d.r, vx: (Math.random() - 0.5) * 0.5, vy: 0.3 + Math.random(),
            r: d.r * 0.6, phase: Math.random() * Math.PI * 2, wob: d.wob * 0.5, alpha: d.alpha * 0.7 });
        }
      }
    };

    const draw = () => {
      cx.setTransform(1, 0, 0, 1, 0, 0);
      cx.clearRect(0, 0, W, H);
      const t = performance.now() * 0.001;
      for (let i = 0; i < drips.length; i++) {
        const d = drips[i];
        const wobx = Math.sin(t * 3 + d.phase) * d.wob;
        cx.globalAlpha = d.alpha;
        cx.fillStyle = '#a01416';
        cx.beginPath();
        cx.ellipse(d.x + wobx, d.y, d.r * 0.5, d.r, 0, 0, Math.PI * 2);
        cx.fill();
        // thin dripline tail
        cx.globalAlpha = d.alpha * 0.5;
        cx.beginPath();
        cx.rect(d.x + wobx - d.r * 0.14, d.y - d.r * 2.4, d.r * 0.28, d.r * 2);
        cx.fill();
      }
      cx.globalAlpha = 1;
    };

    const loop = () => {
      step();
      draw();
      raf = requestAnimationFrame(loop);
    };

    const init = () => {
      size();
      seeded();
      if (!raf) raf = requestAnimationFrame(loop);
    };

    window.addEventListener('resize', () => { size(); seeded(); });

    return { init };
  })();
  forever.init();

  // --- Constant blood stream from the cursor (always, over the whole page) ---
  const cursorBlood = (() => {
    if (isTouchDevice || isNarrow()) return {}; // no cursor blood on touch/mobile or narrow viewport
    const cv = document.createElement('canvas');
    cv.className = 'cursor-blood';
    cv.setAttribute('aria-hidden', 'true');
    document.body.appendChild(cv);
    const cx = cv.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let W = 0, H = 0, raf = 0;
    let mx = -999, my = -999, acc = 0;
    const drops = [];
    const MAX = 160;
    let needsClear = false;

    const size = () => {
      W = cv.width = Math.max(1, Math.round(window.innerWidth * dpr));
      H = cv.height = Math.max(1, Math.round(window.innerHeight * dpr));
    };

    const spawn = (x, y) => {
      if (drops.length >= MAX) return;
      drops.push({
        x: x * dpr,
        y: y * dpr,
        vx: (Math.random() - 0.5) * 1.8,
        vy: 0.8 + Math.random() * 1.2,
        r: (Math.random() * 5 + 5) * dpr * 0.5,
        phase: Math.random() * Math.PI * 2,
        wob: (Math.random() * 0.7 + 0.2) * dpr,
        grav: 0.05 + Math.random() * 0.1,
        life: 1
      });
    };

    window.addEventListener('mousemove', (e) => {
      mx = e.clientX; my = e.clientY;
    }, { passive: true });

    const step = () => {
      if (isNarrow()) { drops.length = 0; return; } // stop and clear on narrow viewport
      const now = performance.now();
      if (mx > -100) {
        acc += 1;
        if (acc >= 2) {
          acc = 0;
          spawn(mx, my);
        }
      }
      for (let i = drops.length - 1; i >= 0; i--) {
        const d = drops[i];
        d.vy += d.grav;
        d.y += d.vy;
        d.x += d.vx;
        d.life -= 0.008;
        if (d.y > H + d.r * 4 || d.life <= 0) { drops.splice(i, 1); }
      }
    };

    const draw = () => {
      // Nothing on screen and nothing to erase: skip the full-viewport clear that
      // would otherwise run every frame for the whole session.
      if (!drops.length) {
        if (!needsClear) return;
        cx.setTransform(1, 0, 0, 1, 0, 0);
        cx.clearRect(0, 0, W, H);
        needsClear = false;
        return;
      }
      needsClear = true;
      cx.setTransform(1, 0, 0, 1, 0, 0);
      cx.clearRect(0, 0, W, H);
      const t = performance.now() * 0.001;
      for (let i = 0; i < drops.length; i++) {
        const d = drops[i];
        const wobx = Math.sin(t * 5 + d.phase) * d.wob;
        // pooling at spawn point (leader + trail)
        cx.fillStyle = '#a01416';
        cx.beginPath();
        cx.ellipse(d.x + wobx, d.y, d.r * 0.5, d.r, 0, 0, Math.PI * 2);
        cx.fill();
        cx.globalAlpha = 0.6;
        cx.beginPath();
        cx.rect(d.x + wobx - d.r * 0.14, d.y - d.r * 2.2, d.r * 0.28, d.r * 2);
        cx.fill();
        cx.globalAlpha = 1;
      }
    };

    const loop = () => {
      const narrow = isNarrow();
      cv.style.display = narrow ? 'none' : '';
      step();
      draw();
      raf = requestAnimationFrame(loop);
    };

    size();
    raf = requestAnimationFrame(loop);
    window.addEventListener('resize', size);

    return {};
  })();

  // Scroll reveal.
  // Photos used to fade in over 2.3s behind a blur filter, and the stagger grew with
  // the card's index in the whole grid (0.12s x 23 = 2.8s before the last cards even
  // started) — that is what made the gallery feel like it was crawling. Cards now get
  // a short, filter-free fade, staggered per row instead of per grid.
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      const el = e.target;
      const isCard = el.classList.contains('card');
      const d = parseFloat(isCard ? el.dataset.stagger : el.dataset.revealDelay) || 0;
      el.style.transition = isCard
        ? 'opacity .8s ease-out, transform 1.1s cubic-bezier(.22,.85,.3,1)'
        : 'opacity 2.1s cubic-bezier(.19,.7,.22,1), transform 2.3s cubic-bezier(.19,.7,.22,1), filter 2.1s ease';
      el.style.transitionDelay = d + 's';
      el.style.opacity = '1';
      el.style.transform = isCard ? 'translate3d(0,0,0)' : '';
      el.style.filter = isCard ? 'none' : 'blur(0)';
      io.unobserve(el);
    });
  }, { threshold: 0.01, rootMargin: '0px' });

  // Start downloading/decoding a preview ~600px before its card scrolls in, so the
  // fade reveals a ready photo instead of a black box.
  // Decoding is queued two-at-a-time in idle time: decoding a batch of AVIF photos in
  // one frame is what causes the remaining scroll hitches.
  const warmQueue = [];
  let warmScheduled = false;
  const scheduleWarm = () => {
    if (warmScheduled) return;
    warmScheduled = true;
    if (window.requestIdleCallback) requestIdleCallback(pumpWarm, { timeout: 600 });
    else setTimeout(pumpWarm, 90);
  };
  const pumpWarm = () => {
    warmScheduled = false;
    for (let i = 0; i < 2 && warmQueue.length; i++) {
      const im = warmQueue.shift();
      if (im && im.decode) im.decode().catch(() => {});
    }
    if (warmQueue.length) scheduleWarm();
  };
  const warmIO = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      const img = e.target.querySelector('img');
      if (img) { warmQueue.push(img); scheduleWarm(); }
      warmIO.unobserve(e.target);
    });
  }, { rootMargin: '600px 0px 600px 0px' });

  let cardIdx = 0;
  document.querySelectorAll('.hero-kicker, .hero-title, .hero-foot, .section-head, .section-title, blockquote, .quote-author, .card, .studio-col, .studio-visual, .contact-mail').forEach((el, i) => {
    const isCard = el.classList.contains('card');
    el.style.opacity = '0';
    el.style.transform = `translateY(${isCard ? (window.innerWidth <= 820 ? 52 : 94) : 80}px)`;
    if (!isCard) el.style.filter = 'blur(.6px)';
    if (isCard) {
      el.dataset.stagger = ((cardIdx % 3) * 0.1).toFixed(2);
      cardIdx++;
      warmIO.observe(el);
    } else {
      el.dataset.revealDelay = ((i % 4) * 0.07).toFixed(2);
    }
    io.observe(el);
  });

  // Smooth anchor offset for fixed nav
  document.querySelectorAll('a[href^="#"]').forEach((a) => {
    if (a.classList.contains('card')) return;
    a.addEventListener('click', (e) => {
      const t = document.querySelector(a.getAttribute('href'));
      if (!t) return;
      e.preventDefault();
      smoothScrollTo(t);
    });
  });

  // Buttery smooth scroll (custom eased rAF animation, offset for fixed nav)
  let scrollAnim = null;
  function smoothScrollTo(target) {
    const top = target.getBoundingClientRect().top + window.pageYOffset - 0;
    const from = window.pageYOffset;
    const dist = top - from;
    const dur = 500;
    let start = null;
    cancelAnimationFrame(scrollAnim);
    const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
    const step = (ts) => {
      if (start === null) start = ts;
      const p = Math.min((ts - start) / dur, 1);
      window.scrollTo({ top: from + dist * ease(p), behavior: 'instant' });
      if (p < 1) scrollAnim = requestAnimationFrame(step);
    };
    scrollAnim = requestAnimationFrame(step);
  }

  // Parallax: hero content + 3D head drift on scroll, subtle parallax on studio photo
  const heroContent = document.querySelector('.hero-content');
  const head3d = document.querySelector('.head3d');
  const parallaxEls = document.querySelectorAll('[data-parallax]');
  const parallaxCfg = [];
  const vhCache = { v: window.innerHeight };
  parallaxEls.forEach((el) => {
    const rect = el.getBoundingClientRect();
    const mid = rect.top + window.pageYOffset + rect.height / 2;
    parallaxCfg.push({
      el,
      mid,
      speed: parseFloat(el.getAttribute('data-parallax')) || 0.15
    });
  });
  let ticking = false;
  function onScrollParallax() {
    const y = window.pageYOffset;
    if (isNarrow()) {
      if (heroContent) heroContent.style.transform = '';
      if (head3d) head3d.style.transform = '';
      ticking = false;
      return;
    }
    if (heroContent) heroContent.style.transform = `translateY(${y * 0.18}px)`;
    if (head3d) head3d.style.transform = `translateY(${y * -0.12}px)`;
    parallaxCfg.forEach(({ el, mid, speed }) => {
      const pos = ((mid - y - vhCache.v / 2) / vhCache.v) * 100;
      el.style.transform = `translateY(${pos * speed}px)`;
    });
    ticking = false;
  }
  window.addEventListener('scroll', () => {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(onScrollParallax);
    }
  }, { passive: true });
  onScrollParallax();
  window.addEventListener('resize', () => {
    vhCache.v = window.innerHeight;
    onScrollParallax();
  });

  // Lightbox — open big photo on card click
  const lightbox = $('#lightbox');
  const lightboxImg = $('#lightboxImg');
  const lightboxClose = $('#lightboxClose');
  const lightboxPrev = $('#lightboxPrev');
  const lightboxNext = $('#lightboxNext');
  const lightboxCounter = $('#lightboxCounter');
  let current = -1;

  const N = gallery.length;
  const wrap = (i) => (i % N + N) % N;
  const warm = (i) => { const im = new Image(); im.src = gallery[wrap(i)].src; };

  // Arrow placement. On desktop they sit 20px outside the photo's own edges, which has to be
  // measured because the photos are portrait: at 1440x900 the 90vh height cap, not the width
  // cap, decides how wide the image is. On mobile there is no room for an outside gap, so
  // they stay pinned to the viewport edges.
  // This reads offsetLeft/offsetWidth, NOT getBoundingClientRect(): `render()` kicks off a
  // 0.34s slide-in, and a transition that has only just started still reports the *old*
  // transformed geometry. getBoundingClientRect() here measured the photo 38% (172px) to the
  // right and threw the arrows off the edge of the screen after every page.
  const NAV_W = 52, NAV_GAP = 20;
  const placeNav = () => {
    if (!lightbox.classList.contains('open')) return;
    const box = lightbox.clientWidth;
    const left = lightboxImg.offsetLeft, wide = lightboxImg.offsetWidth;
    lightboxPrev.style.left = (isNarrow() ? 0 : left - NAV_W - NAV_GAP) + 'px';
    lightboxNext.style.left = (isNarrow() ? box - NAV_W : left + wide + NAV_GAP) + 'px';
    // The X shares the right-hand gutter with the next arrow: 20px outside the photo on
    // desktop, flush to the viewport edge on mobile. offsetWidth, not the 43px constant,
    // because the <=480px rule bumps the button to 48px for touch.
    const cw = lightboxClose.offsetWidth;
    lightboxClose.style.left = (isNarrow() ? box - cw : left + wide + NAV_GAP) + 'px';
  };
  lightboxImg.addEventListener('load', placeNav);
  window.addEventListener('resize', placeNav);

  function render(i, dir) {
    const next = wrap(i);
    if (next === current) return;
    // Slide the new photo in from the direction of travel. No opacity fade: while the photo
    // is semi-transparent the pure-black gallery cards behind it show through at almost the
    // same size (444x796 vs 452x810) and read as a black plate flashing under the photo.
    if (dir) {
      lightboxImg.style.transition = 'none';
      lightboxImg.style.transform = `translateX(${dir > 0 ? 38 : -38}%)`;
      void lightboxImg.offsetWidth; // force reflow so the transition replays
      lightboxImg.style.transition = '';
      lightboxImg.style.transform = '';
    }
    current = next;
    lightboxImg.src = gallery[current].src;
    lightboxImg.alt = gallery[current].alt;
    if (lightboxCounter) lightboxCounter.textContent = `${current + 1} / ${N}`;
    warm(current + 1);
    warm(current - 1);
    placeNav();
  }

  function openLightbox(index) {
    current = -1;
    render(index, 0);
    lightbox.classList.add('open');
    lightbox.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    placeNav();
  }
  function closeLightbox() {
    lightbox.classList.remove('open');
    lightbox.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
  }
  const step = (d) => { if (current < 0) return; render(current + d, d); };

  document.querySelectorAll('.card').forEach((card, i) => {
    card.addEventListener('click', (e) => {
      e.preventDefault();
      openLightbox(i);
    });
  });

  if (lightboxPrev) lightboxPrev.addEventListener('click', (e) => { e.stopPropagation(); step(-1); });
  if (lightboxNext) lightboxNext.addEventListener('click', (e) => { e.stopPropagation(); step(1); });

  // Page between photos by dragging (mouse or touch) — axis-locked so a vertical
  // gesture is left alone instead of fighting the page.
  const DRAG_MIN = 45;
  let sx = 0, sy = 0, dragging = false, axisLocked = false, suppressClick = false;
  // A click is dispatched at the nearest common ancestor of where the press and the release
  // happened, so press-on-photo / release-on-backdrop lands on the backdrop and would close
  // the lightbox. Remember where the press started and only honour backdrop clicks that began
  // on the backdrop too.
  let downOnBackdrop = false;

  lightbox.addEventListener('pointerdown', (e) => {
    downOnBackdrop = e.target === lightbox;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.target.closest('.lightbox-close, .lightbox-nav')) return;
    sx = e.clientX; sy = e.clientY;
    dragging = true; axisLocked = false;
    lightboxImg.style.transition = 'none';
  });

  lightbox.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (!axisLocked) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dx) <= Math.abs(dy)) { dragging = false; return; } // vertical — not ours
      axisLocked = true;
    }
    lightboxImg.style.transform = `translateX(${dx * 0.55}px)`;
  });

  const endDrag = (e) => {
    if (!dragging) { dragging = false; return; }
    dragging = false;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    lightboxImg.style.transition = '';
    if (axisLocked && Math.abs(dx) > DRAG_MIN && Math.abs(dx) > Math.abs(dy)) {
      // a completed drag fires a click right after — don't let it hit the backdrop
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 350);
      step(dx < 0 ? 1 : -1);
    } else {
      lightboxImg.style.transform = '';
    }
    axisLocked = false;
  };
  lightbox.addEventListener('pointerup', endDrag);
  lightbox.addEventListener('pointercancel', endDrag);

  lightbox.addEventListener('click', (e) => {
    if (suppressClick) return;
    if (e.target === lightboxClose) { closeLightbox(); return; }
    if (downOnBackdrop && e.target === lightbox) closeLightbox();
  });
  document.addEventListener('keydown', (e) => {
    if (!lightbox.classList.contains('open')) return;
    if (e.key === 'Escape') closeLightbox();
    else if (e.key === 'ArrowLeft') step(-1);
    else if (e.key === 'ArrowRight') step(1);
  });

  // Slow chaotic per-letter drift on .letters-drift headings
  document.querySelectorAll('.letters-drift').forEach((el) => {
    const wrap = (node) => {
      const t = node.textContent;
      node.textContent = '';
      let idx = 0;
      for (const token of t.split(/(\s+)/)) {
        if (/^\s+$/.test(token)) {
          node.appendChild(document.createTextNode(token));
          continue;
        }
        const w = document.createElement('span');
        w.className = 'drift-w';
        for (const ch of token) {
          const s = document.createElement('span');
          s.className = 'drift-l';
          s.textContent = ch;
          s.style.animationDuration = 6 + (idx % 5) * 1.3 + 's';
          s.style.animationDelay = (idx * 0.18) + 's';
          w.appendChild(s);
          idx++;
        }
        node.appendChild(w);
      }
    };
    const direct = el.querySelectorAll(':scope > span');
    if (direct.length) {
      direct.forEach(wrap);
    } else {
      wrap(el);
    }
  });
})();
