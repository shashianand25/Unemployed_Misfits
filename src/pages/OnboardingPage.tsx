import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileText, Sparkles, Sun, Moon, Upload, X } from 'lucide-react';
import { useAppStore, useAppDispatch } from '../store/useAppStore';
import { useThemeColors } from '../hooks/useThemeColors';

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

const STORAGE_KEYS = {
  profile: 'unemployed_misfits_resume_profile_v1',
  jobs: 'unemployed_misfits_matched_jobs_v1',
};

const ALL_SOURCES = ['ATS Boards', 'Internship Boards', 'Remote Boards', 'LinkedIn', 'Wellfound', 'Honeywell', 'Thales'];

export default function OnboardingPage() {
  const C = useThemeColors();
  const { theme } = useAppStore();
  const isLight = theme === 'light';
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [resumeText, setResumeText] = useState('');
  const [uploadedFile, setUploadedFile] = useState<{
    name: string;
    size: number;
    mimeType: string;
    base64: string;
  } | null>(null);
  const [dragOver, setDragOver] = useState(false);

  // Only job preference filters (no typing forms)
  const [jobType, setJobType] = useState<'auto' | 'internship' | 'full-time'>('auto');
  const [remoteOnly, setRemoteOnly] = useState(false);
  const [locationChip, setLocationChip] = useState<string>('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleFileSelected(file: File) {
    setError(null);
    if (file.size > 4 * 1024 * 1024) {
      setError('File is too large (max 4 MB).');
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
    reader.onerror = () => setError('Failed to read the selected file.');
    reader.readAsDataURL(file);
  }

  async function handleStart(e: React.FormEvent) {
    e.preventDefault();
    if (!resumeText.trim() && !uploadedFile) {
      setError('Upload your resume (PDF, DOCX, TXT) or paste your resume text to continue.');
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/jobs/auto-search-resume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resumeText: resumeText.trim(),
          fileBase64: uploadedFile?.base64 || '',
          mimeType: uploadedFile?.mimeType || '',
          filename: uploadedFile?.name || '',
          location: locationChip,
          remoteOnly,
          jobType,
          sources: ALL_SOURCES,
          sortBy: 'applicable',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || `Could not analyze resume (${res.status})`);
      }

      const profile = data.profile;
      const mappedJobs = (data.jobs || []).map((item: any) => ({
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
        status: 'new',
      }));

      try {
        localStorage.setItem(STORAGE_KEYS.profile, JSON.stringify(profile));
        localStorage.setItem(STORAGE_KEYS.jobs, JSON.stringify(mappedJobs));
      } catch {
        // ignore storage limits
      }

      dispatch({
        type: 'SET_USER',
        payload: {
          name: profile.candidateName || 'Candidate',
          educationLevel: profile.experienceLevel || 'Student',
          fieldOfStudy: profile.headline || '',
          careerGoal: profile.targetRoles?.[0] || 'Software Engineer',
          existingSkills: profile.skills || [],
          preferredRole: profile.targetRoles?.[0] || 'Software Engineer',
        },
      });
      dispatch({ type: 'SET_DEMO_MODE', payload: false });
      navigate('/dashboard/auto-apply');
    } catch (err: any) {
      setError(
        err?.message?.includes('Failed to fetch')
          ? 'Backend is not reachable on /api. Make sure the FastAPI server is running on port 8000.'
          : err?.message || 'Resume analysis failed.'
      );
    } finally {
      setIsLoading(false);
    }
  }

  const chipStyle = (active: boolean): React.CSSProperties => ({
    background: active ? C.violet : C.surface2,
    color: active ? '#fff' : C.textSec,
    border: `1px solid ${active ? C.violet : C.border}`,
    borderRadius: 20,
    padding: '7px 14px',
    fontSize: 13,
    fontWeight: 600,
    cursor: 'pointer',
    transition: 'all 0.15s',
  });

  return (
    <div style={{ background: C.bg, color: C.text, minHeight: '100vh', fontFamily: "'Inter', system-ui, sans-serif", display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '36px 24px' }}>
      {/* Top bar */}
      <div style={{ width: '100%', maxWidth: 680, display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 32 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 18, fontWeight: 700, cursor: 'pointer' }} onClick={() => navigate('/')}>
          <img src="/logo.jpg" alt="Unemployed Misfits" style={{ height: 32, width: 'auto', borderRadius: 6, objectFit: 'contain' }} />
          <span>Unemployed Misfits</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            onClick={() => dispatch({ type: 'SET_THEME', payload: isLight ? 'dark' : 'light' })}
            title={isLight ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
            style={{ width: 36, height: 36, borderRadius: 8, border: `1px solid ${C.border}`, background: C.surface2, color: C.text, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            {isLight ? <Moon size={16} /> : <Sun size={16} />}
          </button>
          <button
            onClick={() => navigate('/dashboard/auto-apply')}
            style={{ background: 'none', border: `1px solid ${C.border}`, color: C.textSec, padding: '8px 14px', borderRadius: 8, fontSize: 13, cursor: 'pointer', fontWeight: 600 }}
          >
            Go to Job Search →
          </button>
        </div>
      </div>

      {/* Main Card */}
      <form onSubmit={handleStart} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 20, padding: 34, width: '100%', maxWidth: 680, display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: `${C.violet}15`, color: C.violetLight, borderRadius: 20, padding: '4px 12px', fontSize: 12, fontWeight: 700, marginBottom: 12 }}>
            <Sparkles size={13} /> Zero forms — AI reads your resume automatically
          </div>
          <h1 style={{ fontSize: 28, fontWeight: 800, margin: 0, marginBottom: 6 }}>Drop your resume. Get matching jobs.</h1>
          <p style={{ color: C.textSec, margin: 0, fontSize: 14 }}>
            AI extracts your name, skills, projects, and education automatically — just pick what kind of roles you want.
          </p>
        </div>

        {/* Resume Upload / Sample */}
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
              <FileText size={15} color={C.violet} /> Resume (PDF, DOCX, TXT)
            </span>
            <button
              type="button"
              onClick={() => {
                setUploadedFile(null);
                setResumeText(SAMPLE_RESUME);
                setError(null);
              }}
              style={{ background: `${C.violet}15`, border: `1px solid ${C.violet}40`, color: C.violetLight, borderRadius: 8, padding: '5px 10px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
            >
              Load Sample Resume
            </button>
          </div>

          <div
            onDragOver={e => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={e => {
              e.preventDefault();
              setDragOver(false);
              const f = e.dataTransfer.files?.[0];
              if (f) handleFileSelected(f);
            }}
            onClick={() => fileInputRef.current?.click()}
            style={{
              border: `1.5px dashed ${dragOver ? C.violet : uploadedFile ? C.green : C.border}`,
              background: dragOver ? `${C.violet}10` : C.surface2,
              borderRadius: 12,
              padding: '16px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              marginBottom: 10,
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
              style={{ display: 'none' }}
              onChange={e => {
                const f = e.target.files?.[0];
                if (f) handleFileSelected(f);
              }}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Upload size={18} color={uploadedFile ? C.green : C.violet} />
              <div>
                <div style={{ fontSize: 13, fontWeight: 600 }}>
                  {uploadedFile ? uploadedFile.name : 'Click or drag & drop your resume PDF / DOCX / TXT'}
                </div>
                <div style={{ fontSize: 11, color: C.textSec }}>
                  {uploadedFile ? `${Math.max(1, Math.round(uploadedFile.size / 1024))} KB selected` : 'Max 4 MB — or paste resume text below'}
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
                style={{ background: 'none', border: 'none', color: C.textSec, cursor: 'pointer', padding: 4 }}
              >
                <X size={16} />
              </button>
            )}
          </div>

          <textarea
            value={resumeText}
            onChange={e => setResumeText(e.target.value)}
            placeholder="Or paste your resume text here..."
            rows={4}
            style={{
              width: '100%',
              background: C.surface2,
              border: `1px solid ${C.border}`,
              borderRadius: 10,
              padding: 12,
              color: C.text,
              fontSize: 13,
              lineHeight: 1.5,
              fontFamily: 'inherit',
              resize: 'vertical',
              outline: 'none',
              boxSizing: 'border-box',
            }}
          />
        </div>

        {/* Click-only Job Preferences (no typing) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, background: C.surface2, border: `1px solid ${C.border}`, borderRadius: 12, padding: 16 }}>
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: C.textSec, marginBottom: 8 }}>What roles are you looking for?</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {(
                [
                  ['auto', '✨ Auto (From Resume)'],
                  ['internship', '🎓 Internships'],
                  ['full-time', '💼 Full-Time'],
                ] as const
              ).map(([val, label]) => (
                <button type="button" key={val} onClick={() => setJobType(val)} style={chipStyle(jobType === val)}>
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontSize: 12, fontWeight: 700, color: C.textSec, marginBottom: 8 }}>Work Mode</div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" onClick={() => setRemoteOnly(false)} style={chipStyle(!remoteOnly)}>
                  Any Mode
                </button>
                <button type="button" onClick={() => setRemoteOnly(true)} style={chipStyle(remoteOnly)}>
                  🌐 Remote Only
                </button>
              </div>
            </div>

            <div>
              <div style={{ fontSize: 12, fontWeight: 700, color: C.textSec, marginBottom: 8 }}>Preferred Region</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {[
                  ['', 'Anywhere'],
                  ['India', 'India'],
                  ['United States', 'United States'],
                  ['Europe', 'Europe'],
                ].map(([val, label]) => (
                  <button type="button" key={label} onClick={() => setLocationChip(val)} style={chipStyle(locationChip === val)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {error && (
          <div style={{ fontSize: 13, color: C.red, background: `${C.red}15`, border: `1px solid ${C.red}40`, borderRadius: 10, padding: '10px 14px' }}>
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={isLoading}
          style={{
            background: `linear-gradient(135deg, ${C.violet}, #6d28d9)`,
            border: 'none',
            color: '#fff',
            padding: '14px 24px',
            borderRadius: 12,
            fontSize: 15,
            fontWeight: 700,
            cursor: isLoading ? 'wait' : 'pointer',
            opacity: isLoading ? 0.75 : 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
          }}
        >
          <Sparkles size={17} />
          {isLoading ? 'Reading Resume & Finding Live Jobs…' : 'Analyze Resume & Find Matching Jobs →'}
        </button>
      </form>
    </div>
  );
}
