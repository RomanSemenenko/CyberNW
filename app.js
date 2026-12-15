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

const railsContainer = document.getElementById('rails-container');
const heroSection = document.getElementById('hero-section');
const heroCarousel = document.getElementById('hero-carousel');
const heroDots = document.getElementById('hero-dots');
const searchInput = document.getElementById('searchInput');
const hideReadToggle = document.getElementById('hideReadToggle');
const filterBtns = document.querySelectorAll('.filter-btn');
const timePills = document.querySelectorAll('.time-pill');
const quickToolsBtn = document.getElementById('quickToolsBtn');
const quickToolsMenu = document.getElementById('quickToolsMenu');
const modal = document.getElementById('article-modal');
const modalBody = document.getElementById('modal-body');
const toast = document.getElementById('toast');

function escapeHtml(str) {
    if (!str) return '';
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function formatArticleBody(text) {
    if (!text) return '';
    return text
        .split(/\n{2,}/)
        .map(p => p.trim())
        .filter(Boolean)
        .map(p => `<p>${escapeHtml(p)}</p>`)
        .join('');
}

function decodeAndClean(str) {
    if (!str) return '';
    const txt = document.createElement('textarea');
    txt.innerHTML = str;
    return txt.value.replace(/<[^>]*>?/gm, '').trim();
}

function getGradientForId(id) {
    let hash = 0;
    for (let i = 0; i < id.length; i++) {
        hash = (hash << 5) - hash + id.charCodeAt(i);
    }
    return FALLBACK_GRADIENTS[Math.abs(hash) % FALLBACK_GRADIENTS.length];
}

function getFallbackCover(item) {
    const theme = SOURCE_THEMES[item.source];
    const gradient = theme ? theme.gradient : getGradientForId(item.id);
    const sub = theme ? theme.sub : (CATEGORY_LABELS[item.category] || 'Cyber Intelligence');
    const icon = theme
        ? theme.icon
        : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2"/><polyline points="7 9 10 12 7 15"/><line x1="12" y1="15" x2="17" y2="15"/></svg>';
    return {
        gradient,
        html: `<div class="fallback-cover"><div class="fallback-grid"></div><div class="fallback-brand"><div class="fallback-icon">${icon}</div><div class="fallback-name">${item.source}</div><div class="fallback-sub">${sub}</div></div></div>`
    };
}

async function init() {
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('sw.js').catch(() => {});
    }

    try {
        const response = await fetch(`data/news.json?t=${Date.now()}`);
        allNews = await response.json();

        hideRead = localStorage.getItem('cybernw_hideRead') === 'true';
        hideReadToggle.checked = hideRead;

        setupEventListeners();
        setupHeroGestures();
        applyFilters();
    } catch (error) {
        console.error('Error initializing CyberNW:', error);
        railsContainer.innerHTML = '<div class="empty-state">Could not load data/news.json. Run python3 scraper/fetch_news.py first.</div>';
    }
}

function setupEventListeners() {
    filterBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            filterBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            currentCategory = btn.dataset.category;
            applyFilters();
        });
    });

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
        localStorage.setItem('cybernw_hideRead', hideRead);
        applyFilters();
    });

    quickToolsBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        quickToolsMenu.classList.toggle('show');
    });

    document.addEventListener('click', () => {
        quickToolsMenu.classList.remove('show');
    });

    document.querySelector('.modal-overlay').addEventListener('click', closeArticleModal);
    document.getElementById('modalCloseBtn').addEventListener('click', closeArticleModal);
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeArticleModal();
    });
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
        touchStartX = e.touches[0].clientX;
        didSwipe = false;
        clearInterval(window.heroInterval);
    }, { passive: true });

    heroCarousel.addEventListener('touchend', (e) => {
        const diff = e.changedTouches[0].clientX - touchStartX;
        if (Math.abs(diff) > 40) {
            didSwipe = true;
            stepHeroSlide(diff < 0 ? 1 : -1);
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

    heroSection.addEventListener('mouseenter', () => clearInterval(window.heroInterval));
    heroSection.addEventListener('mouseleave', () => startHeroAutoPlay());
}

function applyFilters() {
    const now = new Date();
    const savedIds = JSON.parse(localStorage.getItem('cybernw_saved') || '[]');
    const readIds = JSON.parse(localStorage.getItem('cybernw_read') || '[]');

    filteredNews = allNews.filter(item => {
        const itemDate = new Date(item.published);
        const diffHours = (now - itemDate) / (1000 * 60 * 60);

        const timeMatch = currentTimeFilter === '1' ? diffHours <= 24 : true;

        let categoryMatch = true;
        if (currentCategory === 'saved') {
            categoryMatch = savedIds.includes(item.id);
        } else if (currentCategory !== 'all') {
            categoryMatch = item.category === currentCategory;
        }

        const matchesSearch = !searchString ||
            item.title.toLowerCase().includes(searchString) ||
            (item.content || item.summary || '').toLowerCase().includes(searchString) ||
            item.source.toLowerCase().includes(searchString);

        const matchesRead = !hideRead || !readIds.includes(item.id);

        return categoryMatch && matchesSearch && matchesRead && timeMatch;
    });

    renderHero();
    renderRails();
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
        heroSection.style.display = 'none';
        return;
    }
    heroSection.style.display = 'block';
    heroCarousel.innerHTML = '';
    heroDots.innerHTML = '';

    heroSlides.forEach((item, index) => {
        const div = document.createElement('div');
        div.className = `hero-item ${index === 0 ? 'active' : ''}`;
        const cover = getFallbackCover(item);
        const catLabel = CATEGORY_LABELS[item.category] || item.category;

        div.innerHTML = `
            <div class="hero-image-container" style="background: ${cover.gradient}">
                ${cover.html}
                ${item.image ? `<img src="${item.image}" class="hero-img" alt="" onerror="this.style.display='none'">` : ''}
            </div>
            <div class="hero-overlay">
                <div class="hero-badges">
                    <span class="source-badge">${item.source}</span>
                    <span class="category-badge">${catLabel}</span>
                </div>
                <h2>${decodeAndClean(item.title)}</h2>
                <div class="meta">${new Date(item.published).toLocaleDateString()} • ${item.readTime} min read</div>
            </div>
        `;
        heroCarousel.appendChild(div);

        const dot = document.createElement('div');
        dot.className = `dot ${index === 0 ? 'active' : ''}`;
        dot.addEventListener('click', (e) => {
            e.stopPropagation();
            goToHeroSlide(index);
        });
        heroDots.appendChild(dot);
    });

    startHeroAutoPlay();
}

function startHeroAutoPlay() {
    clearInterval(window.heroInterval);
    if (heroSlides.length <= 1) return;
    window.heroInterval = setInterval(() => {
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

function renderRails() {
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
            catItems.forEach(item => itemsContainer.appendChild(createCard(item)));

            rail.appendChild(itemsContainer);
            railsContainer.appendChild(rail);
        });
    } else {
        const grid = document.createElement('div');
        grid.className = 'news-grid';
        filteredNews.forEach(item => grid.appendChild(createCard(item)));
        railsContainer.appendChild(grid);
    }
}

function createCard(item) {
    const card = document.createElement('div');
    card.className = 'card';
    card.addEventListener('click', () => openArticleModal(item));

    const cover = getFallbackCover(item);
    const cleanTitle = decodeAndClean(item.title);

    card.innerHTML = `
        <div class="card-image" style="background: ${cover.gradient}">
            ${cover.html}
            ${item.image ? `<img src="${item.image}" class="card-img-inner" alt="" loading="lazy" onerror="this.style.display='none'">` : ''}
        </div>
        <div class="card-content">
            <div class="card-title">${cleanTitle}</div>
            <div class="card-meta">
                <span class="card-source">${item.source}</span>
                <span>${item.readTime}m</span>
            </div>
        </div>
    `;
    return card;
}

function showToast(message) {
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(window.toastTimer);
    window.toastTimer = setTimeout(() => toast.classList.remove('show'), 3200);
}

function openArticleModal(article) {
    const cleanTitle = decodeAndClean(article.title);
    const fullBody = article.content || article.summary || '';
    const formattedBody = formatArticleBody(fullBody);
    const catLabel = CATEGORY_LABELS[article.category] || article.category;
    const savedIds = JSON.parse(localStorage.getItem('cybernw_saved') || '[]');
    const isSaved = savedIds.includes(article.id);

    modalBody.innerHTML = `
        <div class="modal-header">
            <span class="source-badge">${article.source}</span>
            <span class="category-badge">${catLabel}</span>
        </div>
        <h1 class="modal-title">${cleanTitle}</h1>
        <p class="modal-date">${new Date(article.published).toLocaleDateString()} • ${article.readTime} min read</p>
        <div class="modal-scroll-area">
            <div class="modal-scroll-area"><div class="modal-description">${formatArticleBody(article.content || article.summary || '')}</div></div>
            </div>
        <div id="gemma-output"></div>
        <div class="modal-actions">
            <button id="btn-read" class="btn-action primary">Read Original</button>
            <button id="btn-save" class="btn-action">${isSaved ? 'Saved ✓' : 'Save'}</button>
            <button id="btn-gemini" class="btn-action">Analyze in Gemini</button>
            <button id="btn-gemma" class="btn-action">Local Gemma Report</button>
        </div>
    `;

    document.getElementById('btn-read').addEventListener('click', () => handleRead(article));
    document.getElementById('btn-save').addEventListener('click', () => handleSave(article));
    document.getElementById('btn-gemini').addEventListener('click', () => handleGemini(article));
    document.getElementById('btn-gemma').addEventListener('click', (e) => handleLocalGemma(article, e.currentTarget));

    modal.classList.add('show');
}

function closeArticleModal() {
    modal.classList.remove('show');
}

function handleRead(article) {
    const read = JSON.parse(localStorage.getItem('cybernw_read') || '[]');
    if (!read.includes(article.id)) {
        read.push(article.id);
        localStorage.setItem('cybernw_read', JSON.stringify(read));
    }
    window.open(article.url, '_blank', 'noopener');
    closeArticleModal();
    applyFilters();
}

function handleSave(article) {
    let saved = JSON.parse(localStorage.getItem('cybernw_saved') || '[]');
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
    localStorage.setItem('cybernw_saved', JSON.stringify(saved));
    applyFilters();
}

function handleGemini(article) {
    const prompt = [
        'Analyze this cybersecurity article for a SOC / Incident Response brief:',
        '',
        `Title: ${decodeAndClean(article.title)}`,
        `Source: ${article.source}`,
        `URL: ${article.url}`,
        `Article Content:\n${(article.content || article.summary || '').slice(0, 6500)}`,
        '',
        'Please provide:',
        '1) Executive Summary',
        '2) Extracted IoCs & CVEs',
        '3) Relevant MITRE ATT&CK Tactics & Techniques',
        '4) Defensive Detection Opportunities (SIEM / EDR)',
        '5) Incident Response Takeaways'
    ].join('\n');

    navigator.clipboard.writeText(prompt).then(() => {
        showToast("Copied! Paste into your 'CyberSec Tools' chat");
        window.open('https://gemini.google.com/app', '_blank', 'noopener');
    }).catch(() => {
        showToast('Opening Gemini...');
        window.open('https://gemini.google.com/app', '_blank', 'noopener');
    });
}

async function handleLocalGemma(article, btn) {
    const originalText = btn.textContent;
    const outputBox = document.getElementById('gemma-output');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span>Analyzing...';

    try {
        const response = await fetch('http://localhost:11434/api/generate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model: 'gemma4:26b-mlx',
                prompt: `Provide a concise English SOC Analyst brief for this article:\nTitle: ${decodeAndClean(article.title)}\nSource: ${article.source}\nArticle Content:\n${(article.content || article.summary || '').slice(0, 6500)}\n\nStructure strictly as:\n1) Incident Summary\n2) Extracted IoCs & CVEs\n3) MITRE ATT&CK Tactics/Techniques`,
                stream: false
            })
        });

        if (!response.ok) throw new Error('Ollama HTTP error');
        const data = await response.json();

        outputBox.innerHTML = `<div class="gemma-report-box"><strong>Local Gemma 4 SOC Brief:</strong>\n\n${decodeAndClean(data.response)}</div>`;
        btn.textContent = 'Regenerate Report';
    } catch (e) {
        outputBox.innerHTML = `<div class="gemma-report-box">Local Gemma is unreachable. On MacBook, ensure Ollama is running with <code>OLLAMA_ORIGINS="*"</code> enabled. On iPhone, use <strong>Analyze in Gemini</strong> instead.</div>`;
        btn.textContent = originalText;
    } finally {
        btn.disabled = false;
    }
}

init();
