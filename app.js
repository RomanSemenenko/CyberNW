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
            <button type="button" id="btn-save-m" class="btn-action btn-icon-action${isSaved ? ' is-saved' : ''}" aria-label="${isSaved ? 'Saved' : 'Save'}" title="${isSaved ? 'Saved' : 'Save'}">
                <svg width="19" height="19" viewBox="0 0 24 24" fill="${isSaved ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
            </button>
            <button type="button" id="btn-gemini-m" class="btn-action btn-icon-action btn-icon-gemini" aria-label="Analyze in Gemini" title="Analyze in Gemini">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2C12 7.5 16.5 12 22 12C16.5 12 12 16.5 12 22C12 16.5 7.5 12 2 12C7.5 12 12 7.5 12 2Z"/></svg>
            </button>
            <button type="button" id="btn-gemma-m" class="btn-action btn-icon-action btn-icon-ollama" aria-label="Local Gemma Report" title="Local Gemma Report">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16.361 10.26a.894.894 0 0 0-.558.47l-.072.148.001.207c0 .193.004.217.059.353.076.193.152.312.291.448.24.238.51.3.872.205a.86.86 0 0 0 .517-.436.752.752 0 0 0 .08-.498c-.064-.453-.33-.782-.724-.897a1.06 1.06 0 0 0-.466 0zm-9.203.005c-.305.096-.533.32-.65.639a1.187 1.187 0 0 0-.06.52c.057.309.31.59.598.667.362.095.632.033.872-.205.14-.136.215-.255.291-.448.055-.136.059-.16.059-.353l.001-.207-.072-.148a.894.894 0 0 0-.565-.472 1.02 1.02 0 0 0-.474.007Zm4.184 2c-.131.071-.223.25-.195.383.031.143.157.288.353.407.105.063.112.072.117.136.004.038-.01.146-.029.243-.02.094-.036.194-.036.222.002.074.07.195.143.253.064.052.076.054.255.059.164.005.198.001.264-.03.169-.082.212-.234.15-.525-.052-.243-.042-.28.087-.355.137-.08.281-.219.324-.314a.365.365 0 0 0-.175-.48.394.394 0 0 0-.181-.033c-.126 0-.207.03-.355.124l-.085.053-.053-.032c-.219-.13-.259-.145-.391-.143a.396.396 0 0 0-.193.032zm.39-2.195c-.373.036-.475.05-.654.086-.291.06-.68.195-.951.328-.94.46-1.589 1.226-1.787 2.114-.04.176-.045.234-.045.53 0 .294.005.357.043.524.264 1.16 1.332 2.017 2.714 2.173.3.033 1.596.033 1.896 0 1.11-.125 2.064-.727 2.493-1.571.114-.226.169-.372.22-.602.039-.167.044-.23.044-.523 0-.297-.005-.355-.045-.531-.288-1.29-1.539-2.304-3.072-2.497a6.873 6.873 0 0 0-.855-.031zm.645.937a3.283 3.283 0 0 1 1.44.514c.223.148.537.458.671.662.166.251.26.508.303.82.02.143.01.251-.043.482-.08.345-.332.705-.672.957a3.115 3.115 0 0 1-.689.348c-.382.122-.632.144-1.525.138-.582-.006-.686-.01-.853-.042-.57-.107-1.022-.334-1.35-.68-.264-.28-.385-.535-.45-.946-.03-.192.025-.509.137-.776.136-.326.488-.73.836-.963.403-.269.934-.46 1.422-.512.187-.02.586-.02.773-.002zm-5.503-11a1.653 1.653 0 0 0-.683.298C5.617.74 5.173 1.666 4.985 2.819c-.07.436-.119 1.04-.119 1.503 0 .544.064 1.24.155 1.721.02.107.031.202.023.208a8.12 8.12 0 0 1-.187.152 5.324 5.324 0 0 0-.949 1.02 5.49 5.49 0 0 0-.94 2.339 6.625 6.625 0 0 0-.023 1.357c.091.78.325 1.438.727 2.04l.13.195-.037.064c-.269.452-.498 1.105-.605 1.732-.084.496-.095.629-.095 1.294 0 .67.009.803.088 1.266.095.555.288 1.143.503 1.534.071.128.243.393.264.407.007.003-.014.067-.046.141a7.405 7.405 0 0 0-.548 1.873c-.062.417-.071.552-.071.991 0 .56.031.832.148 1.279L3.42 24h1.478l-.05-.091c-.297-.552-.325-1.575-.068-2.597.117-.472.25-.819.498-1.296l.148-.29v-.177c0-.165-.003-.184-.057-.293a.915.915 0 0 0-.194-.25 1.74 1.74 0 0 1-.385-.543c-.424-.92-.506-2.286-.208-3.451.124-.486.329-.918.544-1.154a.787.787 0 0 0 .223-.531c0-.195-.07-.355-.224-.522a3.136 3.136 0 0 1-.817-1.729c-.14-.96.114-2.005.69-2.834.563-.814 1.353-1.336 2.237-1.475.199-.033.57-.028.776.01.226.04.367.028.512-.041.179-.085.268-.19.374-.431.093-.215.165-.333.36-.576.234-.29.46-.489.822-.729.413-.27.884-.467 1.352-.561.17-.035.25-.04.569-.04.319 0 .398.005.569.04a4.07 4.07 0 0 1 1.914.997c.117.109.398.457.488.602.034.057.095.177.132.267.105.241.195.346.374.43.14.068.286.082.503.045.343-.058.607-.053.943.016 1.144.23 2.14 1.173 2.581 2.437.385 1.108.276 2.267-.296 3.153-.097.15-.193.27-.333.419-.301.322-.301.722-.001 1.053.493.539.801 1.866.708 3.036-.062.772-.26 1.463-.533 1.854a2.096 2.096 0 0 1-.224.258.916.916 0 0 0-.194.25c-.054.109-.057.128-.057.293v.178l.148.29c.248.476.38.823.498 1.295.253 1.008.231 2.01-.059 2.581a.845.845 0 0 0-.044.098c0 .006.329.009.732.009h.73l.02-.074.036-.134c.019-.076.057-.3.088-.516.029-.217.029-1.016 0-1.258-.11-.875-.295-1.57-.597-2.226-.032-.074-.053-.138-.046-.141.008-.005.057-.074.108-.152.376-.569.607-1.284.724-2.228.031-.26.031-1.378 0-1.628-.083-.645-.182-1.082-.348-1.525a6.083 6.083 0 0 0-.329-.7l-.038-.064.131-.194c.402-.604.636-1.262.727-2.04a6.625 6.625 0 0 0-.024-1.358 5.512 5.512 0 0 0-.939-2.339 5.325 5.325 0 0 0-.95-1.02 8.097 8.097 0 0 1-.186-.152.692.692 0 0 1 .023-.208c.208-1.087.201-2.443-.017-3.503-.19-.924-.535-1.658-.98-2.082-.354-.338-.716-.482-1.15-.455-.996.059-1.8 1.205-2.116 3.01a6.805 6.805 0 0 0-.097.726c0 .036-.007.066-.015.066a.96.96 0 0 1-.149-.078A4.857 4.857 0 0 0 12 3.03c-.832 0-1.687.243-2.456.698a.958.958 0 0 1-.148.078c-.008 0-.015-.03-.015-.066a6.71 6.71 0 0 0-.097-.725C8.997 1.392 8.337.319 7.46.048a2.096 2.096 0 0 0-.585-.041Zm.293 1.402c.248.197.523.759.682 1.388.03.113.06.244.069.292.007.047.026.152.041.233.067.365.098.76.102 1.24l.002.475-.12.175-.118.178h-.278c-.324 0-.646.041-.954.124l-.238.06c-.033.007-.038-.003-.057-.144a8.438 8.438 0 0 1 .016-2.323c.124-.788.413-1.501.696-1.711.067-.05.079-.049.157.013zm9.825-.012c.17.126.358.46.498.888.28.854.36 2.028.212 3.145-.019.14-.024.151-.057.144l-.238-.06a3.693 3.693 0 0 0-.954-.124h-.278l-.119-.178-.119-.175.002-.474c.004-.669.066-1.19.214-1.772.157-.623.434-1.185.68-1.382.078-.062.09-.063.159-.012z"/></svg>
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


    evaluate();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initCompactHeader);
  } else {
    initCompactHeader();
  }
})();

/* CyberNW v27: modal icon sync */
;(function () {
  function syncSaveState() {
    const orig = document.getElementById('btn-save');
    const iconBtn = document.getElementById('btn-save-m');
    if (!orig || !iconBtn) return;
    const saved = /saved/i.test(orig.textContent || '');
    iconBtn.classList.toggle('is-saved', saved);
    iconBtn.setAttribute('aria-label', saved ? 'Saved' : 'Save');
    iconBtn.setAttribute('title', saved ? 'Saved' : 'Save');
    const svg = iconBtn.querySelector('svg');
    if (svg) svg.setAttribute('fill', saved ? 'currentColor' : 'none');
  }

  function syncGemmaState() {
    const orig = document.getElementById('btn-gemma');
    const iconBtn = document.getElementById('btn-gemma-m');
    if (!orig || !iconBtn) return;
    const isBusy = Boolean(orig.disabled);
    iconBtn.disabled = isBusy;
    iconBtn.classList.toggle('is-loading', isBusy);
    const label = (orig.textContent || 'Local Gemma Report').trim() || 'Local Gemma Report';
    iconBtn.setAttribute('title', label);
    iconBtn.setAttribute('aria-label', label);
  }

  function bindObserversIfNeeded() {
    const origSave = document.getElementById('btn-save');
    if (origSave && !origSave.dataset.cnwSyncBound) {
      origSave.dataset.cnwSyncBound = '1';
      syncSaveState();
      new MutationObserver(syncSaveState).observe(origSave, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    }
    const origGemma = document.getElementById('btn-gemma');
    if (origGemma && !origGemma.dataset.cnwSyncBound) {
      origGemma.dataset.cnwSyncBound = '1';
      syncGemmaState();
      new MutationObserver(syncGemmaState).observe(origGemma, {
        attributes: true,
        attributeFilter: ['disabled', 'class'],
        childList: true,
        characterData: true,
        subtree: true,
      });
    }
  }

  document.addEventListener('click', (e) => {
    const gemmaIcon = e.target.closest && e.target.closest('#btn-gemma-m');
    if (!gemmaIcon) return;
    const origGemma = document.getElementById('btn-gemma');
    if (origGemma && !origGemma.disabled) {
      origGemma.click();
    }
  });

  function initModalIconSync() {
    bindObserversIfNeeded();
    new MutationObserver(bindObserversIfNeeded).observe(document.body, {
      childList: true,
      subtree: true,
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initModalIconSync);
  } else {
    initModalIconSync();
  }
})();

/* CyberNW v28: header scroll-to-top & logo home (All) */
;(function () {
  function closeOpenNavMenus() {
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

  function scrollToTop() {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function goHomeAll() {
    closeOpenNavMenus();
    if (typeof switchView === 'function' && typeof currentCategory !== 'undefined') {
      currentCategory = 'all';
      switchView('news');
      if (typeof filterBtns !== 'undefined' && filterBtns && typeof filterBtns.forEach === 'function') {
        filterBtns.forEach((b) => b.classList.toggle('active', b.dataset.category === 'all'));
      }
      if (typeof applyFilters === 'function') applyFilters();
      if (typeof window.__syncMobileCatLabel === 'function') window.__syncMobileCatLabel();
    } else {
      const allBtn = document.querySelector('.filter-btn[data-category="all"]');
      if (allBtn) allBtn.click();
    }
    scrollToTop();
  }

  function initHeaderNavActions() {
    const navbar = document.querySelector('.navbar');
    if (!navbar) return;

    const brand = navbar.querySelector('.nav-brand');
    const logoEl = brand
      ? (brand.querySelector('img, .brand-logo, .brand-logo--hero, svg') || brand)
      : null;

    if (logoEl) {
      logoEl.setAttribute('title', 'All (Home)');
      logoEl.setAttribute('aria-label', 'Go to All');
      if (!logoEl.closest('a, button') && logoEl.tagName !== 'A' && logoEl.tagName !== 'BUTTON') {
        logoEl.setAttribute('role', 'button');
        logoEl.setAttribute('tabindex', '0');
        logoEl.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            goHomeAll();
          }
        });
      }
    }

    const INTERACTIVE_SEL = [
      'button',
      'a',
      'input',
      'select',
      'textarea',
      'label',
      'summary',
      '[role="button"]',
      '[role="menu"]',
      '[role="menuitem"]',
      '.switch',
      '.toggle-wrapper',
      '.search-wrapper',
      '.mobile-cat-dropdown',
      '[class*="dropdown"]',
      '[class*="menu"]',
    ].join(',');

    navbar.addEventListener('click', (e) => {
      if (logoEl && (e.target === logoEl || logoEl.contains(e.target))) {
        e.preventDefault();
        e.stopPropagation();
        goHomeAll();
        return;
      }

      const brandAnchor = e.target.closest('a.nav-brand, .nav-brand a');
      if (brandAnchor) {
        e.preventDefault();
        if (e.detail === 0) {
          goHomeAll();
        } else {
          scrollToTop();
        }
        return;
      }

      if (e.target.closest(INTERACTIVE_SEL)) return;

      scrollToTop();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHeaderNavActions);
  } else {
    initHeaderNavActions();
  }
})();
