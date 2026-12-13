"""Multi-source live job & internship search: ATS Boards + SimplifyJobs Internship/New-Grad Feeds + Remote Boards + Gemini Search Grounding + Full-Description Eligibility Audit."""

from __future__ import annotations

import asyncio
import hashlib
import html
import logging
import re
import time
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlparse

import httpx

from . import llm_service

logger = logging.getLogger(__name__)

# In-memory TTL cache (10 minutes) for fast repeat ATS & remote board queries
_FEED_CACHE: dict[str, tuple[float, list[dict[str, Any]]]] = {}
_CACHE_TTL_SECONDS = 600.0

ALL_SOURCES = [
    "ATS Boards",
    "Internship Boards",
    "Remote Boards",
    "LinkedIn",
    "Wellfound",
    "Honeywell",
    "Thales",
]

GREENHOUSE_BOARDS: list[tuple[str, str]] = [
    ("stripe", "Stripe"),
    ("figma", "Figma"),
    ("databricks", "Databricks"),
    ("anthropic", "Anthropic"),
    ("cloudflare", "Cloudflare"),
    ("datadog", "Datadog"),
    ("coinbase", "Coinbase"),
    ("airbnb", "Airbnb"),
    ("robinhood", "Robinhood"),
    ("scaleai", "Scale AI"),
    ("duolingo", "Duolingo"),
    ("discord", "Discord"),
    ("rubrik", "Rubrik"),
    ("gitlab", "GitLab"),
    ("canonical", "Canonical"),
    ("groww", "Groww"),
    ("zscaler", "Zscaler"),
    ("elastic", "Elastic"),
    ("mongodb", "MongoDB"),
    ("vercel", "Vercel"),
    ("twilio", "Twilio"),
    ("okta", "Okta"),
    ("samsara", "Samsara"),
    ("druva", "Druva"),
]

LEVER_BOARDS: list[tuple[str, str]] = [
    ("palantir", "Palantir"),
    ("cred", "CRED"),
    ("meesho", "Meesho"),
    ("paytm", "Paytm"),
]

ASHBY_BOARDS: list[tuple[str, str]] = [
    ("openai", "OpenAI"),
    ("perplexity", "Perplexity"),
    ("linear", "Linear"),
    ("ramp", "Ramp"),
    ("replit", "Replit"),
    ("coderabbit", "CodeRabbit"),
    ("composio", "Composio"),
    ("sarvam", "Sarvam AI"),
    ("snowflake", "Snowflake"),
    ("notion", "Notion"),
    ("cohere", "Cohere"),
    ("langchain", "LangChain"),
    ("elevenlabs", "ElevenLabs"),
]

GROUNDED_SOURCE_DOMAINS: dict[str, list[str]] = {
    "LinkedIn": ["linkedin.com/jobs"],
    "Wellfound": ["wellfound.com/jobs"],
    "Honeywell": ["careers.honeywell.com"],
    "Thales": ["careers.thalesgroup.com"],
    "Other": ["boards.greenhouse.io", "jobs.lever.co", "jobs.ashbyhq.com", "indeed.com"],
}

INTERN_PATTERNS = re.compile(r"\b(intern|internship|co-op|coop|apprentice|student|trainee|new grad)\b", re.I)

STOP_WORDS = {
    "a", "an", "the", "and", "or", "for", "of", "in", "on", "to", "with",
    "role", "job", "jobs", "position", "associate", "intern", "internship",
    "coop", "co-op", "trainee", "remote", "india", "bengaluru", "bangalore",
    "united", "states", "europe", "usa", "uk", "new", "grad",
}


def _strip_html(raw: str, max_len: int = 1600) -> str:
    text = html.unescape(raw or "")
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text[:max_len]


def _infer_source(url: str, raw_source: str = "") -> str:
    low_url = (url or "").lower()
    low_src = (raw_source or "").lower()
    if "linkedin.com" in low_url or "linkedin" in low_src:
        return "LinkedIn"
    if "wellfound.com" in low_url or "angel.co" in low_url or "wellfound" in low_src:
        return "Wellfound"
    if "honeywell" in low_url or "honeywell" in low_src:
        return "Honeywell"
    if "thales" in low_url or "thales" in low_src:
        return "Thales"
    if "internship boards" in low_src:
        return "Internship Boards"
    if any(d in low_url for d in ("greenhouse.io", "lever.co", "ashbyhq.com")):
        return "ATS Boards"
    if any(d in low_url for d in ("remotive.com", "arbeitnow.com", "jobicy.com", "himalayas.app")):
        return "Remote Boards"
    if raw_source in ALL_SOURCES:
        return raw_source
    return "Web Search"


def _detect_job_type(title: str, description: str = "", employment_type: str = "") -> str:
    combined = f"{title} {employment_type}"
    if re.search(r"\b(intern|internship|co-op|coop|apprentice|trainee)\b", combined, re.I):
        return "Internship"
    if "internship" in description[:200].lower():
        return "Internship"
    return "Full-Time"


def _parse_posted_date(posted_at: str | None, posted_label: str | None = None) -> tuple[str, str, float]:
    """Normalize ISO, epoch-ms/s, or relative dates into (iso_date, human_label, unix_ts)."""
    now = datetime.now(timezone.utc)
    raw = str(posted_at or "").strip()
    label = str(posted_label or "").strip()

    if raw.isdigit() and len(raw) >= 10:
        try:
            ts_val = int(raw) / (1000.0 if len(raw) >= 13 else 1.0)
            dt = datetime.fromtimestamp(ts_val, tz=timezone.utc)
            days = max(0, (now.date() - dt.date()).days)
            human = label or ("Today" if days == 0 else "1d ago" if days == 1 else f"{days}d ago")
            return dt.strftime("%Y-%m-%d"), human, dt.timestamp()
        except Exception:
            pass

    for candidate in (raw, label):
        if not candidate:
            continue
        iso_match = re.search(r"(\d{4}-\d{2}-\d{2})", candidate)
        if iso_match:
            try:
                dt = datetime.strptime(iso_match.group(1), "%Y-%m-%d").replace(tzinfo=timezone.utc)
                days = max(0, (now.date() - dt.date()).days)
                human = label or ("Today" if days == 0 else "1d ago" if days == 1 else f"{days}d ago")
                return dt.strftime("%Y-%m-%d"), human, dt.timestamp()
            except ValueError:
                pass

    rel_text = f"{raw} {label}".lower()
    if "today" in rel_text or "just now" in rel_text or "hour" in rel_text:
        return now.strftime("%Y-%m-%d"), label or "Today", now.timestamp()
    if "yesterday" in rel_text:
        dt = now - timedelta(days=1)
        return dt.strftime("%Y-%m-%d"), label or "1d ago", dt.timestamp()

    num_unit = re.search(r"(\d+)\s*(day|week|month)", rel_text)
    if num_unit:
        val = int(num_unit.group(1))
        unit = num_unit.group(2)
        days = val if unit == "day" else val * 7 if unit == "week" else val * 30
        dt = now - timedelta(days=days)
        return dt.strftime("%Y-%m-%d"), label or f"{val}{unit[0]} ago", dt.timestamp()

    fallback_dt = now - timedelta(days=30)
    return fallback_dt.strftime("%Y-%m-%d"), label or "Recently posted", fallback_dt.timestamp()


def _make_id(title: str, company: str, apply_url: str) -> str:
    digest = hashlib.sha1(f"{title.lower()}|{company.lower()}|{apply_url}".encode()).hexdigest()[:12]
    return f"job-{digest}"


def _tokenize_terms(text: str) -> list[str]:
    words = re.findall(r"[a-z0-9\+\#\.]{2,}", text.lower())
    return list(dict.fromkeys(w for w in words if w not in STOP_WORDS))


REGION_ALIASES: dict[str, tuple[str, ...]] = {
    "india": (
        "india", "bengaluru", "bangalore", "hyderabad", "pune", "mumbai",
        "delhi", "ncr", "gurgaon", "gurugram", "noida", "chennai", "kolkata",
        "ahmedabad", "apac",
    ),
    "europe": (
        "europe", "eu", "emea", "uk", "united kingdom", "london", "berlin",
        "germany", "amsterdam", "netherlands", "dublin", "ireland", "paris",
        "france", "spain", "madrid", "barcelona", "poland", "warsaw", "sweden",
        "zurich", "switzerland",
    ),
    "united states": (
        "united states", "usa", "u.s.", "us", "san francisco", "new york",
        "nyc", "seattle", "austin", "boston", "chicago", "los angeles",
        "palo alto", "mountain view", "menlo park", "california", "texas",
        "north america",
    ),
}

WORLDWIDE_REMOTE_RE = re.compile(
    r"^(remote|anywhere|worldwide|global|remote\s*[-–/]\s*(worldwide|global|anywhere))$",
    re.I,
)
US_LOCKED_RE = re.compile(r"\b(usa|u\.s\.|united states|us only|north america|canada)\b", re.I)


def _location_matches_filter(job_location: str, location_filter: str, is_remote: bool) -> bool:
    if not location_filter.strip():
        return True
    low_loc = (job_location or "").lower().strip()
    low_filter = location_filter.lower().strip()

    # Build expanded region/city tokens with strict word boundaries (avoids "india" matching "indianapolis")
    tokens: list[str] = []
    for key, aliases in REGION_ALIASES.items():
        if re.search(rf"\b{re.escape(key)}\b", low_filter) or any(
            re.search(rf"\b{re.escape(a)}\b", low_filter) for a in aliases[:4]
        ):
            tokens.extend(aliases)
    for tok in re.findall(r"[a-z0-9]+", low_filter):
        if len(tok) >= 2 and tok not in tokens:
            tokens.append(tok)

    for tok in tokens:
        if re.search(rf"\b{re.escape(tok)}\b", low_loc):
            return True

    # Allow truly worldwide/unrestricted remote jobs, but reject US-locked remote like "Remote in USA"
    if is_remote and WORLDWIDE_REMOTE_RE.match(low_loc) and not US_LOCKED_RE.search(low_loc):
        return True
    return False


def _keyword_relevance(
    title: str,
    description: str,
    location: str,
    query_terms: list[str],
    skills: list[str],
    job_type_filter: str,
    detected_job_type: str,
    location_filter: str,
    remote_only: bool,
    is_remote: bool,
) -> int:
    if job_type_filter == "internship" and detected_job_type != "Internship":
        return -100
    if job_type_filter == "full-time" and detected_job_type == "Internship":
        return -100
    if remote_only and not is_remote:
        return -100

    low_title = title.lower()
    low_desc = description.lower()

    if location_filter and not _location_matches_filter(location, location_filter, is_remote):
        return -50

    score = 0
    for term in query_terms:
        if term in low_title:
            score += 22
        elif term in low_desc:
            score += 8

    for skill in skills[:12]:
        sk = skill.lower()
        if sk in low_title:
            score += 14
        elif sk in low_desc:
            score += 6

    if job_type_filter == "internship" and detected_job_type == "Internship":
        score += 15
    if location_filter and _location_matches_filter(location, location_filter, False):
        score += 18
    if is_remote:
        score += 3
    return score


def _score_against_skills(title: str, text: str, skills: list[str]) -> tuple[int, list[str], list[str]]:
    if not skills:
        return 72, [], []
    low = f"{title} {text}".lower()
    matched = [s for s in skills if s.lower() in low]
    missing = [s for s in skills if s.lower() not in low][:4]
    ratio = len(matched) / max(1, min(len(skills), 8))
    score = min(95, max(48, int(54 + ratio * 40)))
    return score, matched[:6], missing[:4]


async def _fetch_greenhouse(client: httpx.AsyncClient, slug: str, company: str) -> list[dict[str, Any]]:
    try:
        resp = await client.get(f"https://boards-api.greenhouse.io/v1/boards/{slug}/jobs")
        if resp.status_code != 200:
            return []
        jobs = resp.json().get("jobs") or []
        out: list[dict[str, Any]] = []
        for item in jobs:
            url = str(item.get("absolute_url") or "").strip()
            title = str(item.get("title") or "").strip()
            if not title or not url.startswith("http"):
                continue
            loc = str((item.get("location") or {}).get("name") or "Unspecified")
            depts = ", ".join(d.get("name", "") for d in (item.get("departments") or []) if d.get("name"))
            iso_date, label, ts = _parse_posted_date(item.get("updated_at"))
            is_remote = "remote" in loc.lower()
            jtype = _detect_job_type(title, depts)
            out.append({
                "id": _make_id(title, company, url),
                "title": title,
                "company": company,
                "source": "ATS Boards",
                "location": loc,
                "remote": is_remote,
                "jobType": jtype,
                "postedAt": iso_date,
                "postedLabel": label,
                "postedTs": ts,
                "applyUrl": url,
                "salary": "",
                "description": f"{title} at {company}" + (f" ({depts})" if depts else ""),
                "fullDescription": "",
                "verified": True,
                "_ghSlug": slug,
                "_ghId": str(item.get("id") or ""),
            })
        return out
    except Exception:
        return []


async def _fetch_lever(client: httpx.AsyncClient, slug: str, company: str) -> list[dict[str, Any]]:
    try:
        resp = await client.get(f"https://api.lever.co/v0/postings/{slug}?mode=json")
        if resp.status_code != 200:
            return []
        jobs = resp.json()
        if not isinstance(jobs, list):
            return []
        out: list[dict[str, Any]] = []
        for item in jobs:
            url = str(item.get("hostedUrl") or item.get("applyUrl") or "").strip()
            title = str(item.get("text") or "").strip()
            if not title or not url.startswith("http"):
                continue
            cats = item.get("categories") or {}
            loc = str(cats.get("location") or "Unspecified")
            team = str(cats.get("team") or cats.get("department") or "")
            commitment = str(cats.get("commitment") or "")
            workplace = str(item.get("workplaceType") or "")
            is_remote = "remote" in loc.lower() or workplace.lower() == "remote"
            full_desc = str(item.get("descriptionPlain") or "").strip()
            iso_date, label, ts = _parse_posted_date(str(item.get("createdAt") or ""))
            jtype = _detect_job_type(title, full_desc[:300], commitment)
            out.append({
                "id": _make_id(title, company, url),
                "title": title,
                "company": company,
                "source": "ATS Boards",
                "location": loc,
                "remote": is_remote,
                "jobType": jtype,
                "postedAt": iso_date,
                "postedLabel": label,
                "postedTs": ts,
                "applyUrl": url,
                "salary": "",
                "description": full_desc[:300] or f"{title} in {team} at {company}".strip(),
                "fullDescription": full_desc[:1600],
                "verified": True,
            })
        return out
    except Exception:
        return []


async def _fetch_ashby(client: httpx.AsyncClient, slug: str, company: str) -> list[dict[str, Any]]:
    try:
        resp = await client.get(f"https://api.ashbyhq.com/posting-api/job-board/{slug}?includeCompensation=true")
        if resp.status_code != 200:
            return []
        jobs = resp.json().get("jobs") or []
        out: list[dict[str, Any]] = []
        for item in jobs:
            if item.get("isListed") is False:
                continue
            url = str(item.get("jobUrl") or item.get("applyUrl") or "").strip()
            title = str(item.get("title") or "").strip()
            if not title or not url.startswith("http"):
                continue
            loc = str(item.get("location") or "Unspecified")
            dept = str(item.get("department") or item.get("team") or "")
            emp_type = str(item.get("employmentType") or "")
            full_desc = str(item.get("descriptionPlain") or "").strip()
            comp = item.get("compensation") or {}
            salary = str(comp.get("compensationTierSummary") or "")
            is_remote = bool(item.get("isRemote")) or "remote" in loc.lower()
            iso_date, label, ts = _parse_posted_date(item.get("publishedAt"))
            jtype = _detect_job_type(title, dept, emp_type)
            out.append({
                "id": _make_id(title, company, url),
                "title": title,
                "company": company,
                "source": "ATS Boards",
                "location": loc,
                "remote": is_remote,
                "jobType": jtype,
                "postedAt": iso_date,
                "postedLabel": label,
                "postedTs": ts,
                "applyUrl": url,
                "salary": salary,
                "description": full_desc[:280] or (f"{title} at {company}" + (f" · {dept}" if dept else "")),
                "fullDescription": full_desc[:1600],
                "verified": True,
            })
        return out
    except Exception:
        return []


async def _fetch_simplify_feed(client: httpx.AsyncClient, repo: str, default_job_type: str) -> list[dict[str, Any]]:
    """Fetch active student internship or new-grad listings from SimplifyJobs curated GitHub JSON."""
    url = f"https://raw.githubusercontent.com/SimplifyJobs/{repo}/dev/.github/scripts/listings.json"
    try:
        resp = await client.get(url, timeout=9.0)
        if resp.status_code != 200:
            return []
        data = resp.json()
        if not isinstance(data, list):
            return []
        out: list[dict[str, Any]] = []
        # Iterate newest-first or active visible entries
        active_items = [
            item for item in data
            if isinstance(item, dict) and item.get("active") is True and item.get("is_visible") is not False
        ]
        active_items.sort(key=lambda x: int(x.get("date_posted") or x.get("date_updated") or 0), reverse=True)
        for item in active_items[:450]:
            apply_url = str(item.get("url") or "").strip()
            title = str(item.get("title") or "").strip()
            company = str(item.get("company_name") or "").strip()
            if not title or not company or not apply_url.startswith("http"):
                continue
            # Clean Simplify UTM tracking query params if present cleanly? Keep URL valid.
            locs = [str(l) for l in (item.get("locations") or []) if l]
            loc_str = ", ".join(locs[:3]) if locs else "United States"
            is_remote = any("remote" in l.lower() for l in locs)
            terms = ", ".join(str(t) for t in (item.get("terms") or []) if t)
            degrees = ", ".join(str(d) for d in (item.get("degrees") or []) if d)
            sponsorship = str(item.get("sponsorship") or "")
            category = str(item.get("category") or "")
            iso_date, label, ts = _parse_posted_date(str(item.get("date_posted") or item.get("date_updated") or ""))
            desc_bits = [b for b in [category, f"Terms: {terms}" if terms else "", f"Degrees: {degrees}" if degrees else "", sponsorship] if b]
            out.append({
                "id": _make_id(title, company, apply_url),
                "title": title,
                "company": company,
                "source": "Internship Boards",
                "location": loc_str,
                "remote": is_remote,
                "jobType": default_job_type,
                "postedAt": iso_date,
                "postedLabel": label,
                "postedTs": ts,
                "applyUrl": apply_url,
                "salary": "",
                "sponsorship": sponsorship,
                "degrees": degrees,
                "description": " · ".join(desc_bits) or f"{title} at {company}",
                "fullDescription": " · ".join(desc_bits),
                "verified": True,
            })
        return out
    except Exception as exc:
        logger.warning("SimplifyJobs fetch failed (%s): %s", repo, exc)
        return []


async def _fetch_remotive(client: httpx.AsyncClient, query: str) -> list[dict[str, Any]]:
    try:
        resp = await client.get("https://remotive.com/api/remote-jobs", params={"search": query, "limit": 20})
        if resp.status_code != 200:
            return []
        out: list[dict[str, Any]] = []
        for item in (resp.json().get("jobs") or [])[:20]:
            url = str(item.get("url") or "").strip()
            title = str(item.get("title") or "").strip()
            if not title or not url.startswith("http"):
                continue
            company = str(item.get("company_name") or "").strip()
            iso_date, label, ts = _parse_posted_date(item.get("publication_date"))
            full_desc = _strip_html(str(item.get("description") or ""), max_len=1600)
            emp_type = str(item.get("job_type") or "")
            jtype = _detect_job_type(title, full_desc[:300], emp_type)
            out.append({
                "id": _make_id(title, company, url),
                "title": title,
                "company": company,
                "source": "Remote Boards",
                "location": str(item.get("candidate_required_location") or "Remote"),
                "remote": True,
                "jobType": jtype,
                "postedAt": iso_date,
                "postedLabel": label,
                "postedTs": ts,
                "applyUrl": url,
                "salary": str(item.get("salary") or ""),
                "description": full_desc[:300],
                "fullDescription": full_desc,
                "verified": True,
            })
        return out
    except Exception:
        return []


async def _fetch_arbeitnow(client: httpx.AsyncClient) -> list[dict[str, Any]]:
    try:
        resp = await client.get("https://www.arbeitnow.com/api/job-board-api")
        if resp.status_code != 200:
            return []
        out: list[dict[str, Any]] = []
        for item in (resp.json().get("data") or [])[:80]:
            url = str(item.get("url") or "").strip()
            title = str(item.get("title") or "").strip()
            if not title or not url.startswith("http"):
                continue
            company = str(item.get("company_name") or "").strip()
            loc = str(item.get("location") or "Remote")
            is_remote = bool(item.get("remote")) or "remote" in loc.lower()
            full_desc = _strip_html(str(item.get("description") or ""), max_len=1600)
            job_types = " ".join(str(x) for x in (item.get("job_types") or []))
            tags = " ".join(str(x) for x in (item.get("tags") or []))
            iso_date, label, ts = _parse_posted_date(str(item.get("created_at") or ""))
            jtype = _detect_job_type(title, f"{tags} {full_desc[:300]}", job_types)
            out.append({
                "id": _make_id(title, company, url),
                "title": title,
                "company": company,
                "source": "Remote Boards",
                "location": loc,
                "remote": is_remote,
                "jobType": jtype,
                "postedAt": iso_date,
                "postedLabel": label,
                "postedTs": ts,
                "applyUrl": url,
                "salary": "",
                "description": f"{tags} {full_desc}".strip()[:300],
                "fullDescription": f"{tags}\n{full_desc}".strip()[:1600],
                "verified": True,
            })
        return out
    except Exception:
        return []


async def _fetch_jobicy(client: httpx.AsyncClient, tag: str) -> list[dict[str, Any]]:
    try:
        params: dict[str, Any] = {"count": 15}
        if tag:
            params["tag"] = tag
        resp = await client.get("https://jobicy.com/api/v2/remote-jobs", params=params)
        if resp.status_code != 200:
            return []
        out: list[dict[str, Any]] = []
        for item in (resp.json().get("jobs") or [])[:15]:
            url = str(item.get("url") or "").strip()
            title = str(item.get("jobTitle") or "").strip()
            if not title or not url.startswith("http"):
                continue
            company = str(item.get("companyName") or "").strip()
            loc = str(item.get("jobGeo") or "Remote")
            emp_type = str(item.get("jobType") or "")
            full_desc = _strip_html(str(item.get("jobDescription") or item.get("jobExcerpt") or ""), max_len=1600)
            iso_date, label, ts = _parse_posted_date(str(item.get("pubDate") or ""))
            jtype = _detect_job_type(title, full_desc[:300], emp_type)
            out.append({
                "id": _make_id(title, company, url),
                "title": title,
                "company": company,
                "source": "Remote Boards",
                "location": loc,
                "remote": True,
                "jobType": jtype,
                "postedAt": iso_date,
                "postedLabel": label,
                "postedTs": ts,
                "applyUrl": url,
                "salary": "",
                "description": full_desc[:300],
                "fullDescription": full_desc,
                "verified": True,
            })
        return out
    except Exception:
        return []


async def _enrich_job_descriptions(jobs: list[dict[str, Any]]) -> None:
    """Fetch full job description text for top Greenhouse matches right before AI eligibility audit."""
    targets = [j for j in jobs if j.get("_ghSlug") and j.get("_ghId") and not j.get("fullDescription")]
    if not targets:
        return

    async with httpx.AsyncClient(timeout=3.5) as client:
        async def fetch_one(job: dict[str, Any]) -> None:
            slug, jid = job["_ghSlug"], job["_ghId"]
            try:
                r = await client.get(f"https://boards-api.greenhouse.io/v1/boards/{slug}/jobs/{jid}")
                if r.status_code == 200:
                    content = _strip_html(str(r.json().get("content") or ""), max_len=1600)
                    if content:
                        job["fullDescription"] = content
                        if len(content) > len(job.get("description") or ""):
                            job["description"] = content[:280]
            except Exception:
                pass

        await asyncio.gather(*[fetch_one(j) for j in targets[:12]])


def _is_specific_job_url(url: str) -> bool:
    try:
        parsed = urlparse(url)
        path = parsed.path.rstrip("/")
        low_full = url.lower()
        if path in ("", "/jobs", "/careers", "/en/jobs", "/en/careers") and not parsed.query:
            return False
        # Reject generic search listing URLs rather than specific postings
        if path.endswith("/search") or "/q-" in path or "simplyhired.co.in/search" in low_full:
            return False
        return True
    except Exception:
        return False


async def _verify_url(client: httpx.AsyncClient, url: str) -> str | None:
    if not url.startswith("http"):
        return None
    low = url.lower()
    if not _is_specific_job_url(url):
        return None
    if any(host in low for host in ("linkedin.com/jobs", "wellfound.com/jobs")):
        return url
    try:
        resp = await client.get(url, follow_redirects=True, timeout=4.0)
        final_url = str(resp.url)
        if resp.status_code in (404, 410):
            return None
        if "error=true" in final_url.lower() or not _is_specific_job_url(final_url):
            return None
        return final_url
    except Exception:
        if any(host in low for host in ("greenhouse.io", "lever.co", "ashbyhq.com")):
            return None
        return url


async def _cached_fetch(key: str, fetcher: Any) -> list[dict[str, Any]]:
    now = time.monotonic()
    cached = _FEED_CACHE.get(key)
    if cached and (now - cached[0]) < _CACHE_TTL_SECONDS:
        return [dict(item) for item in cached[1]]
    data = await fetcher()
    if data:
        _FEED_CACHE[key] = (now, data)
    return [dict(item) for item in data]


async def _fetch_gemini_grounded_jobs(
    query: str,
    location: str,
    remote_only: bool,
    job_type: str,
    grounded_sources: list[str],
    skills: list[str],
    target_role: str,
) -> tuple[list[dict[str, Any]], str | None]:
    if not grounded_sources or not llm_service.is_configured():
        return [], None

    today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    domains: list[str] = []
    for src in grounded_sources:
        domains.extend(GROUNDED_SOURCE_DOMAINS.get(src, []))
    if location and any(tok in location.lower() for tok in ("india", "bengaluru", "bangalore", "hyderabad", "pune", "mumbai", "delhi")):
        domains.extend(["internshala.com", "wellfound.com", "linkedin.com/jobs"])

    role_kind = "internships" if job_type == "internship" else "full-time roles" if job_type == "full-time" else "jobs and internships"
    loc_clause = f"specifically in {location}" if location else "globally or remote"
    remote_clause = "Focus on remote roles." if remote_only else ""
    platforms_str = ", ".join(grounded_sources)

    prompt = f"""Today is {today_str}. Search Google for real, currently open {role_kind} matching "{query}" {loc_clause}. {remote_clause}
Focus on these platforms: {platforms_str} (e.g. {', '.join(list(dict.fromkeys(domains))[:6])}).
Candidate target role: {target_role or query}. Skills: {', '.join(skills[:10]) or 'software engineering'}.
{f'CRITICAL LOCATION REQUIREMENT: Only return jobs actually located in {location} or explicitly open to remote candidates in {location}. Do NOT return US-only jobs.' if location else ''}

Return ONLY a valid JSON array of up to 8 real open postings found in Google Search results. Each item:
{{
  "title": "Exact job title",
  "company": "Company name",
  "source": "LinkedIn" | "Wellfound" | "Honeywell" | "Thales" | "ATS Boards",
  "location": "City, Country or Remote",
  "remote": true or false,
  "jobType": "Internship" | "Full-Time",
  "postedAt": "YYYY-MM-DD",
  "postedLabel": "e.g. 2 days ago",
  "applyUrl": "Exact URL from search results",
  "salary": "Salary if listed else empty string",
  "description": "1-2 sentence role summary"
}}
Only include real URLs returned by search."""

    try:
        raw_jobs, grounding_urls, model_used = await asyncio.wait_for(
            llm_service.generate_grounded_jobs(prompt),
            timeout=22.0,
        )
    except Exception as exc:
        logger.warning("Gemini grounded search skipped cleanly: %s", exc)
        return [], None

    candidates: list[dict[str, Any]] = []
    for idx, item in enumerate(raw_jobs):
        title = str(item.get("title") or "").strip()
        company = str(item.get("company") or "").strip()
        apply_url = str(item.get("applyUrl") or "").strip()
        if not apply_url.startswith("http") and idx < len(grounding_urls):
            apply_url = grounding_urls[idx]["url"]
        if not title or not apply_url.startswith("http"):
            continue
        candidates.append({**item, "title": title, "company": company, "applyUrl": apply_url})

    if not candidates:
        return [], model_used

    async with httpx.AsyncClient(timeout=5.0, headers={"User-Agent": "Mozilla/5.0"}) as verify_client:
        verified_urls = await asyncio.gather(*[_verify_url(verify_client, c["applyUrl"]) for c in candidates])

    out: list[dict[str, Any]] = []
    for item, verified_url in zip(candidates, verified_urls):
        if not verified_url:
            continue
        title = item["title"]
        company = item["company"]
        src = _infer_source(verified_url, str(item.get("source") or ""))
        iso_date, label, ts = _parse_posted_date(item.get("postedAt"), item.get("postedLabel"))
        desc = str(item.get("description") or "").strip()
        jtype = str(item.get("jobType") or "")
        if jtype not in ("Internship", "Full-Time"):
            jtype = _detect_job_type(title, desc)
        out.append({
            "id": _make_id(title, company, verified_url),
            "title": title,
            "company": company or src,
            "source": src,
            "location": str(item.get("location") or ("Remote" if item.get("remote") else "Unspecified")),
            "remote": bool(item.get("remote", False)),
            "jobType": jtype,
            "postedAt": iso_date,
            "postedLabel": label,
            "postedTs": ts,
            "applyUrl": verified_url,
            "salary": str(item.get("salary") or ""),
            "description": desc,
            "fullDescription": desc,
            "verified": True,
        })
    return out, model_used


async def search_jobs(
    query: str,
    location: str = "",
    remote_only: bool = False,
    sources: list[str] | None = None,
    sort_by: str = "applicable",
    job_type: str = "all",
    user_skills: list[str] | None = None,
    target_role: str = "",
    resume_profile: dict[str, Any] | None = None,
    extra_queries: list[str] | None = None,
) -> dict[str, Any]:
    """Search live jobs & internships across ATS boards, SimplifyJobs feeds, remote boards, and Gemini Search Grounding."""
    raw_sources = sources or ALL_SOURCES
    active_sources: list[str] = []
    for s in raw_sources:
        if s == "Other":
            for mapped in ("ATS Boards", "Internship Boards", "Remote Boards"):
                if mapped not in active_sources:
                    active_sources.append(mapped)
        elif s in ALL_SOURCES and s not in active_sources:
            active_sources.append(s)
    if not active_sources:
        active_sources = list(ALL_SOURCES)

    profile = resume_profile or {}
    skills = list(dict.fromkeys([*(profile.get("skills") or []), *(user_skills or [])]))
    target_roles = list(dict.fromkeys([t for t in ([target_role, *(profile.get("targetRoles") or [])]) if t]))
    multi_queries = list(dict.fromkeys([q for q in ([query, *(extra_queries or []), *(profile.get("searchQueries") or [])]) if q]))

    normalized_job_type = job_type if job_type in ("all", "internship", "full-time") else "all"
    if normalized_job_type == "all" and INTERN_PATTERNS.search(query):
        normalized_job_type = "internship"

    query_terms = _tokenize_terms(f"{' '.join(multi_queries[:3])} {' '.join(target_roles[:2])}")
    if not query_terms:
        query_terms = _tokenize_terms(query) or ["software"]

    primary_tag = next((t for t in query_terms if t not in {"intern", "internship", "junior", "senior"}), "software")
    remotive_queries = []
    for q in multi_queries[:2]:
        rq = " ".join([t for t in _tokenize_terms(q) if t not in {"intern", "internship"}][:3]) or primary_tag
        if rq not in remotive_queries:
            remotive_queries.append(rq)

    tasks: list[Any] = []
    async with httpx.AsyncClient(timeout=8.5, follow_redirects=True) as client:
        if "ATS Boards" in active_sources:
            for slug, name in GREENHOUSE_BOARDS:
                tasks.append(_cached_fetch(f"gh:{slug}", lambda s=slug, n=name: _fetch_greenhouse(client, s, n)))
            for slug, name in LEVER_BOARDS:
                tasks.append(_cached_fetch(f"lever:{slug}", lambda s=slug, n=name: _fetch_lever(client, s, n)))
            for slug, name in ASHBY_BOARDS:
                tasks.append(_cached_fetch(f"ashby:{slug}", lambda s=slug, n=name: _fetch_ashby(client, s, n)))

        if "Internship Boards" in active_sources:
            if normalized_job_type in ("all", "internship"):
                tasks.append(_cached_fetch("simplify:Summer2027-Internships", lambda: _fetch_simplify_feed(client, "Summer2027-Internships", "Internship")))
            if normalized_job_type in ("all", "full-time"):
                tasks.append(_cached_fetch("simplify:New-Grad-Positions", lambda: _fetch_simplify_feed(client, "New-Grad-Positions", "Full-Time")))

        if "Remote Boards" in active_sources:
            for rq in remotive_queries:
                tasks.append(_cached_fetch(f"remotive:{rq}", lambda q_arg=rq: _fetch_remotive(client, q_arg)))
            tasks.append(_cached_fetch("arbeitnow", lambda: _fetch_arbeitnow(client)))
            tasks.append(_cached_fetch(f"jobicy:{primary_tag}", lambda: _fetch_jobicy(client, primary_tag)))

        grounded_sources = [s for s in active_sources if s in ("LinkedIn", "Wellfound", "Honeywell", "Thales")]
        grounded_task = _fetch_gemini_grounded_jobs(
            query=query,
            location=location,
            remote_only=remote_only,
            job_type=normalized_job_type,
            grounded_sources=grounded_sources,
            skills=skills,
            target_role=target_role or query,
        )

        gathered_feeds, grounded_res = await asyncio.gather(
            asyncio.gather(*tasks, return_exceptions=True),
            grounded_task,
        )

    raw_pool: list[dict[str, Any]] = []
    for batch in gathered_feeds:
        if isinstance(batch, list):
            raw_pool.extend(batch)

    grounded_jobs, grounded_model = grounded_res
    raw_pool.extend(grounded_jobs)

    scored_pool: list[tuple[int, dict[str, Any]]] = []
    for job in raw_pool:
        rel = _keyword_relevance(
            title=job["title"],
            description=job.get("description", ""),
            location=job.get("location", ""),
            query_terms=query_terms,
            skills=skills,
            job_type_filter=normalized_job_type,
            detected_job_type=job.get("jobType", "Full-Time"),
            location_filter=location,
            remote_only=remote_only,
            is_remote=bool(job.get("remote")),
        )
        if rel <= -40:
            continue
        if job["source"] in ("ATS Boards", "Internship Boards", "Remote Boards") and rel < 16:
            continue
        scored_pool.append((rel, job))

    if not scored_pool and location:
        for job in raw_pool:
            if US_LOCKED_RE.search(job.get("location", "")) and not _location_matches_filter("united states", location, False):
                continue
            rel = _keyword_relevance(
                title=job["title"],
                description=job.get("description", ""),
                location=job.get("location", ""),
                query_terms=query_terms,
                skills=skills,
                job_type_filter=normalized_job_type,
                detected_job_type=job.get("jobType", "Full-Time"),
                location_filter="",
                remote_only=remote_only,
                is_remote=bool(job.get("remote")),
            )
            if rel >= 16 and job.get("remote"):
                scored_pool.append((rel, job))

    scored_pool.sort(key=lambda pair: (pair[0], pair[1].get("postedTs", 0.0)), reverse=True)
    seen_urls: set[str] = set()
    seen_pairs: set[tuple[str, str]] = set()
    source_counts: dict[str, int] = {}
    top_candidates: list[dict[str, Any]] = []
    for _, job in scored_pool:
        url_key = job["applyUrl"].rstrip("/").lower()
        pair_key = (job["title"].lower(), job["company"].lower())
        if url_key in seen_urls or pair_key in seen_pairs:
            continue
        src = job.get("source", "")
        # Prevent US-centric SimplifyJobs feed from crowding out global/local/grounded boards
        if not location and src == "Internship Boards" and source_counts.get(src, 0) >= 6:
            continue
        seen_urls.add(url_key)
        seen_pairs.add(pair_key)
        source_counts[src] = source_counts.get(src, 0) + 1
        top_candidates.append(job)
        if len(top_candidates) >= 24:
            break

    # Fetch full Greenhouse descriptions for top candidates before AI ranking/eligibility audit
    await _enrich_job_descriptions(top_candidates)

    for job in top_candidates:
        score, matched, missing = _score_against_skills(
            job["title"],
            job.get("fullDescription") or job.get("description", ""),
            skills,
        )
        job["matchScore"] = score
        job["matchingSkills"] = matched
        job["missingSkills"] = missing
        job["eligibility"] = "Eligible"
        job["eligibilityNote"] = ""
        job["fitReason"] = (
            f"Matches {', '.join(matched[:3])} from your profile"
            if matched
            else f"Live {job['jobType'].lower()} matching your search for {query}"
        )

    ranking_model = "deterministic"
    if top_candidates and llm_service.is_configured():
        eval_profile = {
            "experienceLevel": profile.get("experienceLevel") or ("Student / Intern" if normalized_job_type == "internship" else "Candidate"),
            "graduationYear": profile.get("graduationYear") or "",
            "yearsExperience": profile.get("yearsExperience") or "",
            "preferredLocation": location or profile.get("preferredLocation") or "",
            "recommendedJobType": profile.get("recommendedJobType") or normalized_job_type,
            "targetRoles": target_roles or [query],
            "skills": skills,
            "strengths": profile.get("strengths") or [],
            "summary": profile.get("summary") or f"Seeking {query} opportunities.",
        }
        try:
            ai_scores, ranking_model = await llm_service.rank_jobs_with_resume(eval_profile, top_candidates)
            for job in top_candidates:
                if job["id"] in ai_scores:
                    enriched = ai_scores[job["id"]]
                    job["matchScore"] = enriched["matchScore"]
                    if enriched["matchingSkills"]:
                        job["matchingSkills"] = enriched["matchingSkills"]
                    if enriched["missingSkills"]:
                        job["missingSkills"] = enriched["missingSkills"]
                    if enriched["fitReason"]:
                        job["fitReason"] = enriched["fitReason"]
                    job["eligibility"] = enriched["eligibility"]
                    job["eligibilityNote"] = enriched["eligibilityNote"]
        except Exception as exc:
            logger.warning("AI job ranking skipped cleanly: %s", exc)

    if sort_by == "date":
        top_candidates.sort(key=lambda j: (j.get("postedTs", 0.0), j["matchScore"]), reverse=True)
    else:
        top_candidates.sort(key=lambda j: (j["matchScore"], j.get("postedTs", 0.0)), reverse=True)

    for job in top_candidates:
        job.pop("postedTs", None)
        job.pop("_ghSlug", None)
        job.pop("_ghId", None)

    model_label = ranking_model if ranking_model != "deterministic" else (grounded_model or "live-ats-aggregator")

    return {
        "jobs": top_candidates,
        "total": len(top_candidates),
        "sortBy": sort_by,
        "jobType": normalized_job_type,
        "sources": active_sources,
        "model": model_label,
        "warning": None,
    }
