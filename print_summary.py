import json
from collections import Counter

with open('data/news.json', 'r') as f:
    articles = json.load(f)

categories = Counter(a['category'] for a in articles)
print("Articles per category:")
for cat, count in categories.items():
    print(f" - {cat}: {count}")
