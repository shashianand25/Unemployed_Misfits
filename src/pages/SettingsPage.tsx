import React, { useState } from 'react';
import { useAppStore, useAppDispatch } from '../store/useAppStore';
import { useThemeColors } from '../hooks/useThemeColors';
import { DEMO_USER, DEMO_ANALYSIS } from '../data/demoData';
import { Sun, Moon, RotateCcw, User, Bell, Palette, Shield } from 'lucide-react';

export default function SettingsPage() {
  const C = useThemeColors();
  const { user, theme, isDemoMode } = useAppStore();
  const dispatch = useAppDispatch();
  const isLight = theme === 'light';

  const [nameInput, setNameInput] = useState(user?.name || 'Alex Morgan');
  const [roleInput, setRoleInput] = useState(user?.preferredRole || 'Backend Engineering Intern');
  const [savedNotice, setSavedNotice] = useState(false);

  const handleSaveProfile = () => {
    if (user) {
      dispatch({
        type: 'SET_USER',
        payload: {
          ...user,
          name: nameInput,
          preferredRole: roleInput,
        },
      });
    } else {
      dispatch({
        type: 'SET_USER',
        payload: {
          ...DEMO_USER,
          name: nameInput,
          preferredRole: roleInput,
        },
      });
    }
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
  };

  const handleReset = () => {
    dispatch({ type: 'RESET_DEMO' });
  };

  const handleReloadDemo = () => {
    dispatch({ type: 'SET_USER', payload: DEMO_USER });
    dispatch({ type: 'SET_DEMO_MODE', payload: true });
    dispatch({ type: 'SET_JOB_ANALYSIS', payload: DEMO_ANALYSIS });
  };

  const cardStyle: React.CSSProperties = {
    background: C.surface,
    border: `1px solid ${C.border}`,
    borderRadius: 16,
    padding: 24,
    marginBottom: 24,
  };

  return (
    <div style={{ fontFamily: "'Inter', system-ui, sans-serif", maxWidth: 840, margin: '0 auto' }}>
      <div style={{ marginBottom: 32 }}>
        <h1 style={{ fontSize: 32, fontWeight: 800, color: C.text, marginBottom: 8 }}>Settings</h1>
        <p style={{ color: C.textSec, fontSize: 16 }}>Manage your preferences, appearance, and demo profile.</p>
      </div>

      {savedNotice && (
        <div style={{ background: 'rgba(16,185,129,0.12)', border: `1px solid ${C.green}40`, borderRadius: 10, padding: '12px 16px', marginBottom: 24, color: C.green, fontSize: 14, fontWeight: 600 }}>
          ✓ Profile settings updated successfully!
        </div>
      )}

      {/* APPEARANCE SECTION */}
      <div style={cardStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20 }}>
          <Palette size={20} color={C.violet} />
          <h2 style={{ fontSize: 18, fontWeight: 700, margin: 0, color: C.text }}>Appearance & Theme</h2>
        </div>
        <p style={{ color: C.textSec, fontSize: 14, marginBottom: 20 }}>
          Choose your visual preference across the entire application.
        </p>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          {/* Dark Mode Card */}
          <div
            onClick={() => dispatch({ type: 'SET_THEME', payload: 'dark' })}
            style={{
              background: '#0a0a0f',
              border: `2px solid ${!isLight ? C.violet : '#2a2a3e'}`,
              borderRadius: 12,
              padding: 20,
              cursor: 'pointer',
              transition: 'all 0.2s',
              boxShadow: !isLight ? '0 0 16px rgba(124,58,237,0.3)' : 'none',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#f0f0ff', fontWeight: 700, fontSize: 15 }}>
                <Moon size={18} /> Dark Theme
              </div>
              {!isLight && (
                <span style={{ background: C.violet, color: '#fff', borderRadius: 20, padding: '2px 8px', fontSize: 11, fontWeight: 700 }}>
                  Active
                </span>
              )}
            </div>
            <p style={{ color: '#8888aa', fontSize: 12, margin: 0 }}>
              Deep navy and electric violet tones designed for low-light focus.
            </p>
          </div>

          {/* Light Mode Card */}
          <div
            onClick={() => dispatch({ type: 'SET_THEME', payload: 'light' })}
            style={{
              background: '#ffffff',
              border: `2px solid ${isLight ? C.violet : '#d8dce8'}`,
              borderRadius: 12,
              padding: 20,
              cursor: 'pointer',
              transition: 'all 0.2s',
              boxShadow: isLight ? '0 0 16px rgba(124,58,237,0.2)' : 'none',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#0f0f1a', fontWeight: 700, fontSize: 15 }}>
                <Sun size={18} color="#f59e0b" /> Light Theme
              </div>
              {isLight && (
                <span style={{ background: C.violet, color: '#fff', borderRadius: 20, padding: '2px 8px', fontSize: 11, fontWeight: 700 }}>
                  Active
                </span>
              )}
            </div>
            <p style={{ color: '#5a5a7a', fontSize: 12, margin: 0 }}>
              Crisp white surfaces with balanced contrast for bright environments.
            </p>
          </div>
        </div>
      </div>

      {/* PROFILE SECTION */}
      <div style={cardStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20 }}>
          <User size={20} color={C.violet} />
          <h2 style={{ fontSize: 18, fontWeight: 700, margin: 0, color: C.text }}>Candidate Profile</h2>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div>
            <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: C.textSec, marginBottom: 8 }}>
              Display Name
            </label>
            <input
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              style={{
                width: '100%',
                background: C.surface2,
                border: `1px solid ${C.border}`,
                borderRadius: 8,
                padding: '10px 14px',
                color: C.text,
                fontSize: 14,
                outline: 'none',
                boxSizing: 'border-box',
              }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: C.textSec, marginBottom: 8 }}>
              Target Role
            </label>
            <input
              value={roleInput}
              onChange={(e) => setRoleInput(e.target.value)}
              style={{
                width: '100%',
                background: C.surface2,
                border: `1px solid ${C.border}`,
                borderRadius: 8,
                padding: '10px 14px',
                color: C.text,
                fontSize: 14,
                outline: 'none',
                boxSizing: 'border-box',
              }}
            />
          </div>

          <div>
            <button
              onClick={handleSaveProfile}
              style={{
                background: `linear-gradient(135deg, ${C.violet}, #6d28d9)`,
                border: 'none',
                color: 'white',
                padding: '10px 20px',
                borderRadius: 8,
                fontSize: 14,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Save Profile Changes
            </button>
          </div>
        </div>
      </div>

      {/* DEMO DATA MANAGEMENT */}
      <div style={cardStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20 }}>
          <RotateCcw size={20} color={C.violet} />
          <h2 style={{ fontSize: 18, fontWeight: 700, margin: 0, color: C.text }}>Demo & State Management</h2>
        </div>
        <p style={{ color: C.textSec, fontSize: 14, marginBottom: 20 }}>
          Control sample candidate data for your hackathon presentation.
        </p>

        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
          <button
            onClick={handleReloadDemo}
            style={{
              background: C.surface2,
              border: `1px solid ${C.border}`,
              color: C.text,
              padding: '10px 18px',
              borderRadius: 8,
              fontSize: 14,
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            🎯 Reload Demo Data (Alex Morgan)
          </button>

          <button
            onClick={handleReset}
            style={{
              background: 'rgba(239,68,68,0.12)',
              border: '1px solid rgba(239,68,68,0.3)',
              color: '#ef4444',
              padding: '10px 18px',
              borderRadius: 8,
              fontSize: 14,
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            🗑️ Clear / Reset All Local Data
          </button>
        </div>
      </div>

      {/* ABOUT / HACKATHON INFO */}
      <div style={{ ...cardStyle, background: 'rgba(124,58,237,0.04)', borderColor: 'rgba(124,58,237,0.2)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
          <Shield size={20} color={C.violet} />
          <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0, color: C.text }}>wHACKiest 2026 — UnlockED Track</h2>
        </div>
        <p style={{ color: C.textSec, fontSize: 13, lineHeight: 1.6, margin: 0 }}>
          <strong>Unemployed Misfits</strong> is an AI-powered career agent prototype bridging the gap between higher education and tech employment through verifiable project evidence, automated skill gap roadmaps, and intelligent application tracking.
        </p>
      </div>
    </div>
  );
}
