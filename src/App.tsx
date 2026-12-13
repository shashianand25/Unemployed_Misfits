import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AppProvider } from './store/useAppStore';
import AppLayout from './components/layout/AppLayout';

import LandingPage from './pages/LandingPage';
import OnboardingPage from './pages/OnboardingPage';
import AnalyseJobPage from './pages/AnalyseJobPage';
import SkillGapPage from './pages/SkillGapPage';
import ProjectRoadmapPage from './pages/ProjectRoadmapPage';
import ProjectWorkspacePage from './pages/ProjectWorkspacePage';
import PortfolioPage from './pages/PortfolioPage';
import ApplicationsPage from './pages/ApplicationsPage';
import InterviewPrepPage from './pages/InterviewPrepPage';
import AutoApplyPage from './pages/AutoApplyPage';
import SettingsPage from './pages/SettingsPage';

export default function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/onboarding" element={<OnboardingPage />} />
          <Route path="/dashboard" element={<AppLayout />}>
            <Route index element={<Navigate to="/dashboard/auto-apply" replace />} />
            <Route path="analyse" element={<AnalyseJobPage />} />
            <Route path="skill-gap" element={<SkillGapPage />} />
            <Route path="roadmap" element={<ProjectRoadmapPage />} />
            <Route path="workspace" element={<ProjectWorkspacePage />} />
            <Route path="portfolio" element={<PortfolioPage />} />
            <Route path="applications" element={<ApplicationsPage />} />
            <Route path="interview" element={<InterviewPrepPage />} />
            <Route path="auto-apply" element={<AutoApplyPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AppProvider>
  );
}
