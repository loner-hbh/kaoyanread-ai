"""
Multi-source open-access / RSS English periodical fetcher for Kaoyan English reading.
Fetches previous-day candidate articles, extracts clean paragraph text via Trafilatura,
deduplicates, and outputs a standard candidate pool JSON file.
"""
from __future__ import annotations

import json
import re
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import asdict, dataclass
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Optional
import feedparser
import httpx
import trafilatura

from app.config import get_settings


@dataclass
class FeedSource:
    name: str
    url: str
    default_category: str  # 科技 | 经济 | 社会文化 | 教育医疗


# High-quality open/RSS sources closely matching Kaoyan English I & II source profiles
DEFAULT_SOURCES: list[FeedSource] = [
    FeedSource("The Guardian · Opinion", "https://www.theguardian.com/uk/commentisfree/rss", "社会文化"),
    FeedSource("The Guardian · Technology", "https://www.theguardian.com/uk/technology/rss", "科技"),
    FeedSource("The Guardian · Science", "https://www.theguardian.com/science/rss", "教育医疗"),
    FeedSource("The Guardian · Business", "https://www.theguardian.com/uk/business/rss", "经济"),
    FeedSource("The Conversation", "https://theconversation.com/global/articles.atom", "社会文化"),
    FeedSource("Aeon Essays", "https://aeon.co/feed.rss", "社会文化"),
    FeedSource("MIT Technology Review", "https://www.technologyreview.com/feed/", "科技"),
    FeedSource("Nature News", "https://www.nature.com/nature.rss", "教育医疗"),
    FeedSource("NPR · Business", "https://feeds.npr.org/1006/rss.xml", "经济"),
    FeedSource("NPR · Science", "https://feeds.npr.org/1007/rss.xml", "科技"),
    FeedSource("NPR · Health", "https://feeds.npr.org/1128/rss.xml", "教育医疗"),
    FeedSource("ScienceDaily", "https://www.sciencedaily.com/rss/top/science.xml", "科技"),
]

_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)


@dataclass
class CandidateArticle:
    candidate_id: str
    title: str
    source_name: str
    source_url: str
    default_category: str
    published_at: str
    summary: str
    word_count: int
    paragraphs: list[str]


def _parse_entry_date(entry) -> Optional[datetime]:
    for key in ("published", "updated"):
        raw = entry.get(key)
        if raw:
            try:
                dt = parsedate_to_datetime(raw)
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=timezone.utc)
                return dt.astimezone(timezone.utc)
            except Exception:
                try:
                    dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
                    if dt.tzinfo is None:
                        dt = dt.replace(tzinfo=timezone.utc)
                    return dt.astimezone(timezone.utc)
                except Exception:
                    pass
    for key in ("published_parsed", "updated_parsed"):
        tp = entry.get(key)
        if tp:
            try:
                return datetime(*tp[:6], tzinfo=timezone.utc)
            except Exception:
                pass
    return None


_PROMO_PATTERNS = (
    "subscribe to",
    "sign up for our newsletter",
    "all rights reserved",
    "cookie policy",
    "read more:",
    "photograph:",
    "listen to the ",
    "weekly climate newsletter",
    "weekly newsletter",
    "daily newsletter",
)

_PROMO_REGEXES = [
    re.compile(r"\bfollow the\b.+\bnewsletter\b", re.I),
    re.compile(r"\bthis article is from\b.+\bnewsletter\b", re.I),
    re.compile(r"\bsign up (?:for|to)\b.+\bnewsletter\b", re.I),
    re.compile(r"\bget (?:our|the)\b.+\bnewsletter\b", re.I),
    re.compile(r"\blisten to\b.+\bpodcast\b", re.I),
]


def _strip_inline_markdown(text: str) -> str:
    # Convert [label](url) -> label
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    # Remove bold/italic/code wrappers while keeping inner text
    text = re.sub(r"\*\*([^*]+)\*\*", r"\1", text)
    text = re.sub(r"__([^_]+)__", r"\1", text)
    text = re.sub(r"(?<!\w)\*([^*\n]+)\*(?!\w)", r"\1", text)
    text = re.sub(r"`([^`]+)`", r"\1", text)
    return text


def _is_heading_block(p: str) -> bool:
    if p.startswith("## "):
        return True
    if re.match(r"^\d+[\.\)]\s+\S", p) and len(p) <= 140:
        return True
    words = p.split()
    if (
        2 <= len(words) <= 13
        and len(p) <= 110
        and not p.startswith(("-", ">", '"', "“"))
        and not p.endswith((".", "!", '"', "”", ":", ";"))
    ):
        return True
    return False


def _clean_paragraphs(text: str) -> list[str]:
    if not text:
        return []
    # Split preserving individual markdown headings/list items even on single newlines
    lines = text.splitlines()
    raw_paras: list[str] = []
    buf: list[str] = []

    def flush_buf():
        if buf:
            raw_paras.append(" ".join(buf).strip())
            buf.clear()

    for line in lines:
        s = line.strip()
        if not s:
            flush_buf()
            continue
        if re.match(r"^(?:#{1,6}\s+|[-*•]\s+|>\s+)", s):
            flush_buf()
            raw_paras.append(s)
        else:
            buf.append(s)
    flush_buf()

    cleaned: list[str] = []
    for p in raw_paras:
        prefix = ""
        m_head = re.match(r"^#{1,6}\s+(.*)$", p)
        m_list = re.match(r"^[-*•]\s+(.*)$", p)
        m_quote = re.match(r"^>\s+(.*)$", p)
        if m_head:
            prefix = "## "
            body = m_head.group(1)
        elif m_list:
            prefix = "- "
            body = m_list.group(1)
        elif m_quote:
            prefix = "> "
            body = m_quote.group(1)
        else:
            body = p

        body = _strip_inline_markdown(body)
        body = re.sub(r"\s+", " ", body).strip()
        if not body:
            continue

        low = body.lower()
        if any(bad in low for bad in _PROMO_PATTERNS) or any(rx.search(body) for rx in _PROMO_REGEXES):
            continue

        # Allow short subheadings & list items (>= 8 chars); filter tiny fragments for plain body
        is_structural = bool(prefix) or bool(re.match(r"^\d+[\.\)]\s+\S", body))
        min_len = 8 if is_structural else 35
        if len(body) < min_len:
            continue

        cleaned.append(f"{prefix}{body}")
    return cleaned


def _fetch_single_feed(source: FeedSource, cutoff_utc: datetime, max_per_source: int = 8) -> list[dict]:
    items: list[dict] = []
    try:
        with httpx.Client(
            headers={"User-Agent": _USER_AGENT},
            follow_redirects=True,
            timeout=15.0,
        ) as client:
            resp = client.get(source.url)
            if resp.status_code != 200:
                return []
            feed = feedparser.parse(resp.content)
    except Exception:
        return []

    for entry in feed.entries[: max_per_source * 2]:
        link = (entry.get("link") or "").strip()
        title = re.sub(r"\s+", " ", (entry.get("title") or "").strip())
        if not link or not title:
            continue
        # Skip live blogs, podcasts, videos, crosswords, quizzes
        low_title = title.lower()
        low_link = link.lower()
        if any(
            skip in low_link or skip in low_title
            for skip in ("/live/", "/video/", "/audio/", "/podcast/", "crossword", "quiz:", "gallery", "/pictures/")
        ):
            continue

        pub_dt = _parse_entry_date(entry)
        if pub_dt and pub_dt < cutoff_utc:
            continue

        raw_summary = re.sub(r"<[^>]+>", " ", entry.get("summary") or "")
        raw_summary = re.sub(r"\s+", " ", raw_summary).strip()[:500]
        items.append(
            {
                "title": title,
                "source_name": source.name,
                "source_url": link,
                "default_category": source.default_category,
                "published_at": pub_dt.isoformat() if pub_dt else "",
                "summary": raw_summary,
            }
        )
        if len(items) >= max_per_source:
            break
    return items


def _extract_article_body(item: dict) -> Optional[CandidateArticle]:
    url = item["source_url"]
    try:
        with httpx.Client(
            headers={"User-Agent": _USER_AGENT},
            follow_redirects=True,
            timeout=18.0,
        ) as client:
            resp = client.get(url)
            if resp.status_code != 200 or len(resp.text) < 500:
                return None
            html = resp.text
    except Exception:
        return None

    extracted = trafilatura.extract(
        html,
        output_format="markdown",
        include_comments=False,
        include_tables=False,
        include_links=False,
        include_images=False,
        include_formatting=True,
        no_fallback=False,
        favor_precision=True,
    )
    if not extracted:
        return None

    paragraphs = _clean_paragraphs(extracted)
    # Remove leading paragraph if it simply duplicates the article title
    norm_title = re.sub(r"[^a-z0-9]+", "", item["title"].lower())
    while paragraphs:
        first_plain = re.sub(r"^(?:##\s+|-\s+|>\s+)", "", paragraphs[0])
        if re.sub(r"[^a-z0-9]+", "", first_plain.lower()) == norm_title:
            paragraphs.pop(0)
        else:
            break
    if len(paragraphs) < 3:
        return None

    word_count = sum(len(p.split()) for p in paragraphs)
    # Kaoyan-friendly length range (filter out stubs; trim very long essays to ~1100 words cleanly on paragraph boundary)
    if word_count < 260:
        return None
    if word_count > 1300:
        trimmed: list[str] = []
        acc = 0
        for p in paragraphs:
            wc = len(p.split())
            if acc + wc > 1150 and len(trimmed) >= 5:
                break
            trimmed.append(p)
            acc += wc
        # Never leave an orphan dangling subheading at the end of a trimmed article
        while len(trimmed) > 3 and _is_heading_block(trimmed[-1]):
            acc -= len(trimmed.pop().split())
        paragraphs = trimmed
        word_count = acc

    return CandidateArticle(
        candidate_id="",
        title=item["title"],
        source_name=item["source_name"],
        source_url=url,
        default_category=item["default_category"],
        published_at=item["published_at"],
        summary=item["summary"] or paragraphs[0][:280],
        word_count=word_count,
        paragraphs=paragraphs,
    )


def fetch_daily_candidates(
    edition_date: str,
    lookback_hours: int = 48,
    max_candidates: int = 45,
    exclude_urls: Optional[set[str]] = None,
) -> tuple[Path, list[CandidateArticle]]:
    """Fetch, extract, deduplicate, and persist candidate articles for `edition_date`."""
    settings = get_settings()
    cutoff_utc = datetime.now(timezone.utc) - timedelta(hours=lookback_hours)
    exclude_urls = exclude_urls or set()

    raw_items: list[dict] = []
    with ThreadPoolExecutor(max_workers=6) as pool:
        futs = [pool.submit(_fetch_single_feed, src, cutoff_utc) for src in DEFAULT_SOURCES]
        for fut in as_completed(futs):
            raw_items.extend(fut.result())

    # Deduplicate by URL and normalized title
    seen_urls: set[str] = set(exclude_urls)
    seen_titles: set[str] = set()
    deduped_items: list[dict] = []
    for item in raw_items:
        url = item["source_url"].split("?")[0]
        norm_title = re.sub(r"[^a-z0-9]+", "", item["title"].lower())
        if url in seen_urls or norm_title in seen_titles:
            continue
        seen_urls.add(url)
        seen_titles.add(norm_title)
        deduped_items.append(item)

    candidates: list[CandidateArticle] = []
    with ThreadPoolExecutor(max_workers=8) as pool:
        futs = [pool.submit(_extract_article_body, item) for item in deduped_items[: max_candidates + 20]]
        for fut in as_completed(futs):
            res = fut.result()
            if res is not None:
                candidates.append(res)
                if len(candidates) >= max_candidates:
                    break

    # Assign stable candidate IDs and sort by source diversity + word count near Kaoyan sweet spot (500-850 words)
    candidates.sort(key=lambda c: abs(c.word_count - 650))
    for idx, cand in enumerate(candidates, start=1):
        cand.candidate_id = f"C{idx:02d}"

    out_path = settings.candidates_dir / f"{edition_date}.json"
    payload = {
        "edition_date": edition_date,
        "fetched_at": datetime.now(timezone.utc).isoformat(),
        "total_feeds_scanned": len(DEFAULT_SOURCES),
        "total_candidates": len(candidates),
        "candidates": [asdict(c) for c in candidates],
    }
    out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return out_path, candidates
