import { Suspense, lazy } from "react";
import { useLocation, Routes, Route, Navigate } from "react-router-dom";
import { useAuth } from "./auth/AuthContext";
import Landing from "./pages/Landing";
import SchoolDirectory from "./pages/SchoolDirectory";
import SchoolProfile from "./pages/SchoolProfile";
import PublicApplyPage from "./pages/PublicApplyPage";
import PublicLmsPage from "./pages/PublicLmsPage";
import LegalPage from "./pages/LegalPage";
import ConsentPage from "./pages/ConsentPage";
import Login from "./pages/Login";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import RegisterSchool from "./pages/RegisterSchool";
import RegisterParent from "./pages/RegisterParent";
import OnboardingWizard from "./pages/OnboardingWizard";
import InstitutionSetup from "./pages/InstitutionSetup";
import Workforce from "./pages/Workforce";
import People from "./pages/People";
import AcceptInvitation from "./pages/AcceptInvitation";
import Dashboard from "./pages/Dashboard";
import Students from "./pages/Students";
import Attendance from "./pages/Attendance";
import Fees from "./pages/Fees";
import Payments, { Receipt } from "./pages/Payments";
import Settings from "./pages/Settings";
import Org from "./pages/Org";
import Academics from "./pages/Academics";
import Operations from "./pages/Operations";
import Finance from "./pages/Finance";
import { ParentOverview, ParentChildren, ParentAttendance, ParentReports, ParentHomework, ParentTimetable, ParentFees, ParentReceipts } from "./pages/Parent";
import { TeacherOverview, TeacherClasses, TeacherStudents, TeacherRegister, TeacherAssignments, TeacherTimetable } from "./pages/Teacher";
import Announcements from "./pages/Announcements";
import Profile from "./pages/Profile";
import StudentPortal from "./pages/StudentPortal";
import Analytics from "./pages/Analytics";
import LMS from "./pages/LMS";
import Grading from "./pages/Grading";
import ReportCard from "./pages/ReportCard";
import MFA from "./pages/MFA";
import Support from "./pages/Support";
import Appeal from "./pages/Appeal";
import Contact, { VisitorTicket } from "./pages/Contact";
import Communications from "./pages/Communications";
import RequestParentAccess from "./pages/RequestParentAccess";
import { getTenantSlug } from "./lib/api";
import { signInPath } from "./lib/nextPath";
import AppShell from "./components/layout/AppShell";

const CommandApp = lazy(() => import("./command/CommandApp"));

function PrivateRoute({ children }: { children: React.ReactElement }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <div className="p-8 text-center text-text-muted">Loading…</div>;
  if (!user) return <Navigate to={signInPath(getTenantSlug(), location.pathname + location.search)} replace />;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/schools" element={<SchoolDirectory />} />
      <Route path="/schools/:slug" element={<SchoolProfile />} />
      <Route path="/schools/:slug/login" element={<Login />} />
      <Route path="/schools/:slug/request-access" element={<RequestParentAccess />} />
      <Route path="/schools/:slug/apply" element={<PublicApplyPage />} />
      <Route path="/schools/:slug/lms" element={<PublicLmsPage />} />
      <Route path="/legal/:docId" element={<LegalPage />} />
      <Route path="/consent/:token" element={<ConsentPage />} />
      <Route path="/login" element={<Login />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/appeal" element={<Appeal />} />
      <Route path="/contact" element={<Contact />} />
      <Route path="/contact/ticket" element={<VisitorTicket />} />
      <Route path="/register" element={<RegisterSchool />} />
      <Route path="/register/parent" element={<RegisterParent />} />
      <Route path="/accept-invitation" element={<AcceptInvitation />} />
      <Route element={<PrivateRoute><AppShell /></PrivateRoute>}>
        <Route path="/home" element={null} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/students" element={<Students />} />
        <Route path="/attendance" element={<Attendance />} />
        <Route path="/fees" element={<Fees />} />
        <Route path="/payments" element={<Payments />} />
        <Route path="/payments/receipts/:id" element={<Receipt />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/org" element={<Org />} />
        <Route path="/onboarding" element={<OnboardingWizard />} />
        <Route path="/institution-setup" element={<InstitutionSetup />} />
        <Route path="/institution" element={<InstitutionSetup />} />
        <Route path="/workforce" element={<Workforce />} />
        <Route path="/people" element={<People />} />
        <Route path="/academics" element={<Academics />} />
        <Route path="/operations" element={<Operations />} />
        <Route path="/finance" element={<Finance />} />
        <Route path="/parent" element={<ParentOverview />} />
        <Route path="/parent/children" element={<ParentChildren />} />
        <Route path="/parent/attendance" element={<ParentAttendance />} />
        <Route path="/parent/reports" element={<ParentReports />} />
        <Route path="/parent/homework" element={<ParentHomework />} />
        <Route path="/parent/timetable" element={<ParentTimetable />} />
        <Route path="/parent/fees" element={<ParentFees />} />
        <Route path="/parent/receipts" element={<ParentReceipts />} />
        <Route path="/parent/receipts/:id" element={<Receipt family />} />
        <Route path="/parent/reports/:id" element={<ReportCard family />} />
        <Route path="/teacher" element={<TeacherOverview />} />
        <Route path="/teacher/classes" element={<TeacherClasses />} />
        <Route path="/teacher/students" element={<TeacherStudents />} />
        <Route path="/teacher/attendance" element={<TeacherRegister />} />
        <Route path="/teacher/assignments" element={<TeacherAssignments />} />
        <Route path="/teacher/timetable" element={<TeacherTimetable />} />
        <Route path="/teacher/assessments" element={<Grading teacher />} />
        <Route path="/announcements" element={<Announcements />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/student" element={<StudentPortal />} />
        <Route path="/analytics" element={<Analytics />} />
        <Route path="/lms" element={<LMS />} />
        <Route path="/grading" element={<Grading />} />
        <Route path="/report-card/:id" element={<ReportCard />} />
        <Route path="/mfa" element={<MFA />} />
        <Route path="/support" element={<Support />} />
        <Route path="/communications" element={<Communications />} />
      </Route>
      {/* Loaded only when opened. The server checks the page and every request behind it. */}
      <Route path="/command/*" element={<Suspense fallback={<div className="p-8 text-center text-text-muted">Loading…</div>}><CommandApp /></Suspense>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
