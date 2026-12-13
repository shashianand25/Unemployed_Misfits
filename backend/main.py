"""FastAPI backend for Unemployed Misfits (Gemini Vertex Express AI + Resume Analyzer + Live Job Search)."""

from __future__ import annotations

from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from services import job_search_service, llm_service

app = FastAPI(title="Unemployed Misfits API", version="0.3.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ResumeAnalyzeRequest(BaseModel):
    resumeText: str = Field(default="", description="Plain text resume content")
    fileBase64: str = Field(default="", description="Optional base64-encoded PDF/DOCX/TXT resume")
    mimeType: str = Field(default="", description="MIME type of uploaded file")
    filename: str = Field(default="", description="Original filename of uploaded file")


class ResumeProfilePayload(BaseModel):
    candidateName: str = "Candidate"
    headline: str = ""
    experienceLevel: str = ""
    graduationYear: str = ""
    yearsExperience: str = ""
    recommendedJobType: str = "both"
    targetRoles: list[str] = Field(default_factory=list)
    skills: list[str] = Field(default_factory=list)
    strengths: list[str] = Field(default_factory=list)
    preferredLocation: str = ""
    searchQueries: list[str] = Field(default_factory=list)
    summary: str = ""
    resumeExcerpt: str = ""


class JobSearchRequest(BaseModel):
    query: str = Field(..., min_length=1, description="Role or job keywords")
    location: str = Field(default="", description="City, country, or region")
    remoteOnly: bool = Field(default=False)
    jobType: str = Field(default="all", pattern="^(all|internship|full-time)$")
    sources: list[str] = Field(default_factory=lambda: list(job_search_service.ALL_SOURCES))
    sortBy: str = Field(default="applicable", pattern="^(applicable|date)$")
    userSkills: list[str] = Field(default_factory=list)
    targetRole: str = Field(default="")
    resumeProfile: ResumeProfilePayload | None = None


class AutoSearchFromResumeRequest(ResumeAnalyzeRequest):
    location: str = Field(default="")
    remoteOnly: bool = Field(default=False)
    jobType: str = Field(default="auto", pattern="^(auto|all|internship|full-time)$")
    sources: list[str] = Field(default_factory=lambda: list(job_search_service.ALL_SOURCES))
    sortBy: str = Field(default="applicable", pattern="^(applicable|date)$")


class CoverLetterRequest(BaseModel):
    resumeProfile: ResumeProfilePayload
    job: dict[str, Any]
    tone: str = Field(default="Professional")


class TailorResumeRequest(BaseModel):
    resumeProfile: ResumeProfilePayload
    job: dict[str, Any]


@app.get("/api/health")
async def health() -> dict[str, object]:
    return {
        "status": "ok",
        "geminiConfigured": llm_service.is_configured(),
        "models": {
            "analysis": llm_service.JSON_MODELS[0],
            "searchGrounding": llm_service.SEARCH_MODELS[0],
        },
    }


@app.post("/api/resume/analyze")
async def analyze_resume_endpoint(payload: ResumeAnalyzeRequest) -> dict[str, object]:
    if not payload.resumeText.strip() and not payload.fileBase64.strip():
        raise HTTPException(status_code=400, detail="Please upload a resume file or paste resume text.")
    try:
        profile, model_used = await llm_service.analyze_resume(
            resume_text=payload.resumeText,
            file_base64=payload.fileBase64,
            mime_type=payload.mimeType,
            filename=payload.filename,
        )
        return {"profile": profile, "model": model_used}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Resume analysis failed: {exc}") from exc


@app.post("/api/jobs/search")
async def search_jobs_endpoint(payload: JobSearchRequest) -> dict[str, object]:
    if not payload.query.strip():
        raise HTTPException(status_code=400, detail="Search query cannot be empty.")
    profile_dict = payload.resumeProfile.model_dump() if payload.resumeProfile else None
    return await job_search_service.search_jobs(
        query=payload.query.strip(),
        location=payload.location.strip(),
        remote_only=payload.remoteOnly,
        sources=payload.sources,
        sort_by=payload.sortBy,
        job_type=payload.jobType,
        user_skills=payload.userSkills,
        target_role=payload.targetRole.strip(),
        resume_profile=profile_dict,
        extra_queries=profile_dict.get("searchQueries") if profile_dict else None,
    )


@app.post("/api/jobs/auto-search-resume")
async def auto_search_from_resume_endpoint(payload: AutoSearchFromResumeRequest) -> dict[str, object]:
    """One-shot endpoint: analyze resume with AI and immediately search matching jobs & internships."""
    if not payload.resumeText.strip() and not payload.fileBase64.strip():
        raise HTTPException(status_code=400, detail="Please upload a resume file or paste resume text.")
    try:
        profile, analyze_model = await llm_service.analyze_resume(
            resume_text=payload.resumeText,
            file_base64=payload.fileBase64,
            mime_type=payload.mimeType,
            filename=payload.filename,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Resume analysis failed: {exc}") from exc

    search_queries = profile.get("searchQueries") or profile.get("targetRoles") or ["Software Engineer"]
    query = search_queries[0]
    effective_job_type = payload.jobType
    if effective_job_type == "auto":
        rec = profile.get("recommendedJobType", "both")
        effective_job_type = "internship" if rec == "internship" else "all"

    effective_location = payload.location.strip() or profile.get("preferredLocation", "")
    search_result = await job_search_service.search_jobs(
        query=query,
        location=effective_location,
        remote_only=payload.remoteOnly,
        sources=payload.sources,
        sort_by=payload.sortBy,
        job_type=effective_job_type,
        user_skills=profile.get("skills", []),
        target_role=(profile.get("targetRoles") or [query])[0],
        resume_profile=profile,
        extra_queries=search_queries,
    )
    return {
        "profile": profile,
        "analysisModel": analyze_model,
        **search_result,
    }


@app.post("/api/jobs/cover-letter")
async def cover_letter_endpoint(payload: CoverLetterRequest) -> dict[str, object]:
    try:
        letter, model_used = await llm_service.generate_cover_letter(
            resume_profile=payload.resumeProfile.model_dump(),
            job=payload.job,
            tone=payload.tone,
        )
        return {"coverLetter": letter, "model": model_used}
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Cover letter generation failed: {exc}") from exc


@app.post("/api/jobs/tailor-resume")
async def tailor_resume_endpoint(payload: TailorResumeRequest) -> dict[str, object]:
    try:
        tailoring, model_used = await llm_service.tailor_resume_for_job(
            resume_profile=payload.resumeProfile.model_dump(),
            job=payload.job,
        )
        return {**tailoring, "model": model_used}
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Resume tailoring failed: {exc}") from exc
