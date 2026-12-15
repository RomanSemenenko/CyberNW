import os
import re
import html
import json
import time
import calendar
import hashlib
from urllib.parse import urljoin
from datetime import datetime, timedelta, timezone

import feedparser
import requests
from bs4 import BeautifulSoup

DATA_FILE = 'data/news.json'
MAX_ITEMS = 40
MAX_PER_SOURCE = 3
MAX_TG_POSTS_PER_RUN = 10
MAX_CONTENT_CHARS = 12000
RATIO_BLUE = 0.75

USER_AGENT = (
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) '
    'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
)
HEADERS = {
    'User-Agent': USER_AGENT,
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
}

CATEGORY_TAGS = {
    'threat-intel': '🕵️ #ThreatIntel',
    'soc-vuln': '🛡️ #SOC_CVEs',
    'red-team': '⚔️ #RedTeam'
}

SOURCES = [
    {
        'name': 'Mandiant / GTIG',
        'category': 'threat-intel',
        'urls': [
            'https://cloudblog.withgoogle.com/topics/threat-intelligence/rss/',
            'https://cloud.google.com/blog/topics/threat-intelligence/rss'
        ],
        'max_age_days': 30
    },
    {
        'name': 'The DFIR Report',
        'category': 'threat-intel',
        'urls': [
            'https://thedfirreport.com/feed/',
            'https://thedfirreport.com/feed/atom/'
        ],
        'max_age_days': 90
    },
    {
        'name': 'JPCERT/CC',
        'category': 'threat-intel',
        'urls': ['https://blogs.jpcert.or.jp/en/atom.xml'],
        'max_age_days': 30
    },
    {
        'name': 'SANS ISC',
        'category': 'soc-vuln',
        'urls': ['https://isc.sans.edu/rssfeed_full.xml'],
        'max_age_days': 7
    },
    {
        'name': 'BleepingComputer',
        'category': 'soc-vuln',
        'urls': ['https://www.bleepingcomputer.com/feed/'],
        'max_age_days': 7
    },
    {
        'name': 'The Hacker News',
        'category': 'soc-vuln',
        'urls': ['https://feeds.feedburner.com/TheHackersNews'],
        'max_age_days': 7
    },
    {
        'name': 'Krebs on Security',
        'category': 'soc-vuln',
        'urls': ['https://krebsonsecurity.com/feed/'],
        'max_age_days': 14
    },
    {
        'name': 'PortSwigger Research',
        'category': 'red-team',
        'urls': ['https://portswigger.net/research/rss'],
        'max_age_days': 14
    },
    {
        'name': 'Google Project Zero',
        'category': 'red-team',
        'urls': ['https://googleprojectzero.blogspot.com/feeds/posts/default'],
        'max_age_days': 30
    },
    {
        'name': 'TrustedSec',
        'category': 'red-team',
        'urls': ['https://trustedsec.com/feed.rss'],
        'max_age_days': 14
    }
]

CISA_KEV_URL = 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json'

NOISE_PATTERNS = (
    'share this article', 'follow us on', 'subscribe to our',
    'all rights reserved', 'privacy policy', 'terms of service',
    'cookie policy', 'related articles', 'leave a reply',
    'sign up for', 'read more:'
)


def clean_text(raw_html):
    if not raw_html:
        return ""
    unescaped = html.unescape(raw_html)
    text = BeautifulSoup(unescaped, 'html.parser').get_text(" ", strip=True)
    return re.sub(r'\s+', ' ', text).strip()


def extract_paragraphs_from_soup(soup):
    for tag in soup(['script', 'style', 'nav', 'header', 'footer', 'aside', 'form', 'noscript', 'svg', 'iframe', 'button']):
        tag.decompose()

    for noisy in soup.select('.share, .social-share, .related-posts, .comments, .sidebar, .newsletter, .cookie-banner, .breadcrumb, .author-bio'):
        noisy.decompose()

    selectors = [
        'article',
        '[itemprop="articleBody"]',
        '.post-content',
        '.entry-content',
        '.article-body',
        '.article-content',
        '.post-body',
        '.blog-post-content',
        '.story-body',
        '.c-article-body',
        '#article-body',
        'main'
    ]

    best_container = None
    best_score = 0
    for sel in selectors:
        for el in soup.select(sel):
            score = sum(len(p.get_text(" ", strip=True)) for p in el.find_all('p'))
            if score > best_score:
                best_score = score
                best_container = el

    root = best_container if (best_container and best_score > 180) else (soup.body or soup)

    paragraphs = []
    seen = set()
    for el in root.find_all(['h2', 'h3', 'p', 'li', 'pre']):
        if el.name == 'li' and el.find(['p', 'ul', 'ol']):
            continue
        raw = el.get_text("\n" if el.name == 'pre' else " ", strip=True)
        txt = raw.strip() if el.name == 'pre' else re.sub(r'\s+', ' ', raw).strip()
        if not txt:
            continue

        low = txt.lower()
        if any(pat in low for pat in NOISE_PATTERNS) and len(txt) < 140:
            continue

        if el.name in ('p', 'li') and len(txt) < 28:
            continue

        key = low[:120]
        if key in seen:
            continue
        seen.add(key)
        paragraphs.append(txt)

    result = []
    total = 0
    for p in paragraphs:
        if total + len(p) + 2 > MAX_CONTENT_CHARS:
            break
        result.append(p)
        total += len(p) + 2

    return "\n\n".join(result)


def extract_rich_html_text(raw_html):
    if not raw_html:
        return ""
    soup = BeautifulSoup(html.unescape(raw_html), 'html.parser')
    structured = extract_paragraphs_from_soup(soup)
    if len(structured) >= 120:
        return structured
    return clean_text(raw_html)


def make_short_summary(full_text, fallback=""):
    source_txt = re.sub(r'\s+', ' ', (full_text or fallback)).strip()
    if len(source_txt) <= 360:
        return source_txt
    cut = source_txt[:357].rsplit(' ', 1)[0]
    return (cut or source_txt[:357]) + '...'


def estimate_read_time(text):
    words = len((text or '').split())
    return max(2, min(20, words // 190 + 1))


def parse_entry_date(entry):
    for key in ('published_parsed', 'updated_parsed', 'created_parsed'):
        parsed = entry.get(key)
        if parsed:
            try:
                return datetime.fromtimestamp(calendar.timegm(parsed), tz=timezone.utc)
            except Exception:
                pass
    return datetime.now(timezone.utc)


def extract_feed_image(entry, raw_summary):
    media = entry.get('media_content') or entry.get('media_thumbnail') or []
    if isinstance(media, list):
        for item in media:
            if isinstance(item, dict) and item.get('url'):
                return item['url']
    for link in entry.get('links', []):
        if str(link.get('type', '')).startswith('image/') and link.get('href'):
            return link['href']
    if raw_summary:
        soup = BeautifulSoup(html.unescape(raw_summary), 'html.parser')
        img = soup.find('img', src=True)
        if img and not img['src'].startswith('data:'):
            return img['src']
    return ""


def fetch_page_details(url):
    if not url:
        return "", ""
    try:
        resp = requests.get(url, headers=HEADERS, timeout=9, allow_redirects=True)
        if resp.status_code != 200:
            return "", ""
        soup = BeautifulSoup(resp.text, 'html.parser')

        og_img = ""
        for attr in ({'property': 'og:image'}, {'name': 'twitter:image'}):
            tag = soup.find('meta', attrs=attr)
            if tag and tag.get('content'):
                og_img = urljoin(url, tag['content'].strip())
                break

        full_text = extract_paragraphs_from_soup(soup)
        return og_img, full_text
    except Exception:
        return "", ""


def fetch_cisa_kev():
    articles = []
    try:
        resp = requests.get(CISA_KEV_URL, headers=HEADERS, timeout=12)
        data = resp.json()
        vulns = sorted(
            data.get('vulnerabilities', []),
            key=lambda v: v.get('dateAdded', ''),
            reverse=True
        )
        cutoff = datetime.now(timezone.utc) - timedelta(days=14)
        for vuln in vulns:
            date_added = vuln.get('dateAdded', '')
            try:
                dt = datetime.strptime(date_added, '%Y-%m-%d').replace(tzinfo=timezone.utc)
            except Exception:
                continue
            if dt < cutoff:
                continue

            cve_id = vuln.get('cveID', 'CVE')
            vendor = vuln.get('vendorProject', '')
            product = vuln.get('product', '')
            vuln_name = clean_text(vuln.get('vulnerabilityName', ''))
            title = f"{cve_id}: {vendor} {product} Active Exploitation".strip()
            desc = clean_text(vuln.get('shortDescription', ''))
            action = clean_text(vuln.get('requiredAction', ''))
            due_date = clean_text(vuln.get('dueDate', ''))
            notes = clean_text(vuln.get('notes', ''))

            parts = [
                f"Vulnerability: {vuln_name}" if vuln_name else "",
                f"Vendor / Product: {vendor} {product}".strip(),
                f"Description: {desc}" if desc else "",
                f"Required Mitigation Action: {action}" if action else "",
                f"Federal Remediation Due Date: {due_date}" if due_date else "",
                f"References: {notes}" if notes else ""
            ]
            full_content = "\n\n".join(p for p in parts if p)
            short_summary = make_short_summary(f"{desc} Action: {action}".strip())

            articles.append({
                'id': hashlib.md5(cve_id.encode()).hexdigest(),
                'title': title,
                'url': f"https://nvd.nist.gov/vuln/detail/{cve_id}",
                'source': 'CISA KEV',
                'category': 'soc-vuln',
                'published': dt.isoformat(),
                'readTime': 2,
                'summary': short_summary,
                'content': full_content,
                'image': ""
            })
            if len(articles) >= MAX_PER_SOURCE:
                break
    except Exception as e:
        print(f"[!] CISA KEV error: {e}")
    return articles


def fetch_tryhackme():
    articles = []
    base_url = 'https://tryhackme.com/resources/blog'
    try:
        resp = requests.get(base_url, headers=HEADERS, timeout=12)
        soup = BeautifulSoup(resp.text, 'html.parser')
        seen = set()
        for a in soup.find_all('a', href=True):
            href = a['href']
            if '/resources/blog/' not in href or href.rstrip('/') == '/resources/blog':
                continue
            full_url = urljoin('https://tryhackme.com', href.split('?')[0])
            if full_url in seen:
                continue
            title = clean_text(a.get_text(" ", strip=True))
            title = re.sub(
                r'^(Blog|Careers|Threats|Newsroom)\s*•\s*\d+\s*min\s*read\s*',
                '',
                title,
                flags=re.IGNORECASE
            )
            if len(title) < 15:
                continue
            seen.add(full_url)
            og_img, page_text = fetch_page_details(full_url)
            full_content = page_text or f"Hands-on cybersecurity walkthrough and threat analysis from TryHackMe: {title}."
            articles.append({
                'id': hashlib.md5(full_url.encode()).hexdigest(),
                'title': title,
                'url': full_url,
                'source': 'TryHackMe',
                'category': 'red-team',
                'published': datetime.now(timezone.utc).isoformat(),
                'readTime': estimate_read_time(full_content),
                'summary': make_short_summary(full_content),
                'content': full_content,
                'image': og_img
            })
            if len(articles) >= MAX_PER_SOURCE:
                break
    except Exception as e:
        print(f"[!] TryHackMe error: {e}")
    return articles


def fetch_dfir_html_fallback():
    articles = []
    try:
        resp = requests.get('https://thedfirreport.com/', headers=HEADERS, timeout=12)
        if resp.status_code != 200:
            return []
        soup = BeautifulSoup(resp.text, 'html.parser')
        seen = set()
        for art in soup.find_all('article'):
            a = art.find('a', href=True)
            if not a:
                continue
            link = a['href'].strip()
            if not link.startswith('https://thedfirreport.com/20') or link in seen:
                continue
            heading = art.find(['h1', 'h2', 'h3'])
            title = clean_text(heading.get_text() if heading else a.get_text())
            if len(title) < 12:
                continue
            seen.add(link)
            p = art.find('p')
            excerpt = clean_text(p.get_text()) if p else f"Intrusion case study from The DFIR Report: {title}."
            img_tag = art.find('img', src=True)
            img = img_tag['src'] if img_tag and not img_tag['src'].startswith('data:') else ""
            og_img, page_text = fetch_page_details(link)
            if not img:
                img = og_img
            full_content = page_text if len(page_text) > len(excerpt) else excerpt
            articles.append({
                'id': hashlib.md5(link.encode()).hexdigest(),
                'title': title,
                'url': link,
                'source': 'The DFIR Report',
                'category': 'threat-intel',
                'published': datetime.now(timezone.utc).isoformat(),
                'readTime': estimate_read_time(full_content),
                'summary': make_short_summary(full_content, excerpt),
                'content': full_content,
                'image': img
            })
            if len(articles) >= MAX_PER_SOURCE:
                break
    except Exception as e:
        print(f"[!] The DFIR Report fallback error: {e}")
    return articles


def fetch_single_source(src):
    name = src['name']
    category = src['category']
    cutoff = datetime.now(timezone.utc) - timedelta(days=src['max_age_days'])

    for url in src['urls']:
        try:
            resp = requests.get(url, headers=HEADERS, timeout=12, allow_redirects=True)
            if resp.status_code != 200:
                continue
            feed = feedparser.parse(resp.content)
            if not feed.entries:
                continue

            items = []
            for entry in feed.entries:
                dt = parse_entry_date(entry)
                if dt < cutoff:
                    continue

                title = clean_text(entry.get('title', ''))
                link = entry.get('link', '').strip()
                if not title or not link:
                    continue

                raw_content = ""
                if entry.get('content') and isinstance(entry['content'], list):
                    raw_content = entry['content'][0].get('value', '')
                raw_summary = entry.get('summary') or entry.get('description') or ''

                feed_text = extract_rich_html_text(raw_content or raw_summary)
                img = extract_feed_image(entry, raw_content or raw_summary)

                page_img, page_text = fetch_page_details(link)
                if not img:
                    img = page_img

                full_content = page_text if len(page_text) > len(feed_text) else feed_text
                if not full_content:
                    full_content = f"Technical report from {name}: {title}."

                items.append({
                    'id': hashlib.md5(link.encode()).hexdigest(),
                    'title': title,
                    'url': link,
                    'source': name,
                    'category': category,
                    'published': dt.isoformat(),
                    'readTime': estimate_read_time(full_content),
                    'summary': make_short_summary(full_content),
                    'content': full_content[:MAX_CONTENT_CHARS],
                    'image': img
                })
                if len(items) >= MAX_PER_SOURCE:
                    break

            if items:
                return items
        except Exception as e:
            print(f"[!] {name} ({url}) error: {e}")
    return []


def send_telegram_notifications(new_articles):
    token = os.environ.get('TG_BOT_TOKEN', '').strip()
    chat_id = os.environ.get('TG_CHAT_ID', '').strip()

    if not token or not chat_id:
        print("Telegram secrets not configured; skipping Telegram push.")
        return

    if not new_articles:
        print("No new articles to post to Telegram.")
        return

    api_base = f"https://api.telegram.org/bot{token}"
    posted = 0

    for art in new_articles[:MAX_TG_POSTS_PER_RUN]:
        cat_tag = CATEGORY_TAGS.get(art.get('category', ''), '#CyberSec')
        source = html.escape(art.get('source', 'CyberNW'))
        title = html.escape(art.get('title', ''))
        summary = html.escape(art.get('summary', ''))
        url = art.get('url', 'https://romansemenenko.github.io/CyberNW/')
        read_time = art.get('readTime', 3)
        image_url = (art.get('image') or '').strip()

        message_html = (
            f"{cat_tag} • <b>{source}</b>\n\n"
            f"<b><a href=\"{url}\">{title}</a></b>\n\n"
            f"{summary}\n\n"
            f"⏱ {read_time} min read  |  <a href=\"{url}\">Read Original ↗</a>  •  <a href=\"https://romansemenenko.github.io/CyberNW/\">Open CyberNW</a>"
        )

        sent = False
        if image_url.startswith('http') and len(message_html) <= 1000:
            try:
                r = requests.post(
                    f"{api_base}/sendPhoto",
                    json={
                        'chat_id': chat_id,
                        'photo': image_url,
                        'caption': message_html,
                        'parse_mode': 'HTML'
                    },
                    timeout=12
                )
                if r.status_code == 200 and r.json().get('ok'):
                    sent = True
            except Exception:
                pass

        if not sent:
            try:
                r = requests.post(
                    f"{api_base}/sendMessage",
                    json={
                        'chat_id': chat_id,
                        'text': message_html,
                        'parse_mode': 'HTML',
                        'disable_web_page_preview': False
                    },
                    timeout=12
                )
                if r.status_code == 200 and r.json().get('ok'):
                    sent = True
                else:
                    print(f"[!] Telegram sendMessage failed: {r.text}")
            except Exception as e:
                print(f"[!] Telegram request error: {e}")

        if sent:
            posted += 1
            time.sleep(1.5)

    print(f"Posted {posted} article(s) to Telegram.")


def main():
    os.makedirs('data', exist_ok=True)
    print("Fetching curated cybersecurity intelligence with full article text...")

    old_ids = set()
    old_urls = set()
    if os.path.exists(DATA_FILE):
        try:
            with open(DATA_FILE, 'r', encoding='utf-8') as f:
                for item in json.load(f):
                    if item.get('id'):
                        old_ids.add(item['id'])
                    if item.get('url'):
                        old_urls.add(item['url'])
        except Exception as e:
            print(f"[!] Could not read previous {DATA_FILE}: {e}")

    all_articles = []
    all_articles.extend(fetch_cisa_kev())
    for src in SOURCES:
        fetched = fetch_single_source(src)
        if not fetched and src['name'] == 'The DFIR Report':
            fetched = fetch_dfir_html_fallback()
        print(f"  - {src['name']}: {len(fetched)} items")
        all_articles.extend(fetched)
    thm = fetch_tryhackme()
    print(f"  - TryHackMe: {len(thm)} items")
    all_articles.extend(thm)

    seen_urls = set()
    seen_titles = set()
    unique = []
    for item in all_articles:
        norm_title = re.sub(r'[^a-z0-9]', '', item['title'].lower())[:60]
        if item['url'] in seen_urls or norm_title in seen_titles:
            continue
        seen_urls.add(item['url'])
        seen_titles.add(norm_title)
        unique.append(item)

    unique.sort(key=lambda x: x['published'], reverse=True)

    blue_pool = [a for a in unique if a['category'] in ('threat-intel', 'soc-vuln')]
    red_pool = [a for a in unique if a['category'] == 'red-team']

    blue_limit = int(MAX_ITEMS * RATIO_BLUE)
    red_limit = MAX_ITEMS - blue_limit

    curated = blue_pool[:blue_limit] + red_pool[:red_limit]
    curated.sort(key=lambda x: x['published'], reverse=True)

    with open(DATA_FILE, 'w', encoding='utf-8') as f:
        json.dump(curated, f, indent=2, ensure_ascii=False)

    ti_count = sum(1 for a in curated if a['category'] == 'threat-intel')
    soc_count = sum(1 for a in curated if a['category'] == 'soc-vuln')
    red_count = sum(1 for a in curated if a['category'] == 'red-team')
    print(f"\nSaved {len(curated)} total articles -> threat-intel: {ti_count}, soc-vuln: {soc_count}, red-team: {red_count}")

    new_articles = [
        a for a in curated
        if a['id'] not in old_ids and a['url'] not in old_urls
    ]
    new_articles.reverse()

    if not new_articles and os.environ.get('TG_FORCE_LATEST', '').lower() == 'true' and curated:
        new_articles = [curated[0]]

    send_telegram_notifications(new_articles)


if __name__ == '__main__':
    main()
