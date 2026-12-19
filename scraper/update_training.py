import hashlib
import json
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
TRAINING_JSON = ROOT / "data" / "training.json"
STATE_JSON = ROOT / "data" / "training_state.json"

MAX_CHUNK_CHARS = 3500
MAX_TOPICS = 180
MAX_FLASHCARDS = 600
MAX_EXAMS = 52
DIFFICULTY_LEVEL = "beginner"


def load_json(path: Path, default):
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception as exc:
        print(f"[warn] Could not parse {path.name}: {exc}", file=sys.stderr)
        return default


def save_json(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(data, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def to_doc_export_url(raw_url: str) -> str:
    url = raw_url.strip()
    if "/document/d/e/" in url:
        base = url.split("?")[0].split("#")[0]
        if base.endswith("/pub"):
            return f"{base}?output=txt"
        return url
    match = re.search(r"/document/d/([a-zA-Z0-9_-]+)", url)
    if match:
        return f"https://docs.google.com/document/d/{match.group(1)}/export?format=txt"
    return url


def fetch_doc_text(raw_url: str) -> str:
    local_candidate = Path(raw_url).expanduser()
    if local_candidate.exists() and local_candidate.is_file():
        return local_candidate.read_text(encoding="utf-8").lstrip("\ufeff").strip()

    export_url = to_doc_export_url(raw_url)
    resp = requests.get(export_url, timeout=45, allow_redirects=True)
    if resp.status_code != 200:
        raise RuntimeError(
            f"Не вдалося завантажити конспект (HTTP {resp.status_code}). "
            "Перевір TRAINING_DOC_URL і доступ 'Усі, хто має посилання -> Переглядач'."
        )
    resp.encoding = "utf-8"
    text = resp.text.lstrip("\ufeff").strip()
    head = text[:400].lower()
    if "<html" in head or "<!doctype html" in head or "accounts.google.com" in resp.url:
        raise RuntimeError(
            "Замість тексту конспекту прийшла HTML-сторінка входу Google. "
            "Відкрий доступ до документа: Поділитися -> Усі, хто має посилання -> Переглядач."
        )
    if len(text) < 80:
        raise RuntimeError("Текст конспекту занадто короткий для генерації матеріалу.")
    return text


def split_into_chunks(text: str, max_chars: int = MAX_CHUNK_CHARS) -> list[str]:
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
    chunks: list[str] = []
    current: list[str] = []
    current_len = 0

    for para in paragraphs:
        if len(para) > max_chars:
            if current:
                chunks.append("\n\n".join(current))
                current = []
                current_len = 0
            for start in range(0, len(para), max_chars):
                piece = para[start : start + max_chars].strip()
                if piece:
                    chunks.append(piece)
            continue

        added = len(para) + (2 if current else 0)
        if current_len + added > max_chars and current:
            chunks.append("\n\n".join(current))
            current = [para]
            current_len = len(para)
        else:
            current.append(para)
            current_len += added

    if current:
        chunks.append("\n\n".join(current))
    return chunks


def hash_text(text: str) -> str:
    norm = re.sub(r"\s+", " ", text.strip())
    return hashlib.sha256(norm.encode("utf-8")).hexdigest()[:16]


def extract_json_object(raw_text: str) -> dict:
    cleaned = raw_text.strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*```$", "", cleaned)
    try:
        obj = json.loads(cleaned)
    except json.JSONDecodeError:
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start == -1 or end == -1 or end <= start:
            raise ValueError(f"Gemini повернув не-JSON: {cleaned[:300]}")
        obj = json.loads(cleaned[start : end + 1])
    if not isinstance(obj, dict):
        raise ValueError("Очікувався JSON-об'єкт верхнього рівня.")
    return obj


def call_gemini(api_key: str, model: str, prompt: str) -> dict:
    clean_model = model.strip()
    if clean_model.startswith("models/"):
        clean_model = clean_model[len("models/") :]
    endpoint = f"https://generativelanguage.googleapis.com/v1beta/models/{clean_model}:generateContent"
    headers = {
        "Content-Type": "application/json",
        "x-goog-api-key": api_key,
    }
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.4,
            "responseMimeType": "application/json",
        },
    }
    resp = requests.post(endpoint, headers=headers, json=payload, timeout=90)
    if resp.status_code != 200:
        raise RuntimeError(
            f"Помилка Gemini API ({resp.status_code}) для моделі '{clean_model}': "
            f"{resp.text[:500]}"
        )
    data = resp.json()
    candidates = data.get("candidates") or []
    if not candidates:
        raise RuntimeError(f"Gemini не повернув candidates: {str(data)[:400]}")
    parts = (candidates[0].get("content") or {}).get("parts") or []
    text = "".join(p.get("text", "") for p in parts if isinstance(p, dict))
    if not text.strip():
        raise RuntimeError("Порожня текстова відповідь від Gemini.")
    return extract_json_object(text)


def validate_daily_payload(obj: dict) -> tuple[dict, list[dict]]:
    topic = obj.get("daily_topic")
    cards = obj.get("flashcards")
    if not isinstance(topic, dict):
        raise ValueError("Відсутній об'єкт daily_topic.")
    for field in ("title", "summary"):
        if not isinstance(topic.get(field), str) or not topic[field].strip():
            raise ValueError(f"Порожнє поле daily_topic.{field}.")
    if not isinstance(topic.get("key_points"), list) or not topic["key_points"]:
        raise ValueError("Порожній список daily_topic.key_points.")
    if not isinstance(cards, list) or not cards:
        raise ValueError("Порожній список flashcards.")

    clean_cards = []
    for c in cards:
        if not isinstance(c, dict):
            continue
        term = str(c.get("term", "")).strip()
        q = str(c.get("q", "")).strip()
        a = str(c.get("a", "")).strip()
        opts = [str(o).strip() for o in (c.get("opts") or []) if str(o).strip()]
        ans = c.get("ans", 0)
        if not (term and q and a and len(opts) >= 2):
            continue
        if not isinstance(ans, int) or ans < 0 or ans >= len(opts):
            ans = 0
        clean_cards.append(
            {
                "term": term,
                "q": q,
                "a": a,
                "note": str(c.get("note", "")).strip(),
                "opts": opts,
                "ans": ans,
            }
        )
    if not clean_cards:
        raise ValueError("Жодна згенерована картка не пройшла валідацію.")
    return topic, clean_cards


def validate_exam_payload(obj: dict) -> dict:
    title = str(obj.get("title", "")).strip()
    questions = obj.get("questions")
    if not title or not isinstance(questions, list) or not questions:
        raise ValueError("Невірна структура тижневого тесту.")

    clean_qs = []
    for q_item in questions:
        if not isinstance(q_item, dict):
            continue
        q_text = str(q_item.get("q", "")).strip()
        opts = [str(o).strip() for o in (q_item.get("opts") or []) if str(o).strip()]
        raw_idx = q_item.get("correct_indices")
        if not isinstance(raw_idx, list):
            continue
        valid_idx = sorted({int(i) for i in raw_idx if isinstance(i, int) and 0 <= i < len(opts)})
        if not (q_text and len(opts) >= 3 and valid_idx):
            continue
        clean_qs.append(
            {
                "q": q_text,
                "opts": opts,
                "correct_indices": valid_idx,
                "type": "multi" if len(valid_idx) > 1 else "single",
                "explanation": str(q_item.get("explanation", "")).strip(),
            }
        )
    if len(clean_qs) < 3:
        raise ValueError("Замало валідних питань у тижневому тесті.")
    return {"title": title, "questions": clean_qs}


def build_daily_prompt(chunk: str, covered_topics: list[str], chunk_num: int, total_chunks: int) -> str:
    avoid = ", ".join(covered_topics[-35:]) if covered_topics else "поки немає"
    return f"""Ти — наставник із кібербезпеки. Створи ОДИН щоденний навчальний розбір українською мовою для студента-початківця: пояснюй просто, чітко, на практичних аналогіях, без зайвого академічного жаргону (будь-яку абревіатуру одразу розшифровуй).

Ось фрагмент конспекту ({chunk_num}/{total_chunks}):
\"\"\"
{chunk}
\"\"\"

Вже пройдені теми (НЕ дублюй їх назву і фокус, вибери інший аспект із цього фрагмента):
{avoid}

Поверни ЛИШЕ валідний JSON за цією схемою:
{{
  "daily_topic": {{
    "title": "Коротка зрозуміла назва теми",
    "summary": "2-3 речення простою мовою про суть теми",
    "key_points": ["3-5 коротких пунктів — що важливо запам'ятати"],
    "analogy": "Проста аналогія з повсякденного життя",
    "example": "Короткий реальний приклад у кібербезпеці (можна з командою в `бектиках`)",
    "practice_tip": "1 проста практична дія на 5 хвилин, щоб закріпити тему"
  }},
  "flashcards": [
    {{
      "term": "Термін",
      "q": "Чітке питання",
      "a": "Лаконічна правильна відповідь",
      "note": "Необов'язкова підказка (або порожній рядок)",
      "opts": ["Варіант 1", "Варіант 2", "Варіант 3", "Варіант 4"],
      "ans": 0
    }}
  ]
}}
Згенеруй рівно 3 картки у масиві flashcards, кожна має 4 варіанти opts і правильний 0-based індекс ans."""


def build_exam_prompt(topics: list[dict], today: str) -> str:
    digest = "\n".join(
        f"- {t.get('date')}: {t.get('title')} — {t.get('summary')}"
        for t in topics[-7:]
    )
    return f"""Ти — наставник із кібербезпеки. На основі тем тижня нижче створи короткий тижневий тест українською мовою для студента-початківця.

Теми:
{digest}

Поверни ЛИШЕ валідний JSON за схемою:
{{
  "title": "Тижневий тест · {today}",
  "questions": [
    {{
      "q": "Текст питання (якщо кілька правильних відповідей — явно вкажи 'обери всі правильні')",
      "opts": ["Варіант A", "Варіант B", "Варіант C", "Варіант D"],
      "correct_indices": [0, 2],
      "explanation": "Коротке зрозуміле пояснення"
    }}
  ]
}}
Створи рівно 6 питань: мінімум 2 питання з кількома правильними відповідями (multi-select, 2 або 3 індекси у correct_indices) і решта з однією правильною відповіддю."""


def main() -> None:
    dry_run = "--dry-run" in sys.argv
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    doc_url = os.environ.get("TRAINING_DOC_URL", "").strip()
    model = os.environ.get("GEMINI_MODEL", "").strip()
    force_exam = os.environ.get("FORCE_EXAM", "0").strip().lower() in ("1", "true", "yes")

    missing = []
    if not api_key:
        missing.append("GEMINI_API_KEY")
    if not doc_url:
        missing.append("TRAINING_DOC_URL")
    if not model:
        missing.append("GEMINI_MODEL")
    if missing:
        print(f"[error] Відсутні змінні середовища: {', '.join(missing)}", file=sys.stderr)
        sys.exit(1)

    now = datetime.now(timezone.utc)
    today = now.date().isoformat()

    print("[info] Завантажую конспект...")
    doc_text = fetch_doc_text(doc_url)
    chunks = split_into_chunks(doc_text)
    doc_hash = hash_text(doc_text)
    print(f"[info] Знайдено {len(chunks)} фрагментів (doc_hash={doc_hash}).")

    state = load_json(
        STATE_JSON,
        {
            "version": 1,
            "difficulty": DIFFICULTY_LEVEL,
            "doc_hash": "",
            "total_chunks": 0,
            "processed_hashes": [],
            "review_cursor": 0,
            "covered_topics": [],
            "last_run_date": "",
            "last_exam_date": "",
        },
    )
    data = load_json(
        TRAINING_JSON,
        {
            "meta": {"version": 1, "difficulty": DIFFICULTY_LEVEL, "updated_at": None},
            "daily_topics": [],
            "flashcards": [],
            "exams": [],
        },
    )

    processed = set(state.get("processed_hashes") or [])
    selected_idx = None
    for idx, ch in enumerate(chunks):
        if hash_text(ch) not in processed:
            selected_idx = idx
            break

    if selected_idx is None:
        cursor = int(state.get("review_cursor") or 0) % len(chunks)
        selected_idx = cursor
        state["review_cursor"] = (cursor + 1) % len(chunks)
        print(f"[info] Усі фрагменти вже пройдені, режим повторення: #{selected_idx + 1}/{len(chunks)}")
    else:
        print(f"[info] Обробляю новий фрагмент #{selected_idx + 1}/{len(chunks)}")

    chosen_chunk = chunks[selected_idx]
    chosen_hash = hash_text(chosen_chunk)
    covered = list(state.get("covered_topics") or [])

    print(f"[info] Генерую щоденний розбір через модель {model}...")
    daily_raw = call_gemini(
        api_key,
        model,
        build_daily_prompt(chosen_chunk, covered, selected_idx + 1, len(chunks)),
    )
    topic_obj, new_cards = validate_daily_payload(daily_raw)

    topic_entry = {
        "id": f"topic-{today}",
        "date": today,
        "level": state.get("difficulty", DIFFICULTY_LEVEL),
        "title": topic_obj["title"].strip(),
        "summary": topic_obj["summary"].strip(),
        "key_points": [str(p).strip() for p in topic_obj["key_points"] if str(p).strip()],
        "analogy": str(topic_obj.get("analogy", "")).strip(),
        "example": str(topic_obj.get("example", "")).strip(),
        "practice_tip": str(topic_obj.get("practice_tip", "")).strip(),
        "source_chunk": f"{selected_idx + 1}/{len(chunks)}",
    }

    card_entries = []
    for idx, card in enumerate(new_cards, start=1):
        card_entries.append(
            {
                "id": f"ai-{today}-f{idx}",
                "date": today,
                "topic_id": topic_entry["id"],
                **card,
            }
        )

    topics = [t for t in (data.get("daily_topics") or []) if t.get("date") != today]
    topics.append(topic_entry)
    topics = topics[-MAX_TOPICS:]

    flashcards = [c for c in (data.get("flashcards") or []) if c.get("date") != today]
    flashcards.extend(card_entries)
    flashcards = flashcards[-MAX_FLASHCARDS:]

    exams = list(data.get("exams") or [])
    is_sunday = now.weekday() == 6
    if is_sunday or force_exam:
        print("[info] Генерую тижневий тест (multi-select)...")
        exam_raw = call_gemini(api_key, model, build_exam_prompt(topics, today))
        exam_valid = validate_exam_payload(exam_raw)
        exam_entry = {
            "id": f"exam-{today}",
            "date": today,
            "title": exam_valid["title"],
            "questions": exam_valid["questions"],
        }
        exams = [e for e in exams if e.get("date") != today]
        exams.append(exam_entry)
        exams = exams[-MAX_EXAMS:]
        state["last_exam_date"] = today

    data["daily_topics"] = topics
    data["flashcards"] = flashcards
    data["exams"] = exams
    data["meta"] = {
        "version": 1,
        "difficulty": state.get("difficulty", DIFFICULTY_LEVEL),
        "updated_at": now.isoformat().replace("+00:00", "Z"),
        "total_topics": len(topics),
        "total_flashcards": len(flashcards),
        "total_exams": len(exams),
    }

    if chosen_hash not in processed:
        processed.add(chosen_hash)
    state["processed_hashes"] = sorted(processed)
    state["doc_hash"] = doc_hash
    state["total_chunks"] = len(chunks)
    if topic_entry["title"] not in covered:
        covered.append(topic_entry["title"])
    state["covered_topics"] = covered[-200:]
    state["last_run_date"] = today

    if dry_run:
        print("[dry-run] Тема:", topic_entry["title"])
        print("[dry-run] Карток:", len(card_entries))
        print("[dry-run] Тестів у базі:", len(exams))
        return

    save_json(TRAINING_JSON, data)
    save_json(STATE_JSON, state)
    print(f"[done] Оновлено: тема '{topic_entry['title']}', карток +{len(card_entries)}, тестів усього {len(exams)}.")


if __name__ == "__main__":
    main()
