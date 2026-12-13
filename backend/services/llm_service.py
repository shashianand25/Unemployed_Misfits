"""Gemini Vertex Express AI client for Resume Analysis, Grounded Job Search, Ranking, Eligibility & Resume Tailoring."""

from __future__ import annotations

import base64
import io
import json
import logging
import os
import re
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from google import genai
from google.genai import types

_BACKEND_ENV = Path(__file__).resolve().parent.parent / ".env"
load_dotenv(_BACKEND_ENV, override=True)
# Ensure ambient shell GOOGLE_CLOUD_PROJECT doesn't hijack Vertex Express API-key routing
os.environ.pop("GOOGLE_CLOUD_PROJECT", None)
os.environ.pop("GOOGLE_CLOUD_LOCATION", None)

logger = logging.getLogger(__name__)


def _clean_key(raw: str) -> str:
    raw = raw.strip().strip('"').strip("'")
    if "=" in raw:
        raw = raw.split("=", 1)[1].strip()
    raw = raw.strip().strip('"').strip("'")
    if raw.startswith("Q.Ab8"):
        raw = "A" + raw
    return raw


GEMINI_API_KEY = _clean_key(os.getenv("GEMINI_API_KEY", ""))
VERTEX_PROJECT_ID = os.getenv("VERTEX_PROJECT_ID", "583363596597").strip() or "583363596597"
VERTEX_LOCATION = os.getenv("VERTEX_LOCATION", "asia-southeast1").strip() or "asia-southeast1"

JSON_MODELS = ["gemini-3.5-flash", "gemini-3.5-flash-lite"]
SEARCH_MODELS = ["gemini-3.5-flash-lite"]


def _build_clients() -> list[tuple[str, genai.Client]]:
    if not GEMINI_API_KEY:
        return []
    clients: list[tuple[str, genai.Client]] = []
    if GEMINI_API_KEY.startswith("AQ."):
        clients.append((
            "vertex_express",
            genai.Client(
                vertexai=True,
                api_key=GEMINI_API_KEY,
                http_options=types.HttpOptions(timeout=20000),
            ),
        ))
    else:
        clients.append((
            "ai_studio",
            genai.Client(
                api_key=GEMINI_API_KEY,
                http_options=types.HttpOptions(timeout=20000),
            ),
        ))
        clients.append((
            "vertex_express",
            genai.Client(
                vertexai=True,
                api_key=GEMINI_API_KEY,
                http_options=types.HttpOptions(timeout=20000),
            ),
        ))
    return clients


_CLIENTS = _build_clients()


def is_configured() -> bool:
    return bool(GEMINI_API_KEY and _CLIENTS)


def _extract_json_value(text: str) -> Any:
    """Extract a JSON object or array from a model response, handling markdown fences."""
    cleaned = (text or "").strip()
    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned)
    if fence_match:
        cleaned = fence_match.group(1).strip()

    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        pass

    obj_start, obj_end = cleaned.find("{"), cleaned.rfind("}")
    arr_start, arr_end = cleaned.find("["), cleaned.rfind("]")

    candidates: list[tuple[int, int]] = []
    if arr_start != -1 and arr_end > arr_start:
        candidates.append((arr_start, arr_end))
    if obj_start != -1 and obj_end > obj_start:
        candidates.append((obj_start, obj_end))
    candidates.sort(key=lambda pair: pair[0])

    for start, end in candidates:
        try:
            return json.loads(cleaned[start : end + 1])
        except json.JSONDecodeError:
            continue
    return None


def _extract_json_array(text: str) -> list[dict[str, Any]]:
    parsed = _extract_json_value(text)
    if isinstance(parsed, list):
        return [item for item in parsed if isinstance(item, dict)]
    if isinstance(parsed, dict) and isinstance(parsed.get("jobs"), list):
        return [item for item in parsed["jobs"] if isinstance(item, dict)]
    return []


def _extract_grounding_urls(response: Any) -> list[dict[str, str]]:
    """Collect real URLs and titles from Gemini Google Search grounding metadata."""
    urls: list[dict[str, str]] = []
    candidates = getattr(response, "candidates", None) or []
    for cand in candidates:
        meta = getattr(cand, "grounding_metadata", None)
        if not meta:
            continue
        chunks = getattr(meta, "grounding_chunks", None) or []
        for chunk in chunks:
            web = getattr(chunk, "web", None)
            if web and getattr(web, "uri", None):
                urls.append({
                    "url": str(web.uri),
                    "title": str(getattr(web, "title", "") or ""),
                    "domain": str(getattr(web, "domain", "") or ""),
                })
    return urls


def extract_docx_text(raw_bytes: bytes) -> str:
    """Extract plain text from a .docx file using Python stdlib only."""
    try:
        with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zf:
            if "word/document.xml" not in zf.namelist():
                return ""
            xml_data = zf.read("word/document.xml")
            root = ET.fromstring(xml_data)
            paragraphs: list[str] = []
            for elem in root.iter():
                if elem.tag.endswith("}p"):
                    texts = [t.text for t in elem.iter() if t.tag.endswith("}t") and t.text]
                    if texts:
                        paragraphs.append("".join(texts))
            return "\n".join(paragraphs).strip()
    except Exception as exc:
        logger.warning("DOCX parse failed: %s", exc)
        return ""


async def _call_json(contents: Any, models: list[str] | None = None, temperature: float = 0.15) -> tuple[Any, str]:
    """Call Gemini in JSON response mode across configured clients/models."""
    if not is_configured():
        raise RuntimeError("GEMINI_API_KEY is not configured in backend/.env")

    config = types.GenerateContentConfig(
        response_mime_type="application/json",
        temperature=temperature,
    )
    last_error: Exception | None = None
    for client_name, client in _CLIENTS:
        for model in (models or JSON_MODELS):
            try:
                response = await client.aio.models.generate_content(
                    model=model,
                    contents=contents,
                    config=config,
                )
                parsed = _extract_json_value(response.text or "")
                if parsed is not None:
                    return parsed, f"{client_name}:{model}"
                raise ValueError("Model returned empty or invalid JSON")
            except Exception as exc:
                last_error = exc
                logger.warning("Gemini JSON call failed on %s (%s): %s", client_name, model, exc)
                continue
    raise RuntimeError(f"All Gemini JSON attempts failed: {last_error}")


async def _call_text(contents: Any, models: list[str] | None = None, temperature: float = 0.4) -> tuple[str, str]:
    """Call Gemini for plain-text generation."""
    if not is_configured():
        raise RuntimeError("GEMINI_API_KEY is not configured in backend/.env")

    config = types.GenerateContentConfig(temperature=temperature)
    last_error: Exception | None = None
    for client_name, client in _CLIENTS:
        for model in (models or JSON_MODELS):
            try:
                response = await client.aio.models.generate_content(
                    model=model,
                    contents=contents,
                    config=config,
                )
                text = (response.text or "").strip()
                if text:
                    return text, f"{client_name}:{model}"
                raise ValueError("Model returned empty text")
            except Exception as exc:
                last_error = exc
                logger.warning("Gemini text call failed on %s (%s): %s", client_name, model, exc)
                continue
    raise RuntimeError(f"All Gemini text attempts failed: {last_error}")


async def analyze_resume(
    resume_text: str = "",
    file_base64: str = "",
    mime_type: str = "",
    filename: str = "",
) -> tuple[dict[str, Any], str]:
    """Analyze a resume (PDF, DOCX, TXT, or pasted text) with Gemini AI and extract job-search profile."""
    parts: list[Any] = []
    extracted_text = resume_text.strip()

    if file_base64:
        raw_b64 = file_base64.split(",", 1)[1] if "," in file_base64 else file_base64
        try:
            raw_bytes = base64.b64decode(raw_b64)
        except Exception as exc:
            raise ValueError(f"Invalid base64 resume file: {exc}") from exc

        low_name = (filename or "").lower()
        low_mime = (mime_type or "").lower()

        if low_mime == "application/pdf" or low_name.endswith(".pdf"):
            parts.append(types.Part.from_bytes(data=raw_bytes, mime_type="application/pdf"))
        elif "wordprocessingml" in low_mime or low_name.endswith(".docx"):
            docx_text = extract_docx_text(raw_bytes)
            if not docx_text:
                raise ValueError("Could not extract text from DOCX file. Try pasting text or uploading a PDF.")
            extracted_text = f"{extracted_text}\n\n{docx_text}".strip()
        else:
            decoded = raw_bytes.decode("utf-8", errors="ignore").strip()
            extracted_text = f"{extracted_text}\n\n{decoded}".strip()

    if not parts and not extracted_text:
        raise ValueError("Please upload a resume file (PDF/DOCX/TXT) or paste your resume text.")

    instruction = """Analyze this candidate's resume carefully and return a JSON object for automated job & internship matching.
Return ONLY valid JSON matching this exact schema:
{
  "candidateName": "Full name from resume, or 'Candidate' if missing",
  "headline": "Short 5-10 word professional headline",
  "experienceLevel": "Student / Intern" | "New Grad / Entry-Level" | "Junior (1-2 yrs)" | "Mid-Level (3-5 yrs)" | "Senior (5+ yrs)",
  "graduationYear": "Expected or actual graduation year e.g. '2026' or '2027', or empty string if unclear",
  "yearsExperience": "Estimated full-time industry years e.g. '0 (Student)' or '2 yrs'",
  "recommendedJobType": "internship" | "full-time" | "both",
  "targetRoles": ["3 to 5 realistic job or internship titles this candidate should apply to right now"],
  "skills": ["Up to 18 concrete technical, tool, framework, and domain skills from the resume"],
  "strengths": ["2 to 4 concise bullet highlights of real projects, impact, or achievements from the resume"],
  "preferredLocation": "Country or City, Country inferred from resume address, university, work history, or phone code (e.g. 'Bengaluru, India', 'India', 'United States', 'London, UK'), else empty string",
  "searchQueries": ["3 focused search keyword phrases to find matching jobs/internships"],
  "summary": "2 concise sentences summarizing their strongest qualifications and what roles/internships fit them best.",
  "resumeExcerpt": "Short 800-char plain-text summary of their resume experience, education & projects for downstream matching"
}

Guidelines:
- If they are currently in college/university or have <1 year experience, set recommendedJobType to "internship" or "both" and include Intern/New Grad roles in targetRoles.
- Extract actual skills evidenced in the resume (languages, frameworks, databases, cloud, ML, product/analytics tools)."""

    if extracted_text:
        parts.append(f"{instruction}\n\nRESUME TEXT:\n{extracted_text[:18000]}")
    else:
        parts.append(instruction)

    parsed, model_used = await _call_json(parts, models=JSON_MODELS, temperature=0.1)
    if not isinstance(parsed, dict):
        raise RuntimeError("Resume analysis returned unexpected JSON structure")

    skills = [str(s).strip() for s in (parsed.get("skills") or []) if str(s).strip()]
    target_roles = [str(r).strip() for r in (parsed.get("targetRoles") or []) if str(r).strip()]
    search_queries = [str(q).strip() for q in (parsed.get("searchQueries") or []) if str(q).strip()]
    strengths = [str(s).strip() for s in (parsed.get("strengths") or []) if str(s).strip()]

    job_type_pref = str(parsed.get("recommendedJobType") or "both").lower()
    if job_type_pref not in {"internship", "full-time", "both"}:
        job_type_pref = "both"

    profile = {
        "candidateName": str(parsed.get("candidateName") or "Candidate").strip(),
        "headline": str(parsed.get("headline") or "").strip(),
        "experienceLevel": str(parsed.get("experienceLevel") or "Entry-Level").strip(),
        "graduationYear": str(parsed.get("graduationYear") or "").strip(),
        "yearsExperience": str(parsed.get("yearsExperience") or "").strip(),
        "recommendedJobType": job_type_pref,
        "targetRoles": target_roles[:5] or ["Software Engineer Intern"],
        "skills": skills[:18],
        "strengths": strengths[:4],
        "preferredLocation": str(parsed.get("preferredLocation") or "").strip(),
        "searchQueries": search_queries[:3] or target_roles[:2] or ["Software Engineer"],
        "summary": str(parsed.get("summary") or "").strip(),
        "resumeExcerpt": (extracted_text[:1600] if extracted_text else str(parsed.get("resumeExcerpt") or "")).strip(),
    }
    return profile, model_used


async def rank_jobs_with_resume(
    resume_profile: dict[str, Any],
    jobs: list[dict[str, Any]],
) -> tuple[dict[str, dict[str, Any]], str]:
    """Score applicability AND audit eligibility (grad year, YOE, location/visa) against full descriptions."""
    if not jobs or not is_configured():
        return {}, "deterministic"

    compact_jobs = [
        {
            "id": j["id"],
            "title": j["title"],
            "company": j["company"],
            "jobType": j.get("jobType", "Full-Time"),
            "location": j.get("location", ""),
            "sponsorship": j.get("sponsorship", ""),
            "degrees": j.get("degrees", ""),
            "details": (j.get("fullDescription") or j.get("description") or "")[:520],
        }
        for j in jobs[:24]
    ]

    prompt = f"""You are an expert technical recruiter evaluating both skill fit AND hard eligibility requirements.

CANDIDATE PROFILE:
- Experience Level: {resume_profile.get('experienceLevel', '')}
- Graduation Year: {resume_profile.get('graduationYear', 'Unspecified')}
- Years Experience: {resume_profile.get('yearsExperience', 'Unspecified')}
- Location: {resume_profile.get('preferredLocation', 'Unspecified')}
- Preferred Role Type: {resume_profile.get('recommendedJobType', 'both')}
- Target Roles: {', '.join(resume_profile.get('targetRoles', []))}
- Skills: {', '.join(resume_profile.get('skills', []))}
- Key Strengths: {'; '.join(resume_profile.get('strengths', []))}
- Summary: {resume_profile.get('summary', '')}

JOBS TO EVALUATE:
{json.dumps(compact_jobs, ensure_ascii=False)}

Return ONLY a JSON array of objects, one for each job id above:
[
  {{
    "id": "job id",
    "matchScore": integer 0-100 (85-98 for strong role+skill+eligibility fit, 65-84 for solid fit, <60 if senior YOE or major mismatch),
    "matchingSkills": ["2-5 skills the candidate already has that fit this role"],
    "missingSkills": ["1-4 skills/tools mentioned in the posting that are missing"],
    "fitReason": "1 crisp sentence explaining why this role fits or what to emphasize",
    "eligibility": "Eligible" | "Check Requirement" | "Mismatch",
    "eligibilityNote": "Short blocker/check note if applicable (e.g. 'Requires Summer 2027 grad', 'Asks for 3+ yrs exp', 'US Citizen / work auth required', 'On-site in NYC') else empty string"
  }}
]"""

    parsed, model_used = await _call_json(prompt, models=["gemini-3.5-flash-lite", "gemini-3.5-flash"], temperature=0.1)
    if not isinstance(parsed, list):
        return {}, model_used

    by_id: dict[str, dict[str, Any]] = {}
    for item in parsed:
        if not isinstance(item, dict) or not item.get("id"):
            continue
        try:
            score = max(10, min(99, int(item.get("matchScore", 70))))
        except (TypeError, ValueError):
            score = 70
        elig = str(item.get("eligibility") or "Eligible").strip()
        if elig not in ("Eligible", "Check Requirement", "Mismatch"):
            elig = "Eligible"
        by_id[str(item["id"])] = {
            "matchScore": score,
            "matchingSkills": [str(s) for s in (item.get("matchingSkills") or []) if s][:6],
            "missingSkills": [str(s) for s in (item.get("missingSkills") or []) if s][:4],
            "fitReason": str(item.get("fitReason") or "").strip(),
            "eligibility": elig,
            "eligibilityNote": str(item.get("eligibilityNote") or "").strip(),
        }
    return by_id, model_used


async def tailor_resume_for_job(
    resume_profile: dict[str, Any],
    job: dict[str, Any],
) -> tuple[dict[str, Any], str]:
    """Generate job-specific ATS keywords and tailored resume bullet rewrites without inventing credentials."""
    prompt = f"""You are an ATS & technical resume coach. Tailor the candidate's existing experience for this exact job posting.
Never invent fake companies, degrees, or metrics. Only reframe/sharpen the candidate's real skills & projects to match the posting's language.

CANDIDATE:
- Headline: {resume_profile.get('headline', '')}
- Skills: {', '.join(resume_profile.get('skills', []))}
- Key Strengths: {'; '.join(resume_profile.get('strengths', []))}
- Resume Context: {(resume_profile.get('resumeExcerpt') or resume_profile.get('summary') or '')[:1400]}

TARGET JOB:
- Role: {job.get('title') or job.get('role')}
- Company: {job.get('company')}
- Location / Type: {job.get('location')} ({job.get('jobType', 'Full-Time')})
- Full Description: {(job.get('fullDescription') or job.get('description') or '')[:1800]}
- Missing Skills Noted: {', '.join(job.get('missingSkills') or [])}

Return ONLY valid JSON:
{{
  "keywordsToAdd": ["4 to 8 exact ATS keywords/phrases from the job posting the candidate should mirror honestly in their resume"],
  "bulletRewrites": [
    {{
      "focus": "Short label (e.g. 'Backend & API Impact')",
      "bullet": "Action-verb + technology + measurable/concrete resume bullet tailored to this job"
    }}
  ],
  "pitchTip": "1-2 concise sentences on how to position their resume summary/projects for this company."
}}"""

    parsed, model_used = await _call_json(prompt, models=JSON_MODELS, temperature=0.25)
    if not isinstance(parsed, dict):
        raise RuntimeError("Resume tailoring returned unexpected JSON")

    rewrites: list[dict[str, str]] = []
    for item in (parsed.get("bulletRewrites") or [])[:4]:
        if isinstance(item, dict) and item.get("bullet"):
            rewrites.append({
                "focus": str(item.get("focus") or "Tailored Bullet").strip(),
                "bullet": str(item.get("bullet") or "").strip(),
            })

    return {
        "keywordsToAdd": [str(k).strip() for k in (parsed.get("keywordsToAdd") or []) if str(k).strip()][:8],
        "bulletRewrites": rewrites,
        "pitchTip": str(parsed.get("pitchTip") or "").strip(),
    }, model_used


async def generate_cover_letter(
    resume_profile: dict[str, Any],
    job: dict[str, Any],
    tone: str = "Professional",
) -> tuple[str, str]:
    """Generate a tailored cover letter using the candidate's analyzed resume and target job."""
    prompt = f"""Write a concise, high-impact cover letter (180-240 words) tailored to this specific application.
Tone: {tone}

CANDIDATE:
- Name: {resume_profile.get('candidateName', 'Candidate')}
- Headline: {resume_profile.get('headline', '')}
- Experience Level: {resume_profile.get('experienceLevel', '')}
- Skills: {', '.join(resume_profile.get('skills', []))}
- Key Strengths / Projects: {'; '.join(resume_profile.get('strengths', []))}
- Resume Context: {(resume_profile.get('resumeExcerpt') or resume_profile.get('summary') or '')[:1100]}

TARGET ROLE:
- Role: {job.get('title') or job.get('role')}
- Company: {job.get('company')}
- Location / Type: {job.get('location')} ({job.get('jobType', 'Full-Time')})
- Description: {(job.get('fullDescription') or job.get('description') or '')[:900]}
- Fit Reason: {job.get('fitReason', '')}

Rules:
- Reference real skills/projects from the candidate context, never invent fake credentials.
- Ready to send: no placeholder brackets like [Company] or [Skill].
- Plain text only (no markdown headings)."""

    return await _call_text(prompt, models=JSON_MODELS, temperature=0.45)


async def generate_grounded_jobs(prompt: str) -> tuple[list[dict[str, Any]], list[dict[str, str]], str]:
    """Run Gemini with Google Search Grounding on Vertex Express (with AI Studio fallback)."""
    if not is_configured():
        raise RuntimeError("GEMINI_API_KEY is not configured in backend/.env")

    config = types.GenerateContentConfig(
        tools=[types.Tool(google_search=types.GoogleSearch())],
        temperature=0.15,
    )

    last_error: Exception | None = None
    for client_name, client in _CLIENTS:
        for model in SEARCH_MODELS:
            try:
                response = await client.aio.models.generate_content(
                    model=model,
                    contents=prompt,
                    config=config,
                )
                text = response.text or ""
                jobs = _extract_json_array(text)
                grounding_urls = _extract_grounding_urls(response)
                return jobs, grounding_urls, f"{client_name}:{model}"
            except Exception as exc:
                last_error = exc
                logger.warning("Gemini search grounding failed on %s (%s): %s", client_name, model, exc)
                continue

    raise RuntimeError(f"All Gemini search grounding attempts failed: {last_error}")
