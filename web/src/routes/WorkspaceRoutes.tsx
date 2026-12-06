import { Route } from "react-router-dom";

import WorkspaceLayout from "../features/workspace/WorkspaceLayout";
import NewMeetingPage from "../features/workspace/pages/NewMeetingPage";
import TemplatesPage from "../features/workspace/pages/TemplatesPage";
import { MeetingDetailPage, MeetingsListPage } from "../features/workspace/pages/MeetingsPages";
import { CalendarPage, ContactDetailPage, ContactsPage, DocumentsPage, EmailDetailPage, EmailsPage, NotesPage, OverviewPage, RecipientPage, RemindersPage, TasksPage } from "../features/workspace/pages/WorkspacePages";
import { ListsPage, NotificationsPage, PreferencesPage, PrivacyPage, SignaturePage, SubscriptionUsagePage } from "../features/workspace/pages/SettingsPages";

/**
 * Personal Workspace (/workspace/*): full-screen pages with their own navy
 * sidebar. The layout sends signed-out visitors to /login?returnTo=…; the
 * API checks every request. /workspace/r/:token is the public page for
 * links inside emails (stop emails, request a new time, decline).
 */
export function WorkspaceRoutes() {
  return (
    <>
      <Route path="/workspace/r/:token" element={<RecipientPage />} />
      <Route path="/workspace" element={<WorkspaceLayout />}>
        <Route index element={<OverviewPage />} />
        <Route path="notes" element={<NotesPage />} />
        <Route path="meetings" element={<MeetingsListPage />} />
        <Route path="meetings/new" element={<NewMeetingPage />} />
        <Route path="meetings/:id" element={<MeetingDetailPage />} />
        <Route path="tasks" element={<TasksPage />} />
        <Route path="calendar" element={<CalendarPage />} />
        <Route path="reminders" element={<RemindersPage />} />
        <Route path="emails" element={<EmailsPage />} />
        <Route path="emails/history" element={<EmailsPage history />} />
        <Route path="emails/:id" element={<EmailDetailPage />} />
        <Route path="contacts" element={<ContactsPage />} />
        <Route path="contacts/:id" element={<ContactDetailPage />} />
        <Route path="documents" element={<DocumentsPage />} />
        <Route path="archive" element={<MeetingsListPage archived />} />
        <Route path="settings/email-templates" element={<TemplatesPage />} />
        <Route path="settings/signature" element={<SignaturePage />} />
        <Route path="settings/notifications" element={<NotificationsPage />} />
        <Route path="settings/preferences" element={<PreferencesPage />} />
        <Route path="settings/lists" element={<ListsPage />} />
        <Route path="settings/privacy" element={<PrivacyPage />} />
        <Route path="settings/subscription" element={<SubscriptionUsagePage />} />
      </Route>
    </>
  );
}

export default WorkspaceRoutes;
