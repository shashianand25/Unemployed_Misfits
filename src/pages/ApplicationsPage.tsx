import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ExternalLink, Trash2 } from 'lucide-react';
import { useThemeColors } from '../hooks/useThemeColors';
import { useAppStore, useAppDispatch } from '../store/useAppStore';
import { DEMO_APPLICATIONS } from '../data/demoData';
import type { ApplicationStatus, TrackedApplication } from '../types';

const STATUS_OPTIONS: ApplicationStatus[] = ['interested', 'preparing', 'applied', 'interview', 'completed'];
const STATUS_COLORS: Record<ApplicationStatus, { bg: string; color: string; label: string }> = {
  interested: { bg: 'rgba(139,92,246,0.15)', color: '#a78bfa', label: 'Interested' },
  preparing: { bg: 'rgba(59,130,246,0.15)', color: '#3b82f6', label: 'Preparing' },
  applied: { bg: 'rgba(245,158,11,0.15)', color: '#f59e0b', label: 'Applied' },
  interview: { bg: 'rgba(16,185,129,0.15)', color: '#10b981', label: 'Interview' },
  completed: { bg: 'rgba(107,114,128,0.15)', color: '#9ca3af', label: 'Completed' },
};

export default function ApplicationsPage() {
  const C = useThemeColors();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const { applicationStatuses, trackedJobs, isDemoMode } = useAppStore();

  const hasLiveTracked = trackedJobs.length > 0;
  const applications: TrackedApplication[] = hasLiveTracked
    ? trackedJobs
    : isDemoMode
    ? DEMO_APPLICATIONS
    : [];

  const getStatus = (item: TrackedApplication): ApplicationStatus =>
    applicationStatuses[item.id] || item.status || 'interested';

  const setStatus = (id: string, status: ApplicationStatus) =>
    dispatch({ type: 'SET_APPLICATION_STATUS', payload: { id, status } });

  const totalApps = applications.length;
  const statusCounts = STATUS_OPTIONS.reduce((acc, s) => {
    acc[s] = applications.filter(a => getStatus(a) === s).length;
    return acc;
  }, {} as Record<string, number>);

  return (
    <div style={{ fontFamily: "'Inter', system-ui, sans-serif" }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 16, marginBottom: 28 }}>
        <div>
          <h1 style={{ fontSize: 32, fontWeight: 800, color: C.text, marginBottom: 8, marginTop: 0 }}>My Applications</h1>
          <p style={{ color: C.textSec, fontSize: 16, margin: 0 }}>
            {hasLiveTracked
              ? 'Live jobs & internships synced from AI Job Search.'
              : 'Track your job applications and monitor your progress.'}
          </p>
        </div>
        <button
          onClick={() => navigate('/dashboard/auto-apply')}
          style={{
            background: `linear-gradient(135deg, ${C.violet}, #6d28d9)`,
            border: 'none',
            color: '#fff',
            padding: '10px 18px',
            borderRadius: 10,
            fontSize: 13,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          ⚡ Find More Jobs with AI
        </button>
      </div>

      {/* Stats bar */}
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 28 }}>
        <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: '12px 20px', textAlign: 'center' }}>
          <div style={{ fontSize: 24, fontWeight: 800 }}>{totalApps}</div>
          <div style={{ fontSize: 12, color: C.textSec }}>Total</div>
        </div>
        {STATUS_OPTIONS.map(s => (
          <div key={s} style={{ background: STATUS_COLORS[s].bg, border: `1px solid ${STATUS_COLORS[s].color}30`, borderRadius: 10, padding: '12px 20px', textAlign: 'center' }}>
            <div style={{ fontSize: 24, fontWeight: 800, color: STATUS_COLORS[s].color }}>{statusCounts[s]}</div>
            <div style={{ fontSize: 12, color: C.textSec }}>{STATUS_COLORS[s].label}</div>
          </div>
        ))}
      </div>

      {!hasLiveTracked && isDemoMode && (
        <div style={{ background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.2)', borderRadius: 10, padding: 14, marginBottom: 24, fontSize: 13, color: C.orange }}>
          ⚠️ Showing sample demo opportunities. Save or mark jobs as Applied in <strong>AI Job Search</strong> to sync real applications here.
        </div>
      )}

      {applications.length === 0 ? (
        <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 16, padding: '48px 24px', textAlign: 'center' }}>
          <div style={{ fontSize: 36, marginBottom: 10 }}>📋</div>
          <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>No tracked applications yet</div>
          <div style={{ fontSize: 14, color: C.textSec, maxWidth: 480, margin: '0 auto 20px' }}>
            Search jobs with your resume in AI Job Search and click <strong>Save</strong> or <strong>Mark Applied</strong> — they will appear here automatically.
          </div>
          <button
            onClick={() => navigate('/dashboard/auto-apply')}
            style={{
              background: `linear-gradient(135deg, ${C.violet}, #6d28d9)`,
              border: 'none',
              color: '#fff',
              padding: '12px 22px',
              borderRadius: 10,
              fontSize: 14,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Go to AI Job Search →
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {applications.map(app => {
            const status = getStatus(app);
            return (
              <div key={app.id} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 16, padding: 24 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 16, marginBottom: 16 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
                      <span style={{ fontSize: 18, fontWeight: 700 }}>{app.company}</span>
                      {app.jobType && (
                        <span style={{ background: `${C.blue}18`, color: C.blue, borderRadius: 20, padding: '2px 9px', fontSize: 11, fontWeight: 700 }}>
                          {app.jobType}
                        </span>
                      )}
                      {app.source && (
                        <span style={{ background: C.surface2, color: C.textSec, border: `1px solid ${C.border}`, borderRadius: 20, padding: '2px 8px', fontSize: 11 }}>
                          {app.source}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 15, color: C.textSec, marginBottom: 8 }}>
                      {app.jobTitle}{app.location ? ` · ${app.location}` : ''}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {app.requiredSkills.slice(0, 6).map(skill => (
                        <span key={skill} style={{ background: C.surface2, border: `1px solid ${C.border}`, borderRadius: 20, padding: '3px 10px', fontSize: 12, color: C.textSec }}>{skill}</span>
                      ))}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: 28, fontWeight: 800, color: app.matchScore >= 75 ? C.green : app.matchScore >= 55 ? C.orange : '#ef4444', marginBottom: 2 }}>
                        {app.matchScore}%
                      </div>
                      <div style={{ fontSize: 12, color: C.textSec }}>match score</div>
                    </div>
                    {hasLiveTracked && (
                      <button
                        type="button"
                        onClick={() => dispatch({ type: 'REMOVE_TRACKED_JOB', payload: app.id })}
                        title="Remove from tracked applications"
                        style={{
                          background: C.surface2,
                          border: `1px solid ${C.border}`,
                          color: C.textSec,
                          borderRadius: 8,
                          padding: 8,
                          cursor: 'pointer',
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </div>

                <div style={{ marginBottom: 18 }}>
                  <div style={{ background: C.border, borderRadius: 4, height: 6, overflow: 'hidden' }}>
                    <div style={{ width: `${app.matchScore}%`, height: '100%', background: `linear-gradient(90deg, ${C.violet}, ${C.blue})`, borderRadius: 4 }} />
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
                  <div>
                    <div style={{ fontSize: 12, color: C.textSec, fontWeight: 600, marginBottom: 10 }}>Application Status</div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {STATUS_OPTIONS.map(s => {
                        const col = STATUS_COLORS[s];
                        const active = status === s;
                        return (
                          <button key={s} onClick={() => setStatus(app.id, s)}
                            style={{ background: active ? col.bg : 'transparent', border: `1px solid ${active ? col.color : C.border}`, color: active ? col.color : C.textSec, padding: '6px 14px', borderRadius: 20, fontSize: 13, fontWeight: active ? 600 : 400, cursor: 'pointer', transition: 'all 0.2s' }}>
                            {col.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {app.applyUrl && (
                    <a
                      href={app.applyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        textDecoration: 'none',
                        background: `${C.violet}20`,
                        border: `1px solid ${C.violet}45`,
                        color: C.violetLight,
                        padding: '8px 14px',
                        borderRadius: 8,
                        fontSize: 13,
                        fontWeight: 700,
                      }}
                    >
                      Open Posting <ExternalLink size={13} />
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
