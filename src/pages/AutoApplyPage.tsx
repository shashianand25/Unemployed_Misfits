import React, { useEffect, useRef, useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileText,
  GraduationCap,
  MapPin,
  Search,
  Sparkles,
  Upload,
  Bookmark,
  X,
} from 'lucide-react';
import { useAppDispatch, useAppStore } from '../store/useAppStore';
import { useThemeColors } from '../hooks/useThemeColors';

type JobSource = 'ATS Boards' | 'Internship Boards' | 'Remote Boards' | 'LinkedIn' | 'Wellfound' | 'Honeywell' | 'Thales';
type JobTypeFilter = 'all' | 'internship' | 'full-time';

interface ResumeProfile {
  candidateName: string;
  headline: string;
  experienceLevel: string;
  graduationYear?: string;
  yearsExperience?: string;
  recommendedJobType: 'internship' | 'full-time' | 'both';
  targetRoles: string[];
  skills: string[];
  strengths: string[];
  preferredLocation: string;
  searchQueries: string[];
  summary: string;
  resumeExcerpt: string;
}

interface Job {
  id: string;
  company: string;
  role: string;
  location: string;
  type: 'Remote' | 'On-site';
  jobType: 'Internship' | 'Full-Time';
  salary?: string;
  description?: string;
  fullDescription?: string;
  matchingSkills: string[];
  missingSkills: string[];
  match: number;
  source: string;
  ago: string;
  postedAt?: string;
  applyUrl: string;
  fitReason?: string;
  eligibility?: 'Eligible' | 'Check Requirement' | 'Mismatch';
  eligibilityNote?: string;
  verified?: boolean;
  status: 'new' | 'applied';
}

interface TailorData {
  keywordsToAdd: string[];
  bulletRewrites: { focus: string; bullet: string }[];
  pitchTip: string;
}

const TARGET_SOURCES: JobSource[] = ['ATS Boards', 'Internship Boards', 'Remote Boards', 'LinkedIn', 'Wellfound', 'Honeywell', 'Thales'];
const STORAGE_KEYS = {
  profile: 'unemployed_misfits_resume_profile_v1',
  jobs: 'unemployed_misfits_matched_jobs_v1',
  saved: 'unemployed_misfits_saved_jobs_v1',
  applied: 'unemployed_misfits_applied_ids_v1',
};

const SAMPLE_RESUME = `Alex Morgan
B.S. Computer Science (Class of 2026) | San Francisco, CA | Open to Remote
Email: alex.morgan@example.com | GitHub: github.com/alexmorgan

SKILLS
Languages: Python, TypeScript, JavaScript, SQL
Backend & Infra: FastAPI, Node.js, PostgreSQL, Redis, Docker, REST APIs, Git
Frontend: React, Tailwind CSS, Vite

PROJECTS
- Distributed Job Queue System: Built an async task worker & FastAPI service with Redis queues, PostgreSQL persistence, and Docker Compose handling 10,000+ jobs/hour.
- Developer Portfolio & Skill Tracker: Built a full-stack React + TypeScript web app for tracking technical milestones and interview prep.

EXPERIENCE
Software Engineering Club Lead (2024 - Present)
- Mentored 15 peers in Python backend architecture, code reviews, and CI workflows.

LOOKING FOR
Software Engineering Intern, Backend Engineering Intern, or New Grad Full-Stack Software Engineer roles.`;

function matchColor(m: number, C: ReturnType<typeof useThemeColors>) {
  return m >= 80 ? C.green : m >= 60 ? C.orange : C.red;
}

function readStoredJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export default function AutoApplyPage() {
  const C = useThemeColors();
  const { user } = useAppStore();
  const dispatch = useAppDispatch();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Health status
  const [aiStatus, setAiStatus] = useState<'checking' | 'ready' | 'offline'>('checking');
  const [aiModelLabel, setAiModelLabel] = useState<string>('Gemini AI');

  // Resume state
  const [resumeText, setResumeText] = useState('');
  const [uploadedFile, setUploadedFile] = useState<{
    name: string;
    size: number;
    mimeType: string;
    base64: string;
  } | null>(null);
  const [resumeProfile, setResumeProfile] = useState<ResumeProfile | null>(() =>
    readStoredJson<ResumeProfile | null>(STORAGE_KEYS.profile, null)
  );
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [resumeError, setResumeError] = useState<string | null>(null);
  const [profileSynced, setProfileSynced] = useState(false);

  // Search state
  const [searchQuery, setSearchQuery] = useState(
    () =>
      readStoredJson<ResumeProfile | null>(STORAGE_KEYS.profile, null)?.searchQueries?.[0] ||
      user?.preferredRole ||
      'Software Engineer Intern'
  );
  const [searchLocation, setSearchLocation] = useState(
    () => readStoredJson<ResumeProfile | null>(STORAGE_KEYS.profile, null)?.preferredLocation || ''
  );
  const [jobTypeFilter, setJobTypeFilter] = useState<JobTypeFilter>(() => {
    const p = readStoredJson<ResumeProfile | null>(STORAGE_KEYS.profile, null);
    return p?.recommendedJobType === 'internship' ? 'internship' : 'all';
  });
  const [searchRemoteOnly, setSearchRemoteOnly] = useState(false);
  const [selectedSources, setSelectedSources] = useState<JobSource[]>(TARGET_SOURCES);
  const [sortBy, setSortBy] = useState<'applicable' | 'date'>('applicable');
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchMeta, setSearchMeta] = useState<string | null>(null);

  // Results & tracker state
  const [jobs, setJobs] = useState<Job[]>(() => readStoredJson<Job[]>(STORAGE_KEYS.jobs, []));
  const [savedJobs, setSavedJobs] = useState<Job[]>(() => readStoredJson<Job[]>(STORAGE_KEYS.saved, []));
  const [appliedIds, setAppliedIds] = useState<string[]>(() => readStoredJson<string[]>(STORAGE_KEYS.applied, []));
  const [filter, setFilter] = useState<'all' | 'internships' | 'full-time' | 'best' | 'remote' | 'saved' | 'applied'>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('All');
  const [dragOver, setDragOver] = useState(false);

  // AI Cover Letter Modal
  const [modalJob, setModalJob] = useState<Job | null>(null);
  const [coverLetter, setCoverLetter] = useState('');
  const [coverTone, setCoverTone] = useState<'Professional' | 'Friendly' | 'Enthusiastic'>('Professional');
  const [isGeneratingLetter, setIsGeneratingLetter] = useState(false);
  const [copiedLetter, setCopiedLetter] = useState(false);

  // AI Tailor Resume Modal
  const [tailorJob, setTailorJob] = useState<Job | null>(null);
  const [tailorData, setTailorData] = useState<TailorData | null>(null);
  const [isTailoring, setIsTailoring] = useState(false);
  const [tailorError, setTailorError] = useState<string | null>(null);
  const [copiedBulletIdx, setCopiedBulletIdx] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/health')
      .then(res => (res.ok ? res.json() : Promise.reject(new Error('offline'))))
      .then(data => {
        if (!active) return;
        setAiStatus(data.geminiConfigured ? 'ready' : 'offline');
        if (data.models?.analysis) {
          setAiModelLabel(data.models.analysis);
        }
      })
      .catch(() => {
        if (active) setAiStatus('offline');
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.profile, JSON.stringify(resumeProfile));
    } catch {
      // ignore
    }
  }, [resumeProfile]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.jobs, JSON.stringify(jobs));
    } catch {
      // ignore
    }
  }, [jobs]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.saved, JSON.stringify(savedJobs));
    } catch {
      // ignore
    }
  }, [savedJobs]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.applied, JSON.stringify(appliedIds));
    } catch {
      // ignore
    }
  }, [appliedIds]);

  const appliedSet = new Set(appliedIds);
  const savedIds = new Set(savedJobs.map(j => j.id));

  function mapApiJobs(rawJobs: any[]): Job[] {
    return (rawJobs || []).map((item: any) => ({
      id: String(item.id),
      company: item.company || 'Company',
      role: item.title || 'Role',
      location: item.location || 'Unspecified',
      type: item.remote ? 'Remote' : 'On-site',
      jobType: item.jobType === 'Internship' ? 'Internship' : 'Full-Time',
      salary: item.salary || undefined,
      description: item.description || undefined,
      fullDescription: item.fullDescription || undefined,
      matchingSkills: Array.isArray(item.matchingSkills) ? item.matchingSkills : [],
      missingSkills: Array.isArray(item.missingSkills) ? item.missingSkills : [],
      match: typeof item.matchScore === 'number' ? item.matchScore : 70,
      source: item.source || 'ATS Boards',
      ago: item.postedLabel || item.postedAt || 'Recent',
      postedAt: item.postedAt,
      applyUrl: item.applyUrl,
      fitReason: item.fitReason,
      eligibility: item.eligibility || 'Eligible',
      eligibilityNote: item.eligibilityNote || '',
      verified: Boolean(item.verified ?? true),
      status: appliedSet.has(String(item.id)) ? 'applied' : 'new',
    }));
  }

  function handleFileSelected(file: File) {
    setResumeError(null);
    if (file.size > 4 * 1024 * 1024) {
      setResumeError('File is too large (max 4 MB).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',', 2)[1] : result;
      setUploadedFile({
        name: file.name,
        size: file.size,
        mimeType: file.type || 'application/octet-stream',
        base64,
      });
      if (file.name.toLowerCase().endsWith('.txt') || file.name.toLowerCase().endsWith('.md')) {
        file.text().then(txt => setResumeText(txt)).catch(() => {});
      }
    };
    reader.onerror = () => setResumeError('Failed to read the selected file.');
    reader.readAsDataURL(file);
  }

  function syncToStore(profile: ResumeProfile) {
    dispatch({
      type: 'SET_USER',
      payload: {
        name: profile.candidateName || user?.name || 'Candidate',
        educationLevel: user?.educationLevel || profile.experienceLevel || "Bachelor's Degree",
        fieldOfStudy: user?.fieldOfStudy || 'Computer Science',
        careerGoal: profile.targetRoles[0] || user?.careerGoal || 'Software Developer',
        existingSkills: profile.skills.length > 0 ? profile.skills : user?.existingSkills || [],
        preferredRole: profile.targetRoles[0] || user?.preferredRole || 'Software Engineer',
      },
    });
    setProfileSynced(true);
    setTimeout(() => setProfileSynced(false), 2500);
  }

  async function handleAnalyzeAndSearch(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!resumeText.trim() && !uploadedFile) {
      setResumeError('Upload a resume (PDF, DOCX, TXT) or paste your resume text first.');
      return;
    }

    setIsAnalyzing(true);
    setIsSearching(true);
    setResumeError(null);
    setSearchError(null);
    setSearchMeta(null);

    try {
      const res = await fetch('/api/jobs/auto-search-resume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resumeText: resumeText.trim(),
          fileBase64: uploadedFile?.base64 || '',
          mimeType: uploadedFile?.mimeType || '',
          filename: uploadedFile?.name || '',
          location: searchLocation.trim(),
          remoteOnly: searchRemoteOnly,
          jobType: jobTypeFilter === 'all' ? 'auto' : jobTypeFilter,
          sources: selectedSources,
          sortBy,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || `Resume auto-search failed (${res.status})`);
      }

      const profile: ResumeProfile = data.profile;
      setResumeProfile(profile);
      syncToStore(profile);

      const primaryQuery = profile.searchQueries?.[0] || profile.targetRoles?.[0] || searchQuery;
      setSearchQuery(primaryQuery);
      if (profile.preferredLocation && !searchLocation) {
        setSearchLocation(profile.preferredLocation);
      }
      if (data.jobType === 'internship' || data.jobType === 'full-time' || data.jobType === 'all') {
        setJobTypeFilter(data.jobType);
      }

      const mapped = mapApiJobs(data.jobs || []);
      setJobs(mapped);
      setFilter('all');
      setSourceFilter('All');
      setSearchMeta(
        `Analyzed via ${data.analysisModel || 'Gemini'} · Found ${mapped.length} verified openings ranked by ${data.model || 'Gemini'}`
      );
      if (mapped.length === 0) {
        setSearchError('No live jobs matched those strict filters yet. Try broadening location or switching Role Type to All.');
      }
    } catch (err: any) {
      const msg = err?.message?.includes('Failed to fetch')
        ? 'Backend server is not reachable on /api. Start FastAPI backend on port 8000.'
        : err?.message || 'Could not complete resume analysis and search.';
      setResumeError(msg);
    } finally {
      setIsAnalyzing(false);
      setIsSearching(false);
    }
  }

  async function runJobSearch(override?: {
    query?: string;
    location?: string;
    jobType?: JobTypeFilter;
    remoteOnly?: boolean;
    sources?: JobSource[];
    profile?: ResumeProfile | null;
  }) {
    const q = (override?.query ?? searchQuery).trim();
    if (!q) return;

    setIsSearching(true);
    setSearchError(null);
    setSearchMeta(null);

    const activeProfile = override?.profile !== undefined ? override.profile : resumeProfile;
    const activeJobType = override?.jobType ?? jobTypeFilter;
    const activeLoc = override?.location ?? searchLocation;
    const activeRemote = override?.remoteOnly ?? searchRemoteOnly;
    const activeSources = override?.sources ?? selectedSources;

    try {
      const res = await fetch('/api/jobs/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: q,
          location: activeLoc.trim(),
          remoteOnly: activeRemote,
          jobType: activeJobType,
          sources: activeSources,
          sortBy,
          userSkills: activeProfile?.skills || user?.existingSkills || [],
          targetRole: activeProfile?.targetRoles?.[0] || user?.preferredRole || q,
          resumeProfile: activeProfile || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || `Job search failed (${res.status})`);
      }

      const mapped = mapApiJobs(data.jobs || []);
      setJobs(mapped);
      setFilter('all');
      setSourceFilter('All');
      setSearchMeta(`Found ${mapped.length} live verified jobs/internships ranked via ${data.model || 'Gemini'}`);
      if (mapped.length === 0) {
        setSearchError('No live openings matched that exact filter. Try broader keywords or clear the location filter.');
      }
    } catch (err: any) {
      setSearchError(
        err?.message?.includes('Failed to fetch')
          ? 'Backend not reachable on /api/jobs/search. Start FastAPI backend on port 8000.'
          : err?.message || 'Live job search failed.'
      );
    } finally {
      setIsSearching(false);
    }
  }

  function toggleSearchSource(src: JobSource) {
    setSelectedSources(prev =>
      prev.includes(src) ? (prev.length > 1 ? prev.filter(s => s !== src) : prev) : [...prev, src]
    );
  }

  function syncJobToTracker(job: Job, status: 'interested' | 'applied') {
    dispatch({
      type: 'UPSERT_TRACKED_JOB',
      payload: {
        id: job.id,
        company: job.company,
        jobTitle: job.role,
        location: job.location,
        jobType: job.jobType,
        source: job.source,
        applyUrl: job.applyUrl,
        matchScore: job.match,
        requiredSkills: [...job.matchingSkills, ...job.missingSkills].slice(0, 6),
        fitReason: job.fitReason,
        status,
        updatedAt: new Date().toISOString(),
      },
    });
  }

  function toggleSaveJob(job: Job) {
    const exists = savedJobs.some(s => s.id === job.id);
    setSavedJobs(prev => (exists ? prev.filter(s => s.id !== job.id) : [job, ...prev]));
    if (!exists) {
      syncJobToTracker(job, appliedSet.has(job.id) ? 'applied' : 'interested');
    } else if (!appliedSet.has(job.id)) {
      dispatch({ type: 'REMOVE_TRACKED_JOB', payload: job.id });
    }
  }

  function toggleApplied(jobId: string) {
    const wasApplied = appliedSet.has(jobId);
    setAppliedIds(prev => (wasApplied ? prev.filter(id => id !== jobId) : [...prev, jobId]));
    setJobs(prev =>
      prev.map(j => (j.id === jobId ? { ...j, status: wasApplied ? 'new' : 'applied' } : j))
    );
    const target = jobs.find(j => j.id === jobId) || savedJobs.find(j => j.id === jobId);
    if (target) {
      if (!wasApplied) {
        syncJobToTracker(target, 'applied');
      } else if (savedIds.has(jobId)) {
        syncJobToTracker(target, 'interested');
      } else {
        dispatch({ type: 'REMOVE_TRACKED_JOB', payload: jobId });
      }
    }
  }

  function getActiveProfileForJob(job: Job): ResumeProfile {
    return (
      resumeProfile || {
        candidateName: user?.name || 'Candidate',
        headline: user?.preferredRole || 'Software Engineer',
        experienceLevel: user?.educationLevel || 'Entry-Level',
        recommendedJobType: job.jobType === 'Internship' ? 'internship' : 'full-time',
        targetRoles: [user?.preferredRole || job.role],
        skills: user?.existingSkills || job.matchingSkills,
        strengths: [],
        preferredLocation: '',
        searchQueries: [job.role],
        summary: `Candidate skilled in ${(user?.existingSkills || job.matchingSkills).join(', ')}`,
        resumeExcerpt: resumeText.slice(0, 900),
      }
    );
  }

  async function openTailorModal(job: Job) {
    setTailorJob(job);
    setTailorData(null);
    setTailorError(null);
    setCopiedBulletIdx(null);
    setIsTailoring(true);
    try {
      const res = await fetch('/api/jobs/tailor-resume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resumeProfile: getActiveProfileForJob(job),
          job: {
            title: job.role,
            company: job.company,
            location: job.location,
            jobType: job.jobType,
            description: job.description || '',
            fullDescription: job.fullDescription || job.description || '',
            missingSkills: job.missingSkills,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Tailoring failed');
      setTailorData({
        keywordsToAdd: data.keywordsToAdd || [],
        bulletRewrites: data.bulletRewrites || [],
        pitchTip: data.pitchTip || '',
      });
    } catch (err: any) {
      setTailorError(err?.message || 'Could not generate resume tailoring suggestions.');
    } finally {
      setIsTailoring(false);
    }
  }

  function removeProfileSkill(skill: string) {
    if (!resumeProfile) return;
    setResumeProfile({
      ...resumeProfile,
      skills: resumeProfile.skills.filter(s => s !== skill),
    });
  }

  async function openCoverLetterModal(job: Job, requestedTone = coverTone) {
    setModalJob(job);
    setCopiedLetter(false);
    setIsGeneratingLetter(true);
    setCoverLetter('');

    const fallbackProfile: ResumeProfile = resumeProfile || {
      candidateName: user?.name || 'Candidate',
      headline: user?.preferredRole || 'Software Engineer',
      experienceLevel: user?.educationLevel || 'Entry-Level',
      recommendedJobType: job.jobType === 'Internship' ? 'internship' : 'full-time',
      targetRoles: [user?.preferredRole || job.role],
      skills: user?.existingSkills || job.matchingSkills,
      strengths: [],
      preferredLocation: '',
      searchQueries: [job.role],
      summary: `Candidate skilled in ${(user?.existingSkills || job.matchingSkills).join(', ')}`,
      resumeExcerpt: resumeText.slice(0, 900),
    };

    try {
      const res = await fetch('/api/jobs/cover-letter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resumeProfile: fallbackProfile,
          job: {
            title: job.role,
            company: job.company,
            location: job.location,
            jobType: job.jobType,
            description: job.description || '',
            fullDescription: job.fullDescription || job.description || '',
            fitReason: job.fitReason || '',
          },
          tone: requestedTone,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Generation failed');
      setCoverLetter(data.coverLetter || '');
    } catch {
      setCoverLetter(
        `Dear ${job.company} Hiring Team,\n\nI am excited to apply for the ${job.role} position at ${job.company}. With hands-on experience in ${fallbackProfile.skills.slice(0, 4).join(', ') || 'software development'}, I am confident I can contribute quickly to your team.\n\nBest regards,\n${fallbackProfile.candidateName}`
      );
    } finally {
      setIsGeneratingLetter(false);
    }
  }

  const baseList = filter === 'saved' ? savedJobs : jobs;
  const availableSources = Array.from(new Set(['All', ...jobs.map(j => j.source)]));

  const displayJobs = baseList
    .filter(j => {
      if (sourceFilter !== 'All' && j.source !== sourceFilter) return false;
      if (filter === 'internships') return j.jobType === 'Internship';
      if (filter === 'full-time') return j.jobType === 'Full-Time';
      if (filter === 'best') return j.match >= 75;
      if (filter === 'remote') return j.type === 'Remote';
      if (filter === 'applied') return appliedSet.has(j.id) || j.status === 'applied';
      return true;
    })
    .slice()
    .sort((a, b) => {
      if (sortBy === 'date') {
        const ta = a.postedAt ? Date.parse(a.postedAt) || 0 : 0;
        const tb = b.postedAt ? Date.parse(b.postedAt) || 0 : 0;
        if (tb !== ta) return tb - ta;
      }
      return b.match - a.match;
    });

  const internshipsCount = jobs.filter(j => j.jobType === 'Internship').length;
  const strongFitsCount = jobs.filter(j => j.match >= 75).length;
  const appliedCount = jobs.filter(j => appliedSet.has(j.id) || j.status === 'applied').length;

  const card: React.CSSProperties = {
    background: C.surface,
    border: `1px solid ${C.border}`,
    borderRadius: 14,
    padding: 22,
  };

  const pill = (active: boolean): React.CSSProperties => ({
    background: active ? C.violet : C.surface2,
    color: active ? '#fff' : C.textSec,
    border: `1px solid ${active ? C.violet : C.border}`,
    borderRadius: 20,
    padding: '6px 14px',
    fontSize: 13,
    fontWeight: 600,
    cursor: 'pointer',
    transition: 'all 0.15s',
  });

  return (
    <div style={{ fontFamily: "'Inter', system-ui, sans-serif", color: C.text, maxWidth: 1200 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 16, marginBottom: 24 }}>
        <div>
          <h1 style={{ fontSize: 30, fontWeight: 800, margin: 0, marginBottom: 6 }}>
            AI Resume Job &amp; Internship Search <span style={{ color: C.violet }}>⚡</span>
          </h1>
          <p style={{ color: C.textSec, margin: 0, fontSize: 15 }}>
            Upload or paste your resume. Gemini AI analyzes your background and finds real, apply-able jobs &amp; internships matched to you.
          </p>
        </div>

        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 14px',
            borderRadius: 20,
            fontSize: 12,
            fontWeight: 700,
            background: aiStatus === 'ready' ? `${C.green}18` : aiStatus === 'checking' ? `${C.blue}18` : `${C.orange}18`,
            color: aiStatus === 'ready' ? C.green : aiStatus === 'checking' ? C.blue : C.orange,
            border: `1px solid ${aiStatus === 'ready' ? `${C.green}40` : aiStatus === 'checking' ? `${C.blue}40` : `${C.orange}40`}`,
          }}
        >
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'currentColor' }} />
          {aiStatus === 'ready'
            ? `AI Ready (${aiModelLabel})`
            : aiStatus === 'checking'
            ? 'Checking AI Backend…'
            : 'Backend Offline (start port 8000)'}
        </div>
      </div>

      {/* Step 1: Resume Upload / Paste + Extracted AI Profile */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: resumeProfile ? 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))' : '1fr',
          gap: 20,
          marginBottom: 24,
        }}
      >
        {/* Resume Input Card */}
        <form onSubmit={handleAnalyzeAndSearch} style={{ ...card, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 16 }}>
              <FileText size={18} color={C.violet} />
              <span>1. Your Resume</span>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => {
                  setUploadedFile(null);
                  setResumeText(SAMPLE_RESUME);
                  setResumeError(null);
                }}
                style={{
                  background: `${C.violet}15`,
                  border: `1px solid ${C.violet}40`,
                  color: C.violetLight,
                  borderRadius: 8,
                  padding: '5px 10px',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Load Sample Resume
              </button>
              {user && (user.existingSkills?.length > 0 || user.preferredRole) && (
                <button
                  type="button"
                  onClick={() => {
                    setUploadedFile(null);
                    setResumeText(
                      `${user.name}\nEducation: ${user.educationLevel} in ${user.fieldOfStudy}\nCareer Goal: ${user.careerGoal}\nTarget Role: ${user.preferredRole}\nSkills: ${(user.existingSkills || []).join(', ')}`
                    );
                    setResumeError(null);
                  }}
                  style={{
                    background: C.surface2,
                    border: `1px solid ${C.border}`,
                    color: C.textSec,
                    borderRadius: 8,
                    padding: '5px 10px',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Use My Profile
                </button>
              )}
            </div>
          </div>

          {/* Drag & Drop File Upload */}
          <div
            onDragOver={e => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={e => {
              e.preventDefault();
              setDragOver(false);
              const file = e.dataTransfer.files?.[0];
              if (file) handleFileSelected(file);
            }}
            onClick={() => fileInputRef.current?.click()}
            style={{
              border: `1.5px dashed ${dragOver ? C.violet : uploadedFile ? C.green : C.border}`,
              background: dragOver ? `${C.violet}10` : C.surface2,
              borderRadius: 12,
              padding: '14px 16px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              transition: 'all 0.15s',
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
              style={{ display: 'none' }}
              onChange={e => {
                const file = e.target.files?.[0];
                if (file) handleFileSelected(file);
              }}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Upload size={18} color={uploadedFile ? C.green : C.violet} />
              <div>
                <div style={{ fontSize: 13, fontWeight: 600, color: C.text }}>
                  {uploadedFile ? uploadedFile.name : 'Drop your resume PDF, DOCX, or TXT here'}
                </div>
                <div style={{ fontSize: 11, color: C.textSec }}>
                  {uploadedFile
                    ? `${Math.max(1, Math.round(uploadedFile.size / 1024))} KB ready for Gemini AI analysis`
                    : 'Click to browse (max 4 MB) — or paste text below'}
                </div>
              </div>
            </div>
            {uploadedFile && (
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  setUploadedFile(null);
                  if (fileInputRef.current) fileInputRef.current.value = '';
                }}
                style={{
                  background: 'none',
                  border: 'none',
                  color: C.textSec,
                  cursor: 'pointer',
                  padding: 4,
                }}
                title="Remove file"
              >
                <X size={16} />
              </button>
            )}
          </div>

          <textarea
            value={resumeText}
            onChange={e => setResumeText(e.target.value)}
            placeholder="Or paste your resume text here (education, skills, projects, experience, internships sought)..."
            rows={resumeProfile ? 5 : 6}
            style={{
              width: '100%',
              background: C.surface2,
              border: `1px solid ${C.border}`,
              borderRadius: 10,
              padding: 12,
              color: C.text,
              fontSize: 13,
              lineHeight: 1.55,
              fontFamily: 'inherit',
              resize: 'vertical',
              outline: 'none',
              boxSizing: 'border-box',
            }}
          />

          {resumeError && (
            <div
              style={{
                fontSize: 12,
                color: C.red,
                background: `${C.red}15`,
                border: `1px solid ${C.red}40`,
                borderRadius: 8,
                padding: '8px 12px',
              }}
            >
              {resumeError}
            </div>
          )}

          <button
            type="submit"
            disabled={isAnalyzing || isSearching}
            style={{
              background: `linear-gradient(135deg, ${C.violet}, #6d28d9)`,
              border: 'none',
              color: '#fff',
              padding: '12px 18px',
              borderRadius: 10,
              fontWeight: 700,
              fontSize: 14,
              cursor: isAnalyzing || isSearching ? 'wait' : 'pointer',
              opacity: isAnalyzing || isSearching ? 0.75 : 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
            }}
          >
            <Sparkles size={16} />
            {isAnalyzing
              ? 'Analyzing Resume & Searching Live Jobs…'
              : resumeProfile
              ? 'Re-Analyze Resume & Refresh Matches'
              : 'Analyze Resume & Find Matching Jobs'}
          </button>
        </form>

        {/* Extracted AI Resume Profile Card */}
        {resumeProfile && (
          <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 17, fontWeight: 800 }}>{resumeProfile.candidateName}</span>
                  <span
                    style={{
                      background: `${C.violet}20`,
                      color: C.violetLight,
                      border: `1px solid ${C.violet}40`,
                      borderRadius: 20,
                      padding: '2px 10px',
                      fontSize: 11,
                      fontWeight: 700,
                    }}
                  >
                    {resumeProfile.experienceLevel}
                  </span>
                  {resumeProfile.graduationYear && (
                    <span
                      style={{
                        background: `${C.blue}18`,
                        color: C.blue,
                        border: `1px solid ${C.blue}40`,
                        borderRadius: 20,
                        padding: '2px 10px',
                        fontSize: 11,
                        fontWeight: 700,
                      }}
                    >
                      Class of {resumeProfile.graduationYear}
                    </span>
                  )}
                  <span
                    style={{
                      background: `${C.green}18`,
                      color: C.green,
                      border: `1px solid ${C.green}40`,
                      borderRadius: 20,
                      padding: '2px 10px',
                      fontSize: 11,
                      fontWeight: 700,
                    }}
                  >
                    {resumeProfile.recommendedJobType === 'internship'
                      ? '🎓 Internship Focus'
                      : resumeProfile.recommendedJobType === 'full-time'
                      ? '💼 Full-Time Focus'
                      : '🎯 Internships & Full-Time'}
                  </span>
                </div>
                {resumeProfile.headline && (
                  <div style={{ fontSize: 13, color: C.textSec, marginTop: 4 }}>{resumeProfile.headline}</div>
                )}
              </div>
              <button
                type="button"
                onClick={() => syncToStore(resumeProfile)}
                style={{
                  background: profileSynced ? `${C.green}20` : C.surface2,
                  border: `1px solid ${profileSynced ? C.green : C.border}`,
                  color: profileSynced ? C.green : C.textSec,
                  borderRadius: 8,
                  padding: '5px 10px',
                  fontSize: 11,
                  fontWeight: 600,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                {profileSynced ? '✓ Synced' : 'Sync Profile'}
              </button>
            </div>

            {resumeProfile.summary && (
              <div
                style={{
                  fontSize: 13,
                  color: C.textSec,
                  background: C.surface2,
                  borderRadius: 10,
                  padding: '10px 12px',
                  borderLeft: `3px solid ${C.violet}`,
                  lineHeight: 1.5,
                }}
              >
                {resumeProfile.summary}
              </div>
            )}

            {/* Clickable Target Roles */}
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: C.textSec, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 6 }}>
                Best-Fit Roles (click to search)
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {resumeProfile.targetRoles.map(role => {
                  const active = searchQuery.toLowerCase() === role.toLowerCase();
                  return (
                    <button
                      type="button"
                      key={role}
                      onClick={() => {
                        setSearchQuery(role);
                        runJobSearch({ query: role, profile: resumeProfile });
                      }}
                      style={{
                        background: active ? C.violet : `${C.blue}15`,
                        color: active ? '#fff' : C.blue,
                        border: `1px solid ${active ? C.violet : `${C.blue}40`}`,
                        borderRadius: 16,
                        padding: '4px 11px',
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      🔍 {role}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Extracted Skills (read automatically from resume) */}
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: C.textSec, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 6 }}>
                Extracted Skills ({resumeProfile.skills.length})
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {resumeProfile.skills.map(skill => (
                  <span
                    key={skill}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      background: C.surface2,
                      border: `1px solid ${C.border}`,
                      borderRadius: 16,
                      padding: '3px 10px',
                      fontSize: 11,
                      fontWeight: 600,
                      color: C.text,
                    }}
                  >
                    {skill}
                    <button
                      type="button"
                      onClick={() => removeProfileSkill(skill)}
                      style={{ background: 'none', border: 'none', color: C.textSec, cursor: 'pointer', padding: 0, lineHeight: 1 }}
                      title={`Remove ${skill}`}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>

            {resumeProfile.strengths.length > 0 && (
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: C.textSec, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 4 }}>
                  Key Resume Highlights
                </div>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: C.textSec, lineHeight: 1.55 }}>
                  {resumeProfile.strengths.slice(0, 3).map((st, idx) => (
                    <li key={idx}>{st}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Step 2: Zero-Typing Job Preference Filters */}
      <div style={{ ...card, marginBottom: 22, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 16 }}>
            <Search size={18} color={C.violet} />
            <span>2. Filter What Jobs You Want</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {searchMeta && <span style={{ fontSize: 12, color: C.green, fontWeight: 600 }}>{searchMeta}</span>}
            <button
              type="button"
              disabled={isSearching}
              onClick={() => runJobSearch()}
              style={{
                background: `linear-gradient(135deg, ${C.violet}, #6d28d9)`,
                border: 'none',
                color: '#fff',
                padding: '8px 16px',
                borderRadius: 10,
                fontWeight: 700,
                fontSize: 13,
                cursor: isSearching ? 'wait' : 'pointer',
                opacity: isSearching ? 0.75 : 1,
              }}
            >
              {isSearching ? 'Searching…' : '🔄 Refresh Live Jobs'}
            </button>
          </div>
        </div>

        {/* Role Focus Chips (auto-derived from resume, click-only) */}
        {resumeProfile && resumeProfile.targetRoles.length > 0 && (
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, color: C.textSec, marginRight: 2 }}>Role focus:</span>
            {resumeProfile.targetRoles.map(role => {
              const active = searchQuery.toLowerCase() === role.toLowerCase();
              return (
                <button
                  type="button"
                  key={`filter-${role}`}
                  onClick={() => {
                    setSearchQuery(role);
                    runJobSearch({ query: role, profile: resumeProfile });
                  }}
                  style={{
                    background: active ? C.violet : C.surface2,
                    color: active ? '#fff' : C.textSec,
                    border: `1px solid ${active ? C.violet : C.border}`,
                    borderRadius: 16,
                    padding: '4px 12px',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {role}
                </button>
              );
            })}
          </div>
        )}

        {/* Job Type, Work Mode, and Region Filter Chips */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, color: C.textSec, marginRight: 2 }}>Type:</span>
            {(
              [
                ['all', 'All Roles'],
                ['internship', '🎓 Internships'],
                ['full-time', '💼 Full-Time'],
              ] as const
            ).map(([val, label]) => (
              <button
                type="button"
                key={val}
                onClick={() => {
                  setJobTypeFilter(val);
                  if (resumeProfile) runJobSearch({ jobType: val });
                }}
                style={{
                  background: jobTypeFilter === val ? C.violet : C.surface2,
                  color: jobTypeFilter === val ? '#fff' : C.textSec,
                  border: `1px solid ${jobTypeFilter === val ? C.violet : C.border}`,
                  borderRadius: 16,
                  padding: '4px 12px',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {label}
              </button>
            ))}

            <span style={{ fontSize: 12, color: C.textSec, margin: '0 4px 0 8px' }}>Work Mode:</span>
            <button
              type="button"
              onClick={() => {
                const next = !searchRemoteOnly;
                setSearchRemoteOnly(next);
                if (resumeProfile) runJobSearch({ remoteOnly: next });
              }}
              style={{
                background: searchRemoteOnly ? C.violet : C.surface2,
                color: searchRemoteOnly ? '#fff' : C.textSec,
                border: `1px solid ${searchRemoteOnly ? C.violet : C.border}`,
                borderRadius: 16,
                padding: '4px 12px',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              🌐 Remote Only
            </button>

            <span style={{ fontSize: 12, color: C.textSec, margin: '0 4px 0 8px' }}>Region:</span>
            {Array.from(
              new Set([
                '',
                ...(resumeProfile?.preferredLocation ? [resumeProfile.preferredLocation] : []),
                'India',
                'United States',
                'Europe',
              ])
            ).map(loc => {
              const label = loc || 'Anywhere';
              const active = searchLocation.toLowerCase() === loc.toLowerCase();
              return (
                <button
                  type="button"
                  key={label}
                  onClick={() => {
                    setSearchLocation(loc);
                    if (resumeProfile) runJobSearch({ location: loc });
                  }}
                  style={{
                    background: active ? C.violet : C.surface2,
                    color: active ? '#fff' : C.textSec,
                    border: `1px solid ${active ? C.violet : C.border}`,
                    borderRadius: 16,
                    padding: '4px 12px',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Platform Sources & Sort */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, color: C.textSec, marginRight: 2 }}>Sources:</span>
            {TARGET_SOURCES.map(src => {
              const active = selectedSources.includes(src);
              return (
                <button
                  type="button"
                  key={src}
                  onClick={() => toggleSearchSource(src)}
                  style={{
                    background: active ? `${C.violet}20` : C.surface2,
                    color: active ? C.violetLight : C.textSec,
                    border: `1px solid ${active ? C.violet : C.border}`,
                    borderRadius: 16,
                    padding: '4px 10px',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {active ? '✓ ' : ''}{src}
                </button>
              );
            })}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 12, color: C.textSec }}>Sort:</span>
            <select
              value={sortBy}
              onChange={e => setSortBy(e.target.value as 'applicable' | 'date')}
              style={{
                background: C.surface2,
                border: `1px solid ${C.border}`,
                borderRadius: 8,
                padding: '6px 10px',
                color: C.text,
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <option value="applicable">⭐ Best Resume Match</option>
              <option value="date">🕒 Newest First</option>
            </select>
          </div>
        </div>

        {searchError && (
          <div style={{ fontSize: 12, color: C.orange, background: `${C.orange}15`, border: `1px solid ${C.orange}40`, borderRadius: 8, padding: '8px 12px' }}>
            {searchError}
          </div>
        )}
      </div>

      {/* Stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 14, marginBottom: 22 }}>
        {[
          { label: 'Live Matches', value: String(jobs.length), icon: '🎯', color: C.violet },
          { label: 'Internships', value: String(internshipsCount), icon: '🎓', color: C.blue },
          { label: 'Strong Fits (75%+)', value: String(strongFitsCount), icon: '⭐', color: C.green },
          { label: 'Saved / Applied', value: `${savedJobs.length} / ${appliedCount}`, icon: '📤', color: C.orange },
        ].map(s => (
          <div key={s.label} style={{ ...card, padding: 16, textAlign: 'center' }}>
            <div style={{ fontSize: 22 }}>{s.icon}</div>
            <div style={{ fontSize: 24, fontWeight: 800, color: s.color, marginTop: 4 }}>{s.value}</div>
            <div style={{ fontSize: 12, color: C.textSec, marginTop: 2 }}>{s.label}</div>
          </div>
        ))}
      </div>

      {/* Result Filters */}
      { (jobs.length > 0 || savedJobs.length > 0) && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 18 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {(
              [
                ['all', `All (${jobs.length})`],
                ['internships', `🎓 Internships (${internshipsCount})`],
                ['full-time', `💼 Full-Time (${jobs.length - internshipsCount})`],
                ['best', `⭐ Best Match (${strongFitsCount})`],
                ['remote', '🌐 Remote'],
                ['saved', `🔖 Saved (${savedJobs.length})`],
                ['applied', `✓ Applied (${appliedCount})`],
              ] as const
            ).map(([key, label]) => (
              <button key={key} onClick={() => setFilter(key)} style={pill(filter === key)}>
                {label}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {availableSources.map(src => (
              <button
                key={src}
                onClick={() => setSourceFilter(src)}
                style={{
                  background: sourceFilter === src ? C.surface2 : 'transparent',
                  color: sourceFilter === src ? C.text : C.textSec,
                  border: `1px solid ${sourceFilter === src ? C.violet : C.border}`,
                  borderRadius: 14,
                  padding: '4px 10px',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {src}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Results Grid or Empty State */}
      {displayJobs.length === 0 ? (
        <div style={{ ...card, textAlign: 'center', padding: '44px 24px' }}>
          <div style={{ fontSize: 36, marginBottom: 10 }}>🚀</div>
          <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 6 }}>
            {jobs.length === 0 ? 'Ready to find jobs tailored to your resume' : 'No jobs match this view filter'}
          </div>
          <div style={{ fontSize: 14, color: C.textSec, maxWidth: 520, margin: '0 auto' }}>
            {jobs.length === 0
              ? 'Upload your PDF/DOCX/TXT resume or click "Load Sample Resume" above, then hit "Analyze Resume & Find Matching Jobs" to discover real apply-able roles and internships.'
              : 'Try switching back to "All" or clearing the source filter to see your matched openings.'}
          </div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 330px), 1fr))', gap: 18 }}>
          {displayJobs.map(job => {
            const isApplied = appliedSet.has(job.id) || job.status === 'applied';
            const isSaved = savedIds.has(job.id);
            return (
              <div key={job.id} style={{ ...card, padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
                {/* Header row */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 15 }}>{job.company}</div>
                    <div style={{ fontSize: 14, fontWeight: 600, color: C.text, marginTop: 2 }}>{job.role}</div>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4, flexShrink: 0 }}>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        background: job.jobType === 'Internship' ? `${C.blue}20` : `${C.violet}20`,
                        color: job.jobType === 'Internship' ? C.blue : C.violetLight,
                        border: `1px solid ${job.jobType === 'Internship' ? `${C.blue}40` : `${C.violet}40`}`,
                        borderRadius: 20,
                        padding: '2px 9px',
                        fontSize: 11,
                        fontWeight: 700,
                      }}
                    >
                      {job.jobType === 'Internship' ? <GraduationCap size={12} /> : <Briefcase size={12} />}
                      {job.jobType}
                    </span>
                    <span
                      style={{
                        background: C.surface2,
                        color: C.textSec,
                        border: `1px solid ${C.border}`,
                        borderRadius: 20,
                        padding: '2px 8px',
                        fontSize: 10,
                        fontWeight: 600,
                      }}
                    >
                      {job.source}
                    </span>
                  </div>
                </div>

                {/* Location + Remote + Date */}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, color: C.textSec }}>
                    <MapPin size={12} /> {job.location}
                  </span>
                  <span
                    style={{
                      background: job.type === 'Remote' ? `${C.green}20` : `${C.orange}20`,
                      color: job.type === 'Remote' ? C.green : C.orange,
                      borderRadius: 20,
                      padding: '2px 8px',
                      fontSize: 11,
                      fontWeight: 600,
                    }}
                  >
                    {job.type}
                  </span>
                  {job.salary && <span style={{ fontSize: 12, color: C.green, fontWeight: 600 }}>{job.salary}</span>}
                  <span style={{ fontSize: 11, color: C.textSec, marginLeft: 'auto' }}>{job.ago}</span>
                </div>

                {/* Match Score */}
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                    <span style={{ color: C.textSec }}>Resume Match</span>
                    <span style={{ color: matchColor(job.match, C), fontWeight: 700 }}>{job.match}%</span>
                  </div>
                  <div style={{ height: 6, background: C.border, borderRadius: 4, overflow: 'hidden' }}>
                    <div
                      style={{
                        height: '100%',
                        width: `${job.match}%`,
                        background: matchColor(job.match, C),
                        borderRadius: 4,
                        transition: 'width 0.4s',
                      }}
                    />
                  </div>
                </div>

                  {job.fitReason && (
                  <div
                    style={{
                      fontSize: 12,
                      color: C.textSec,
                      background: C.surface2,
                      borderRadius: 8,
                      padding: '8px 10px',
                      borderLeft: `3px solid ${C.violet}`,
                      lineHeight: 1.45,
                    }}
                  >
                    {job.fitReason}
                  </div>
                )}

                {/* Eligibility Audit Badge / Note */}
                {job.eligibility && (
                  <div
                    style={{
                      fontSize: 11.5,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '6px 10px',
                      borderRadius: 8,
                      background:
                        job.eligibility === 'Eligible'
                          ? `${C.green}12`
                          : job.eligibility === 'Check Requirement'
                          ? `${C.orange}14`
                          : `${C.red}14`,
                      color:
                        job.eligibility === 'Eligible'
                          ? C.green
                          : job.eligibility === 'Check Requirement'
                          ? C.orange
                          : C.red,
                      border: `1px solid ${
                        job.eligibility === 'Eligible'
                          ? `${C.green}35`
                          : job.eligibility === 'Check Requirement'
                          ? `${C.orange}35`
                          : `${C.red}35`
                      }`,
                      fontWeight: 600,
                    }}
                  >
                    <span>
                      {job.eligibility === 'Eligible'
                        ? '✓ Eligible'
                        : job.eligibility === 'Check Requirement'
                        ? '⚠ Check Requirement'
                        : '✕ Potential Blocker'}
                    </span>
                    {job.eligibilityNote && (
                      <span style={{ fontWeight: 500, color: C.textSec }}>— {job.eligibilityNote}</span>
                    )}
                  </div>
                )}

                {/* Skills matched & missing */}
                {(job.matchingSkills.length > 0 || job.missingSkills.length > 0) && (
                  <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                    {job.matchingSkills.slice(0, 4).map(s => (
                      <span
                        key={`m-${s}`}
                        style={{
                          background: `${C.green}16`,
                          border: `1px solid ${C.green}35`,
                          borderRadius: 20,
                          padding: '2px 9px',
                          fontSize: 11,
                          fontWeight: 600,
                          color: C.green,
                        }}
                      >
                        ✓ {s}
                      </span>
                    ))}
                    {job.missingSkills.slice(0, 2).map(s => (
                      <span
                        key={`g-${s}`}
                        style={{
                          background: `${C.orange}14`,
                          border: `1px solid ${C.orange}30`,
                          borderRadius: 20,
                          padding: '2px 9px',
                          fontSize: 11,
                          color: C.orange,
                        }}
                      >
                        + {s}
                      </span>
                    ))}
                  </div>
                )}

                {/* Actions */}
                <div style={{ display: 'flex', gap: 8, marginTop: 'auto', flexWrap: 'wrap', paddingTop: 4 }}>
                  <a
                    href={job.applyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      flex: '1 1 130px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      textDecoration: 'none',
                      background: `linear-gradient(135deg, ${C.violet}, #6d28d9)`,
                      color: '#fff',
                      padding: '8px 12px',
                      borderRadius: 8,
                      fontSize: 13,
                      fontWeight: 700,
                    }}
                  >
                    Apply Now <ExternalLink size={13} />
                  </a>
                  <button
                    type="button"
                    onClick={() => openTailorModal(job)}
                    style={{
                      background: C.surface2,
                      border: `1px solid ${C.border}`,
                      color: C.text,
                      padding: '8px 10px',
                      borderRadius: 8,
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    🎯 Tailor Resume
                  </button>
                  <button
                    type="button"
                    onClick={() => openCoverLetterModal(job)}
                    style={{
                      background: C.surface2,
                      border: `1px solid ${C.border}`,
                      color: C.text,
                      padding: '8px 10px',
                      borderRadius: 8,
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    ✨ Cover Letter
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleSaveJob(job)}
                    title={isSaved ? 'Remove from saved' : 'Save job'}
                    style={{
                      background: isSaved ? `${C.violet}20` : C.surface2,
                      border: `1px solid ${isSaved ? C.violet : C.border}`,
                      color: isSaved ? C.violetLight : C.textSec,
                      padding: '8px 10px',
                      borderRadius: 8,
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <Bookmark size={13} />
                    {isSaved ? 'Saved' : 'Save'}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleApplied(job.id)}
                    style={{
                      background: isApplied ? `${C.green}20` : C.surface2,
                      border: `1px solid ${isApplied ? C.green : C.border}`,
                      color: isApplied ? C.green : C.textSec,
                      padding: '8px 10px',
                      borderRadius: 8,
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <CheckCircle2 size={13} />
                    {isApplied ? 'Applied' : 'Mark Applied'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* AI Cover Letter Modal */}
      {modalJob && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.72)',
            backdropFilter: 'blur(6px)',
            zIndex: 1000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
          }}
        >
          <div
            style={{
              background: C.surface,
              border: `1px solid ${C.border}`,
              borderRadius: 18,
              padding: 28,
              maxWidth: 640,
              width: '100%',
              maxHeight: '90vh',
              overflowY: 'auto',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
              <div>
                <div style={{ fontWeight: 800, fontSize: 18 }}>{modalJob.role}</div>
                <div style={{ color: C.textSec, fontSize: 13 }}>{modalJob.company} · {modalJob.location}</div>
              </div>
              <button
                type="button"
                onClick={() => setModalJob(null)}
                style={{
                  background: C.surface2,
                  border: `1px solid ${C.border}`,
                  borderRadius: 8,
                  padding: '6px 12px',
                  color: C.text,
                  cursor: 'pointer',
                  fontSize: 13,
                }}
              >
                ✕ Close
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
              <span style={{ fontSize: 12, color: C.textSec, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.8 }}>
                AI Cover Letter (Tailored to Your Resume)
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                {(['Professional', 'Friendly', 'Enthusiastic'] as const).map(t => (
                  <button
                    type="button"
                    key={t}
                    onClick={() => {
                      setCoverTone(t);
                      openCoverLetterModal(modalJob, t);
                    }}
                    style={{
                      background: coverTone === t ? C.violet : C.surface2,
                      border: `1px solid ${coverTone === t ? C.violet : C.border}`,
                      color: coverTone === t ? '#fff' : C.textSec,
                      borderRadius: 8,
                      padding: '4px 10px',
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <textarea
              value={isGeneratingLetter ? 'Generating tailored cover letter with Gemini AI…' : coverLetter}
              onChange={e => setCoverLetter(e.target.value)}
              disabled={isGeneratingLetter}
              style={{
                width: '100%',
                minHeight: 260,
                background: C.surface2,
                border: `1px solid ${C.border}`,
                borderRadius: 10,
                padding: 14,
                color: C.text,
                fontSize: 13.5,
                lineHeight: 1.65,
                fontFamily: 'inherit',
                resize: 'vertical',
                outline: 'none',
                boxSizing: 'border-box',
              }}
            />

            <div style={{ marginTop: 16, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                disabled={isGeneratingLetter || !coverLetter}
                onClick={() => {
                  navigator.clipboard.writeText(coverLetter).catch(() => {});
                  setCopiedLetter(true);
                  setTimeout(() => setCopiedLetter(false), 2000);
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  background: copiedLetter ? `${C.green}20` : C.surface2,
                  border: `1px solid ${copiedLetter ? C.green : C.border}`,
                  color: copiedLetter ? C.green : C.text,
                  padding: '10px 16px',
                  borderRadius: 10,
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <Copy size={14} />
                {copiedLetter ? 'Copied!' : 'Copy Cover Letter'}
              </button>

              <a
                href={modalJob.applyUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  if (!appliedSet.has(modalJob.id)) toggleApplied(modalJob.id);
                }}
                style={{
                  flex: 1,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  textDecoration: 'none',
                  background: `linear-gradient(135deg, ${C.violet}, #6d28d9)`,
                  color: '#fff',
                  padding: '10px 18px',
                  borderRadius: 10,
                  fontSize: 14,
                  fontWeight: 700,
                }}
              >
                Open Application &amp; Mark Applied <ExternalLink size={14} />
              </a>
            </div>
          </div>
        </div>
      )}
      {/* AI Tailor Resume Modal */}
      {tailorJob && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.72)',
            backdropFilter: 'blur(6px)',
            zIndex: 1000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
          }}
        >
          <div
            style={{
              background: C.surface,
              border: `1px solid ${C.border}`,
              borderRadius: 18,
              padding: 28,
              maxWidth: 660,
              width: '100%',
              maxHeight: '90vh',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <div style={{ fontWeight: 800, fontSize: 18 }}>🎯 Tailor Resume for {tailorJob.company}</div>
                <div style={{ color: C.textSec, fontSize: 13 }}>{tailorJob.role} · {tailorJob.location}</div>
              </div>
              <button
                type="button"
                onClick={() => setTailorJob(null)}
                style={{
                  background: C.surface2,
                  border: `1px solid ${C.border}`,
                  borderRadius: 8,
                  padding: '6px 12px',
                  color: C.text,
                  cursor: 'pointer',
                  fontSize: 13,
                }}
              >
                ✕ Close
              </button>
            </div>

            {isTailoring ? (
              <div style={{ padding: '32px 16px', textAlign: 'center', color: C.textSec, fontSize: 14 }}>
                Analyzing posting keywords and crafting tailored resume bullets with Gemini AI…
              </div>
            ) : tailorError ? (
              <div style={{ padding: 12, borderRadius: 8, background: `${C.red}15`, color: C.red, fontSize: 13 }}>
                {tailorError}
              </div>
            ) : tailorData ? (
              <>
                {tailorData.pitchTip && (
                  <div style={{ fontSize: 13, color: C.textSec, background: C.surface2, borderLeft: `3px solid ${C.violet}`, borderRadius: 8, padding: '10px 12px', lineHeight: 1.5 }}>
                    <strong style={{ color: C.text }}>Positioning Strategy:</strong> {tailorData.pitchTip}
                  </div>
                )}

                {tailorData.keywordsToAdd.length > 0 && (
                  <div>
                    <div style={{ fontSize: 11, fontWeight: 700, color: C.textSec, textTransform: 'uppercase', letterSpacing: 0.7, marginBottom: 8 }}>
                      ATS Keywords to Highlight
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {tailorData.keywordsToAdd.map(kw => (
                        <span
                          key={kw}
                          style={{
                            background: `${C.blue}18`,
                            color: C.blue,
                            border: `1px solid ${C.blue}35`,
                            borderRadius: 16,
                            padding: '4px 10px',
                            fontSize: 12,
                            fontWeight: 600,
                          }}
                        >
                          + {kw}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: C.textSec, textTransform: 'uppercase', letterSpacing: 0.7, marginBottom: 8 }}>
                    Tailored Resume Bullet Rewrites (click Copy)
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {tailorData.bulletRewrites.map((item, idx) => (
                      <div key={idx} style={{ background: C.surface2, border: `1px solid ${C.border}`, borderRadius: 10, padding: 12 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                          <span style={{ fontSize: 11, fontWeight: 700, color: C.violetLight }}>{item.focus}</span>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(item.bullet).catch(() => {});
                              setCopiedBulletIdx(idx);
                              setTimeout(() => setCopiedBulletIdx(null), 1800);
                            }}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              background: copiedBulletIdx === idx ? `${C.green}20` : C.surface,
                              border: `1px solid ${copiedBulletIdx === idx ? C.green : C.border}`,
                              color: copiedBulletIdx === idx ? C.green : C.textSec,
                              borderRadius: 6,
                              padding: '3px 8px',
                              fontSize: 11,
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            <Copy size={11} />
                            {copiedBulletIdx === idx ? 'Copied!' : 'Copy'}
                          </button>
                        </div>
                        <div style={{ fontSize: 13, color: C.text, lineHeight: 1.5 }}>{item.bullet}</div>
                      </div>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 10, paddingTop: 4 }}>
                  <a
                    href={tailorJob.applyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      flex: 1,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      textDecoration: 'none',
                      background: `linear-gradient(135deg, ${C.violet}, #6d28d9)`,
                      color: '#fff',
                      padding: '10px 18px',
                      borderRadius: 10,
                      fontSize: 14,
                      fontWeight: 700,
                    }}
                  >
                    Apply Now <ExternalLink size={14} />
                  </a>
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
