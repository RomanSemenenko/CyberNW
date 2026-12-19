"use strict";

const FALLBACK_GRADIENTS = [
    'linear-gradient(135deg, #161b26 0%, #0a4d8c 100%)',
    'linear-gradient(135deg, #1b1624 0%, #6b21a8 100%)',
    'linear-gradient(135deg, #142220 0%, #0f766e 100%)',
    'linear-gradient(135deg, #241719 0%, #9f1239 100%)'
];

const CATEGORY_LABELS = {
    'threat-intel': 'Threat Intel',
    'soc-vuln': 'SOC & CVEs',
    'red-team': 'Red Team'
};

const SOURCE_THEMES = {
    'CISA KEV': {
        gradient: 'linear-gradient(135deg, #1f1216 0%, #7f1d1d 100%)',
        sub: 'Active Exploitation Advisory',
        icon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>'
    },
    'Krebs on Security': {
        gradient: 'linear-gradient(135deg, #0f1b24 0%, #0f4c5c 100%)',
        sub: 'Security Investigation',
        icon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>'
    },
    'PortSwigger Research': {
        gradient: 'linear-gradient(135deg, #231610 0%, #9a3412 100%)',
        sub: 'Web Security Research',
        icon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>'
    },
    'Google Project Zero': {
        gradient: 'linear-gradient(135deg, #151528 0%, #3730a3 100%)',
        sub: '0-Day Vulnerability Research',
        icon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 8v8"/><path d="M8 12h8"/></svg>'
    }
};

let allNews = [];
let filteredNews = [];
let heroSlides = [];
let currentSlide = 0;
let currentCategory = 'all';
let currentTimeFilter = '30';
let searchString = '';
let hideRead = false;
let heroInterval = null;
let toastTimer = null;
let activeArticleId = null;
let gemmaAbortController = null;
let currentView = 'news';
let trainingInitialized = false;

const railsContainer = document.getElementById('rails-container');
const heroSection = document.getElementById('hero-section');
const heroCarousel = document.getElementById('hero-carousel');
const heroDots = document.getElementById('hero-dots');
const heroPrevBtn = document.getElementById('heroPrevBtn');
const heroNextBtn = document.getElementById('heroNextBtn');
const searchInput = document.getElementById('searchInput');
const hideReadToggle = document.getElementById('hideReadToggle');
let mobileTodayToggle = null;
const filterBtns = document.querySelectorAll('.filter-btn');
const timePills = document.querySelectorAll('.time-pill');
const quickToolsBtn = document.getElementById('quickToolsBtn');
const quickToolsMenu = document.getElementById('quickToolsMenu');
const modal = document.getElementById('article-modal');
const modalBody = document.getElementById('modal-body');
const toast = document.getElementById('toast');
const newsView = document.getElementById('news-view');
const trainingView = document.getElementById('training-view');
const trainingTabBtn = document.getElementById('trainingTabBtn');

function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function isSafeHttpUrl(rawUrl, allowRelative = false) {
    if (!rawUrl || typeof rawUrl !== 'string') return false;
    const trimmed = rawUrl.trim();
    if (!trimmed || trimmed.startsWith('//')) return false;
    try {
        const parsed = allowRelative
            ? new URL(trimmed, window.location.href)
            : new URL(trimmed);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
        return false;
    }
}

function formatPublishedDate(value) {
    if (!value) return 'Unknown date';
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? 'Unknown date' : d.toLocaleDateString();
}

function formatReadTime(value, long = false) {
    const mins = Number(value);
    if (!Number.isFinite(mins) || mins <= 0) return '';
    return long ? `${mins} min read` : `${mins}m`;
}

function formatArticleBody(text) {
    if (text == null || text === '') return '';
    return String(text)
        .replace(/\r\n/g, '\n')
        .split(/\n{2,}/)
        .map(p => p.trim())
        .filter(Boolean)
        .map(p => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
        .join('');
}

function decodeAndClean(str) {
    if (str == null) return '';
    const parser = new DOMParser();
    const doc = parser.parseFromString(String(str), 'text/html');
    return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
}

function getStoredIds(key) {
    try {
        const parsed = JSON.parse(localStorage.getItem(key) || '[]');
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function setStoredIds(key, ids) {
    try {
        localStorage.setItem(key, JSON.stringify(ids));
    } catch {
        showToast('Could not save changes to local storage');
    }
}

function getStoredBool(key) {
    try {
        return localStorage.getItem(key) === 'true';
    } catch {
        return false;
    }
}

function setStoredBool(key, val) {
    try {
        localStorage.setItem(key, String(Boolean(val)));
    } catch {
        // Ignore storage errors (e.g., private browsing quota)
    }
}

function getGradientForId(id) {
    const str = String(id || '');
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        hash = (hash << 5) - hash + str.charCodeAt(i);
    }
    return FALLBACK_GRADIENTS[Math.abs(hash) % FALLBACK_GRADIENTS.length];
}

function getFallbackCover(item) {
    const sourceText = item.source ? String(item.source) : 'CyberNW';
    const theme = SOURCE_THEMES[sourceText];
    const gradient = theme ? theme.gradient : getGradientForId(item.id);
    const sub = theme ? theme.sub : (CATEGORY_LABELS[item.category] || 'Cyber Intelligence');
    const icon = theme
        ? theme.icon
        : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2"/><polyline points="7 9 10 12 7 15"/><line x1="12" y1="15" x2="17" y2="15"/></svg>';
    return {
        gradient,
        html: `<div class="fallback-cover"><div class="fallback-grid"></div><div class="fallback-brand"><div class="fallback-icon">${icon}</div><div class="fallback-name">${escapeHtml(sourceText)}</div><div class="fallback-sub">${escapeHtml(sub)}</div></div></div>`
    };
}

function attachSafeImage(container, rawUrl, className) {
    if (!isSafeHttpUrl(rawUrl, true)) return;
    const img = document.createElement('img');
    img.src = rawUrl.trim();
    img.className = className;
    img.alt = '';
    if (className === 'card-img-inner') {
        img.loading = 'lazy';
    }
    img.addEventListener('error', () => {
        img.style.display = 'none';
    });
    container.appendChild(img);
}

function getViewFromHash() {
    const hash = window.location.hash.toLowerCase();
    return (hash === '#training' || hash.startsWith('#training/')) ? 'training' : 'news';
}

function switchView(view, { updateHash = true } = {}) {
    const nextView = view === 'training' ? 'training' : 'news';
    const isTraining = nextView === 'training';
    const changed = currentView !== nextView;
    currentView = nextView;

    document.body.classList.toggle('view-training', isTraining);
    if (newsView) newsView.hidden = isTraining;
    if (trainingView) trainingView.hidden = !isTraining;

    if (trainingTabBtn) {
        trainingTabBtn.classList.toggle('active', isTraining);
        trainingTabBtn.setAttribute('aria-pressed', String(isTraining));
    }

    filterBtns.forEach(b => {
        b.classList.toggle('active', !isTraining && b.dataset.category === currentCategory);
    });

    quickToolsMenu.classList.remove('show');
    quickToolsBtn.setAttribute('aria-expanded', 'false');

    if (updateHash) {
        const hashLower = window.location.hash.toLowerCase();
        if (isTraining && !hashLower.startsWith('#training')) {
            history.pushState(null, '', '#training');
        } else if (!isTraining && hashLower.startsWith('#training')) {
            history.pushState(null, '', window.location.pathname + window.location.search);
        }
    }

    if (isTraining) {
        closeArticleModal();
        clearInterval(heroInterval);

        if (window.TrainingApp && typeof window.TrainingApp.init === 'function') {
            try {
                if (!trainingInitialized) {
                    trainingInitialized = true;
                    window.TrainingApp.init(trainingView, window.location.hash);
                } else if (typeof window.TrainingApp.onShow === 'function') {
                    window.TrainingApp.onShow(window.location.hash);
                }
            } catch (err) {
                trainingInitialized = false;
                console.error('Error initializing TrainingApp:', err);
                if (trainingView) {
                    trainingView.innerHTML = '<div class="empty-state">Could not initialize Training module.</div>';
                }
            }
        } else if (trainingView && !trainingView.innerHTML.trim()) {
            trainingView.innerHTML = '<div class="empty-state">Training shell is ready. Add <code>training.js</code> &amp; <code>training.css</code> in Phase 2.</div>';
        }
    } else {
        if (window.TrainingApp && typeof window.TrainingApp.onHide === 'function') {
            window.TrainingApp.onHide();
        }
        startHeroAutoPlay();
    }

    if (changed) {
        window.scrollTo(0, 0);
    }
}

async function init() {
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('sw.js').catch(() => {});
    }

    hideRead = getStoredBool('cybernw_hideRead');
    hideReadToggle.checked = hideRead;

    setupEventListeners();
    
    const controlsEl = document.querySelector('.nav-controls');
    if (controlsEl && !document.getElementById('mobileTodayWrap')) {
        const wrap = document.createElement('label');
        wrap.id = 'mobileTodayWrap';
        wrap.className = 'toggle-wrapper mobile-today-wrap';
        wrap.innerHTML = '<span class="switch"><input type="checkbox" id="mobileTodayToggle"><span class="slider round"></span></span><span class="toggle-label">Today</span>';
        const hideWrap = controlsEl.querySelector('.toggle-wrapper');
        if (hideWrap) hideWrap.insertAdjacentElement('afterend', wrap);
        const tgl = document.getElementById('mobileTodayToggle');
        if (tgl) {
            tgl.checked = currentTimeFilter === '1';
            tgl.addEventListener('change', (e) => {
                currentTimeFilter = e.target.checked ? '1' : '30';
                timePills.forEach(p => p.classList.toggle('active', p.dataset.time === currentTimeFilter));
                applyFilters();
            });
        }
    }

    setupMobileCategoryMenu();

    setupHeroGestures();
    switchView(getViewFromHash(), { updateHash: false });

    try {
        const response = await fetch(`data/news.json?t=${Date.now()}`);
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        const data = await response.json();
        if (!Array.isArray(data)) {
            throw new Error('Invalid news feed format');
        }
        allNews = data;
        applyFilters();
    } catch (error) {
        console.error('Error initializing CyberNW:', error);
        railsContainer.innerHTML = '<div class="empty-state">Could not load data/news.json. Run python3 scraper/fetch_news.py first.</div>';
        heroSection.style.display = 'none';
    }
}

function setupEventListeners() {
    filterBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            currentCategory = btn.dataset.category;
            if (currentView !== 'news') {
                switchView('news');
            } else {
                filterBtns.forEach(b => b.classList.toggle('active', b === btn));
            }
            applyFilters();
        });
    });

    if (trainingTabBtn) {
        trainingTabBtn.addEventListener('click', () => {
            switchView('training');
        });
    }

    const handleUrlChange = () => {
        const targetView = getViewFromHash();
        if (targetView !== currentView) {
            switchView(targetView, { updateHash: false });
        } else if (targetView === 'training' && window.TrainingApp && typeof window.TrainingApp.onShow === 'function') {
            window.TrainingApp.onShow(window.location.hash);
        }
    };
    window.addEventListener('hashchange', handleUrlChange);
    window.addEventListener('popstate', handleUrlChange);

    timePills.forEach(pill => {
        pill.addEventListener('click', () => {
            timePills.forEach(p => p.classList.remove('active'));
            pill.classList.add('active');
            currentTimeFilter = pill.dataset.time;
            applyFilters();
        });
    });

    searchInput.addEventListener('input', (e) => {
        searchString = e.target.value.toLowerCase().trim();
        applyFilters();
    });

    hideReadToggle.addEventListener('change', (e) => {
        hideRead = e.target.checked;
        setStoredBool('cybernw_hideRead', hideRead);
        applyFilters();
    });

    quickToolsBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = quickToolsMenu.classList.toggle('show');
        quickToolsBtn.setAttribute('aria-expanded', String(isOpen));
    });

    document.addEventListener('click', () => {
        quickToolsMenu.classList.remove('show');
        quickToolsBtn.setAttribute('aria-expanded', 'false');
    });

    document.querySelector('.modal-overlay').addEventListener('click', closeArticleModal);
    document.getElementById('modalCloseBtn').addEventListener('click', closeArticleModal);
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closeArticleModal();
            quickToolsMenu.classList.remove('show');
            quickToolsBtn.setAttribute('aria-expanded', 'false');
        }
    });

    if (heroPrevBtn) {
        heroPrevBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            stepHeroSlide(-1);
            startHeroAutoPlay();
        });
    }

    if (heroNextBtn) {
        heroNextBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            stepHeroSlide(1);
            startHeroAutoPlay();
        });
    }
}

function setupHeroGestures() {
    let touchStartX = 0;
    let didSwipe = false;
    let wheelCooldown = false;

    heroCarousel.addEventListener('wheel', (e) => {
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && Math.abs(e.deltaX) > 22) {
            e.preventDefault();
            if (wheelCooldown || heroSlides.length <= 1) return;
            wheelCooldown = true;
            stepHeroSlide(e.deltaX > 0 ? 1 : -1);
            startHeroAutoPlay();
            setTimeout(() => {
                wheelCooldown = false;
            }, 520);
        }
    }, { passive: false });

    heroCarousel.addEventListener('touchstart', (e) => {
        if (!e.touches || e.touches.length === 0) return;
        touchStartX = e.touches[0].clientX;
        didSwipe = false;
        clearInterval(heroInterval);
    }, { passive: true });

    heroCarousel.addEventListener('touchend', (e) => {
        if (!e.changedTouches || e.changedTouches.length === 0) return;
        const diff = e.changedTouches[0].clientX - touchStartX;
        if (Math.abs(diff) > 40) {
            didSwipe = true;
            stepHeroSlide(diff < 0 ? 1 : -1);
            setTimeout(() => {
                didSwipe = false;
            }, 350);
        }
        startHeroAutoPlay();
    });

    heroCarousel.addEventListener('click', () => {
        if (didSwipe) {
            didSwipe = false;
            return;
        }
        const activeArticle = heroSlides[currentSlide];
        if (activeArticle) {
            openArticleModal(activeArticle);
        }
    });

    heroSection.addEventListener('mouseenter', () => clearInterval(heroInterval));
    heroSection.addEventListener('mouseleave', () => startHeroAutoPlay());
}

function applyFilters() {
    const now = new Date();
    const savedIds = new Set(getStoredIds('cybernw_saved'));
    const readIds = new Set(getStoredIds('cybernw_read'));

    filteredNews = allNews.filter(item => {
        if (!item || typeof item !== 'object') return false;

        const itemDate = new Date(item.published);
        const isValidDate = !Number.isNaN(itemDate.getTime());
        const diffHours = isValidDate ? (now - itemDate) / (1000 * 60 * 60) : Infinity;

        const timeMatch = currentTimeFilter === '1'
            ? (isValidDate && diffHours >= -1 && diffHours <= 24)
            : true;

        let categoryMatch = true;
        if (currentCategory === 'saved') {
            categoryMatch = savedIds.has(item.id);
        } else if (currentCategory !== 'all') {
            categoryMatch = item.category === currentCategory;
        }

        const titleLower = decodeAndClean(item.title).toLowerCase();
        const bodyLower = String(item.content || item.summary || '').toLowerCase();
        const sourceLower = String(item.source || '').toLowerCase();

        const matchesSearch = !searchString ||
            titleLower.includes(searchString) ||
            bodyLower.includes(searchString) ||
            sourceLower.includes(searchString);

        const matchesRead = !hideRead || !readIds.has(item.id);

        return categoryMatch && matchesSearch && matchesRead && timeMatch;
    });

    renderHero();
    renderRails(readIds);
}

function renderHero() {
    let pool = [];
    if (currentCategory === 'all') {
        pool = filteredNews.filter(item => item.category === 'threat-intel');
        if (pool.length < 3) {
            const extra = filteredNews.filter(item => item.category !== 'threat-intel');
            pool = [...pool, ...extra];
        }
    } else {
        pool = [...filteredNews];
    }

    heroSlides = pool.slice(0, 5);
    currentSlide = 0;

    if (heroSlides.length === 0) {
        clearInterval(heroInterval);
        heroSection.style.display = 'none';
        heroCarousel.innerHTML = '';
        heroDots.innerHTML = '';
        return;
    }

    heroSection.style.display = 'block';
    heroCarousel.innerHTML = '';
    heroDots.innerHTML = '';

    const multiSlide = heroSlides.length > 1;
    if (heroPrevBtn) heroPrevBtn.classList.toggle('hidden', !multiSlide);
    if (heroNextBtn) heroNextBtn.classList.toggle('hidden', !multiSlide);
    heroDots.style.display = multiSlide ? 'flex' : 'none';

    heroSlides.forEach((item, index) => {
        const div = document.createElement('div');
        div.className = `hero-item ${index === 0 ? 'active' : ''}`;
        const cover = getFallbackCover(item);
        const catLabel = CATEGORY_LABELS[item.category] || item.category || 'News';
        const readMeta = formatReadTime(item.readTime, true);
        const metaText = readMeta
            ? `${formatPublishedDate(item.published)} • ${readMeta}`
            : formatPublishedDate(item.published);

        div.innerHTML = `
            <div class="hero-image-container" style="background: ${cover.gradient}">
                ${cover.html}
            </div>
            <div class="hero-overlay">
                <div class="hero-badges">
                    <span class="source-badge">${escapeHtml(item.source || 'CyberNW')}</span>
                    <span class="category-badge">${escapeHtml(catLabel)}</span>
                </div>
                <h2>${escapeHtml(decodeAndClean(item.title))}</h2>
                <div class="meta">${escapeHtml(metaText)}</div>
            </div>
        `;

        const imgContainer = div.querySelector('.hero-image-container');
        attachSafeImage(imgContainer, item.image, 'hero-img');
        heroCarousel.appendChild(div);

        const dot = document.createElement('button');
        dot.type = 'button';
        dot.className = `dot ${index === 0 ? 'active' : ''}`;
        dot.setAttribute('aria-label', `Go to slide ${index + 1}`);
        dot.addEventListener('click', (e) => {
            e.stopPropagation();
            goToHeroSlide(index);
            startHeroAutoPlay();
        });
        heroDots.appendChild(dot);
    });

    startHeroAutoPlay();
}

function startHeroAutoPlay() {
    clearInterval(heroInterval);
    if (currentView !== 'news' || heroSlides.length <= 1) return;
    heroInterval = setInterval(() => {
        stepHeroSlide(1);
    }, 6000);
}

function stepHeroSlide(delta) {
    if (heroSlides.length === 0) return;
    currentSlide = (currentSlide + delta + heroSlides.length) % heroSlides.length;
    goToHeroSlide(currentSlide);
}

function goToHeroSlide(index) {
    currentSlide = index;
    const items = heroCarousel.querySelectorAll('.hero-item');
    const dots = heroDots.querySelectorAll('.dot');
    items.forEach((item, i) => item.classList.toggle('active', i === index));
    dots.forEach((dot, i) => dot.classList.toggle('active', i === index));
}

function renderRails(readIds) {
    railsContainer.innerHTML = '';

    if (filteredNews.length === 0) {
        railsContainer.innerHTML = '<div class="empty-state">No articles match your current filters.</div>';
        return;
    }

    if (currentCategory === 'all') {
        const categories = [
            { id: 'threat-intel', title: 'Threat Intelligence & Investigations' },
            { id: 'soc-vuln', title: 'SOC, Incidents & Active CVEs' },
            { id: 'red-team', title: 'Red Team & Vulnerability Research' }
        ];

        categories.forEach(cat => {
            const catItems = filteredNews.filter(item => item.category === cat.id);
            if (catItems.length === 0) return;

            const rail = document.createElement('div');
            rail.className = 'rail';

            const title = document.createElement('div');
            title.className = 'rail-title';
            title.textContent = cat.title;
            rail.appendChild(title);

            const itemsContainer = document.createElement('div');
            itemsContainer.className = 'rail-items';
            catItems.forEach(item => itemsContainer.appendChild(createCard(item, readIds)));

            rail.appendChild(itemsContainer);
            railsContainer.appendChild(rail);
        });
    } else {
        const grid = document.createElement('div');
        grid.className = 'news-grid';
        filteredNews.forEach(item => grid.appendChild(createCard(item, readIds)));
        railsContainer.appendChild(grid);
    }
}

function createCard(item, readIds) {
    const isRead = readIds.has(item.id);
    const card = document.createElement('div');
    card.className = `card${isRead ? ' is-read' : ''}`;
    card.addEventListener('click', () => openArticleModal(item));

    const cover = getFallbackCover(item);
    const cleanTitle = decodeAndClean(item.title);
    const readMeta = formatReadTime(item.readTime, false);

    card.innerHTML = `
        <div class="card-image" style="background: ${cover.gradient}">
            ${cover.html}
            ${isRead ? '<span class="read-indicator">Read</span>' : ''}
        </div>
        <div class="card-content">
            <div class="card-title">${escapeHtml(cleanTitle)}</div>
            <div class="card-meta">
                <span class="card-source">${escapeHtml(item.source || 'CyberNW')}</span>
                <span>${escapeHtml(readMeta)}</span>
            </div>
        </div>
    `;

    const imgContainer = card.querySelector('.card-image');
    attachSafeImage(imgContainer, item.image, 'card-img-inner');
    return card;
}

function showToast(message) {
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 3200);
}

function openArticleModal(article) {
    if (gemmaAbortController) {
        gemmaAbortController.abort();
        gemmaAbortController = null;
    }
    activeArticleId = article.id;

    const cleanTitle = decodeAndClean(article.title);
    const fullBody = article.content || article.summary || '';
    const formattedBody = formatArticleBody(fullBody)
        || '<p>No preview text available. Click "Read Original" to open the full article.</p>';
    const catLabel = CATEGORY_LABELS[article.category] || article.category || 'News';
    const savedIds = getStoredIds('cybernw_saved');
    const isSaved = savedIds.includes(article.id);
    const readMeta = formatReadTime(article.readTime, true);
    const metaText = readMeta
        ? `${formatPublishedDate(article.published)} • ${readMeta}`
        : formatPublishedDate(article.published);

    modalBody.innerHTML = `
        <div class="modal-header">
            <span class="source-badge">${escapeHtml(article.source || 'CyberNW')}</span>
            <span class="category-badge">${escapeHtml(catLabel)}</span>
        </div>
        <h1 class="modal-title">${escapeHtml(cleanTitle)}</h1>
        <p class="modal-date">${escapeHtml(metaText)}</p>
        <div class="modal-scroll-area">
            <div class="modal-description">${formattedBody}</div>
            <div id="gemma-output"></div>
        </div>
        <div class="modal-actions">
            <button type="button" id="btn-read" class="btn-action primary">Read Original</button>
            <button type="button" id="btn-save" class="btn-action">${isSaved ? 'Saved ✓' : 'Save'}</button>
            <button type="button" id="btn-gemini" class="btn-action">Analyze in Gemini</button>
            <button type="button" id="btn-gemma" class="btn-action">Local Gemma Report</button>
        </div>
        <div class="modal-actions modal-actions--mobile-icons">
            <button type="button" id="btn-read-m" class="btn-action primary btn-read-full">Read Original</button>
            <button type="button" id="btn-save-m" class="btn-action btn-icon-action" aria-label="Save" title="Save">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="${isSaved ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
            </button>
            <button type="button" id="btn-gemini-m" class="btn-action btn-icon-action" aria-label="Analyze in Gemini" title="Analyze in Gemini">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.6 6.4L21 11l-6.4 2.6L12 20l-2.6-6.4L3 11l6.4-2.6L12 2z"/></svg>
            </button>
        </div>
    `;

    document.getElementById('btn-read').addEventListener('click', () => handleRead(article));
    document.getElementById('btn-save').addEventListener('click', () => handleSave(article));
    document.getElementById('btn-gemini').addEventListener('click', () => handleGemini(article));
    document.getElementById('btn-gemma').addEventListener('click', (e) => handleLocalGemma(article, e.currentTarget));
    document.getElementById('btn-read-m')?.addEventListener('click', () => handleRead(article));
    document.getElementById('btn-save-m')?.addEventListener('click', () => handleSave(article));
    document.getElementById('btn-gemini-m')?.addEventListener('click', () => handleGemini(article));

    modal.classList.add('show');
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
}

function closeArticleModal() {
    if (gemmaAbortController) {
        gemmaAbortController.abort();
        gemmaAbortController = null;
    }
    activeArticleId = null;
    modal.classList.remove('show');
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
}

function handleRead(article) {
    const read = getStoredIds('cybernw_read');
    if (!read.includes(article.id)) {
        read.push(article.id);
        setStoredIds('cybernw_read', read);
    }

    if (isSafeHttpUrl(article.url, false)) {
        window.open(article.url.trim(), '_blank', 'noopener,noreferrer');
    } else {
        showToast('Invalid or missing article URL');
    }

    closeArticleModal();
    applyFilters();
}

function handleSave(article) {
    let saved = getStoredIds('cybernw_saved');
    const saveBtn = document.getElementById('btn-save');
    if (saved.includes(article.id)) {
        saved = saved.filter(id => id !== article.id);
        if (saveBtn) saveBtn.textContent = 'Save';
        showToast('Removed from Saved');
    } else {
        saved.push(article.id);
        if (saveBtn) saveBtn.textContent = 'Saved ✓';
        showToast('Saved to bookmarks');
    }
    setStoredIds('cybernw_saved', saved);
    if (currentCategory === 'saved') {
        applyFilters();
    }
}

function copyTextFallback(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text);
    }
    return new Promise((resolve, reject) => {
        try {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.left = '-9999px';
            document.body.appendChild(ta);
            ta.select();
            const ok = document.execCommand('copy');
            document.body.removeChild(ta);
            ok ? resolve() : reject(new Error('execCommand copy failed'));
        } catch (err) {
            reject(err);
        }
    });
}

function handleGemini(article) {
    const safeUrl = isSafeHttpUrl(article.url, false) ? article.url.trim() : 'N/A';
    const prompt = [
        'Analyze this cybersecurity article for a SOC / Incident Response brief:',
        '',
        `Title: ${decodeAndClean(article.title)}`,
        `Source: ${article.source || 'Unknown'}`,
        `URL: ${safeUrl}`,
        `Article Content:\n${String(article.content || article.summary || '').slice(0, 6500)}`,
        '',
        'Please provide:',
        '1) Executive Summary',
        '2) Extracted IoCs & CVEs',
        '3) Relevant MITRE ATT&CK Tactics & Techniques',
        '4) Defensive Detection Opportunities (SIEM / EDR)',
        '5) Incident Response Takeaways'
    ].join('\n');

    copyTextFallback(prompt).then(() => {
        showToast("Copied! Paste into your 'CyberSec Tools' chat");
    }).catch(() => {
        showToast('Could not copy automatically — opening Gemini');
    });

    window.open('https://gemini.google.com/app', '_blank', 'noopener,noreferrer');
}

async function handleLocalGemma(article, btn) {
    if (gemmaAbortController) {
        gemmaAbortController.abort();
    }
    const controller = new AbortController();
    gemmaAbortController = controller;
    const targetArticleId = article.id;

    const originalText = btn.textContent;
    const outputBox = document.getElementById('gemma-output');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span>Analyzing...';

    try {
        const response = await fetch('http://localhost:11434/api/generate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
                model: 'gemma4:26b-mlx',
                prompt: `Provide a concise English SOC Analyst brief for this article:\nTitle: ${decodeAndClean(article.title)}\nSource: ${article.source || 'Unknown'}\nArticle Content:\n${String(article.content || article.summary || '').slice(0, 6500)}\n\nStructure strictly as:\n1) Incident Summary\n2) Extracted IoCs & CVEs\n3) MITRE ATT&CK Tactics/Techniques`,
                stream: false
            })
        });

        if (!response.ok) throw new Error('Ollama HTTP error');
        const data = await response.json();

        if (activeArticleId !== targetArticleId || !outputBox.isConnected) return;

        const safeReport = escapeHtml(data.response || 'No report returned by Ollama.');
        outputBox.innerHTML = `<div class="gemma-report-box"><strong>Local Gemma 4 SOC Brief:</strong>\n\n${safeReport}</div>`;
        outputBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        btn.textContent = 'Regenerate Report';
    } catch (e) {
        if (e && e.name === 'AbortError') return;
        if (activeArticleId !== targetArticleId || !outputBox.isConnected) return;

        outputBox.innerHTML = `<div class="gemma-report-box">Local Gemma is unreachable. On MacBook, ensure Ollama is running with <code>OLLAMA_ORIGINS="*"</code> enabled. On iPhone, use <strong>Analyze in Gemini</strong> instead.</div>`;
        outputBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        btn.textContent = originalText;
    } finally {
        if (gemmaAbortController === controller) {
            gemmaAbortController = null;
        }
        if (activeArticleId === targetArticleId && btn.isConnected) {
            btn.disabled = false;
        }
    }
}


function setupMobileCategoryMenu() {
    const trigger = document.getElementById('mobileCatTrigger');
    const dropdown = document.getElementById('mobileCatDropdown');
    if (!trigger || !dropdown) return;

    const items = [
        { type: 'cat', value: 'all', label: 'All' },
        { type: 'cat', value: 'threat-intel', label: 'Threat Intel' },
        { type: 'cat', value: 'soc-vuln', label: 'SOC & CVEs' },
        { type: 'cat', value: 'red-team', label: 'Red Team' },
        { type: 'cat', value: 'saved', label: 'Saved' },
    ];

    const syncLabel = () => {
        const activeLabel = (items.find(i => i.type === 'cat' && i.value === currentCategory)?.label || 'All');
        trigger.textContent = `${activeLabel} ▾`;
        dropdown.querySelectorAll('button').forEach(btn => {
            const isAct = (btn.dataset.view === 'training' && currentView === 'training')
                || (btn.dataset.cat && currentView === 'news' && btn.dataset.cat === currentCategory);
            btn.classList.toggle('active', isAct);
        });
    };

    dropdown.innerHTML = items.map(it => it.type === 'view'
        ? `<button type="button" data-view="${it.value}">${it.label}</button>`
        : `<button type="button" data-cat="${it.value}">${it.label}</button>`
    ).join('');

    trigger.addEventListener('click', (e) => {
        e.stopPropagation();
        const open = dropdown.classList.toggle('open');
        trigger.setAttribute('aria-expanded', String(open));
    });

    dropdown.addEventListener('click', (e) => {
        const btn = e.target.closest('button');
        if (!btn) return;
        if (btn.dataset.view === 'training') {
            switchView('training');
        } else if (btn.dataset.cat) {
            currentCategory = btn.dataset.cat;
            switchView('news');
            filterBtns.forEach(b => b.classList.toggle('active', b.dataset.category === currentCategory));
            applyFilters();
        }
        dropdown.classList.remove('open');
        trigger.setAttribute('aria-expanded', 'false');
        syncLabel();
    });

    document.addEventListener('click', () => {
        dropdown.classList.remove('open');
        trigger.setAttribute('aria-expanded', 'false');
    });

    const mTrain = document.getElementById('mobileTrainingBtn');
if (mTrain) {
    mTrain.addEventListener('click', () => {
        switchView('training');
        syncLabel();
    });
}
const origSync = syncLabel;
const wrappedSync = () => {
    origSync();
    if (mTrain) mTrain.classList.toggle('active', currentView === 'training');
};
window.__syncMobileCatLabel = wrappedSync;
wrappedSync();
}

window.CyberNW = {
    showToast,
    copyText: copyTextFallback,
    switchView
};

init();

/* CyberNW v26: compact scroll header */
;(function () {
  function renameQuickToolsNodes() {
    const root = document.querySelector('.navbar') || document;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeValue && /quick\s+tools/i.test(node.nodeValue)) {
        node.nodeValue = node.nodeValue.replace(/quick\s+tools/gi, 'Tools');
      }
    }
  }

  function closeNavDropdowns() {
    const catDrop = document.getElementById('mobileCatDropdown');
    const catTrig = document.getElementById('mobileCatTrigger');
    if (catDrop && catDrop.classList.contains('open')) {
      catDrop.classList.remove('open');
      if (catTrig) catTrig.setAttribute('aria-expanded', 'false');
    }
    document.querySelectorAll('.nav-controls .open, .nav-controls .show').forEach((el) => {
      el.classList.remove('open', 'show');
    });
    document.querySelectorAll('.nav-controls [aria-expanded="true"]').forEach((el) => {
      el.setAttribute('aria-expanded', 'false');
    });
  }

  function initCompactHeader() {
    renameQuickToolsNodes();
    const navbar = document.querySelector('.navbar');
    if (!navbar) return;

    const COLLAPSE_Y = 120;
    const EXPAND_Y = 24;
    const MIN_SCROLLABLE = 260;
    const COOLDOWN_MS = 300;
    let isCompact = false;
    let lastToggle = 0;
    let ticking = false;

    function setCompact(next) {
      if (next === isCompact) return;
      const now = Date.now();
      if (now - lastToggle < COOLDOWN_MS) return;
      isCompact = next;
      lastToggle = now;
      if (next) closeNavDropdowns();
      navbar.classList.toggle('is-scrolled', next);
      document.body.classList.toggle('nav-compact', next);
    }

    function evaluate() {
      ticking = false;
      const y = Math.max(window.scrollY || 0, document.documentElement.scrollTop || 0);
      const scrollable = document.documentElement.scrollHeight - window.innerHeight;
      if (y <= EXPAND_Y) {
        setCompact(false);
      } else if (!isCompact && y > COLLAPSE_Y && scrollable > MIN_SCROLLABLE) {
        setCompact(true);
      }
    }

    function onScroll() {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(evaluate);
      }
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    window.addEventListener('orientationchange', onScroll, { passive: true });
    window.addEventListener('hashchange', () => setTimeout(evaluate, 60));

    const brand = navbar.querySelector('.nav-brand');
    if (brand) {
      brand.addEventListener('click', (e) => {
        if (!document.body.classList.contains('nav-compact')) return;
        e.preventDefault();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    }

    evaluate();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initCompactHeader);
  } else {
    initCompactHeader();
  }
})();
