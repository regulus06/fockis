/**
 * permission.enum.ts
 * -----------------------------------------------------------------------------
 * Canonical organization-level permissions.
 *
 * OWNER
 * -----------------------------------------------------------------------------
 * The permanent organization owner is Organization.createdByUserId.
 *
 * The owner always has full authority regardless of permissions stored on the
 * membership document.
 *
 * ADMINISTRATOR
 * -----------------------------------------------------------------------------
 * Administrators do NOT automatically receive all permissions.
 *
 * Their access is determined by the permissions assigned to their membership.
 * -----------------------------------------------------------------------------
 */

export enum ChurchPermission {
  /* --------------------------------------------------------------------------
     MEMBERS — READ
  -------------------------------------------------------------------------- */

  ViewMembers = 'view_members',

  /* --------------------------------------------------------------------------
     MEMBERS — WRITE
  -------------------------------------------------------------------------- */

  AddMember = 'add_member',
  UpdateMember = 'update_member',
  RemoveMember = 'remove_member',
  ApproveMember = 'approve_member',
  RejectMember = 'reject_member',

  /* --------------------------------------------------------------------------
     MEMBER PRIVATE INFORMATION
  -------------------------------------------------------------------------- */

  ViewPrivateMemberInfo = 'view_private_member_info',

  /* --------------------------------------------------------------------------
     ADMINISTRATORS / PERMISSIONS
  -------------------------------------------------------------------------- */

  ManageAdministrators = 'manage_administrators',
  ManagePermissions = 'manage_permissions',

  /* --------------------------------------------------------------------------
     ORGANIZATION
  -------------------------------------------------------------------------- */

  UpdateOrganization = 'update_organization',
  ManageSettings = 'manage_settings',

  /* --------------------------------------------------------------------------
     ORGANIZATION LIFECYCLE
  -------------------------------------------------------------------------- */

  ArchiveOrganization = 'archive_organization',
  DeleteOrganization = 'delete_organization',

  /* --------------------------------------------------------------------------
     BRANCHES
  -------------------------------------------------------------------------- */

  ViewBranches = 'view_branches',
  ManageBranches = 'manage_branches',

  /* --------------------------------------------------------------------------
     DEPARTMENTS
  -------------------------------------------------------------------------- */

  ViewDepartments = 'view_departments',
  ManageDepartments = 'manage_departments',

  /* --------------------------------------------------------------------------
     GROUPS
  -------------------------------------------------------------------------- */

  ViewGroups = 'view_groups',
  ManageGroups = 'manage_groups',

  /* --------------------------------------------------------------------------
     EVENTS
  -------------------------------------------------------------------------- */

  ViewEvents = 'view_events',
  ManageEvents = 'manage_events',

  /* --------------------------------------------------------------------------
     LEADERSHIP
  -------------------------------------------------------------------------- */

  ViewLeadership = 'view_leadership',
  ManageLeadership = 'manage_leadership',

  /* --------------------------------------------------------------------------
     LIVE
  -------------------------------------------------------------------------- */

  ViewLive = 'view_live',
  ManageLive = 'manage_live',

  /* --------------------------------------------------------------------------
     MEDIA
  -------------------------------------------------------------------------- */

  ViewMedia = 'view_media',
  ManageMedia = 'manage_media',

  /* --------------------------------------------------------------------------
     COMMUNICATION
  -------------------------------------------------------------------------- */

  ViewCommunication = 'view_communication',
  ManageCommunication = 'manage_communication',

  /* --------------------------------------------------------------------------
     ATTENDANCE
  -------------------------------------------------------------------------- */

  ViewAttendance = 'view_attendance',
  ManageAttendance = 'manage_attendance',

  /* --------------------------------------------------------------------------
     INVITATIONS & RECOGNITION
  -------------------------------------------------------------------------- */

  /** See invitation records, campaigns, leaderboards, rewards and reports. */
  ViewInvitations = 'view_invitations',
  /** Create invitation links / QR codes, verify attendance, correct or revoke records. */
  ManageInvitations = 'manage_invitations',
  /** Create, edit, publish, pause, end and archive campaigns; manage leaderboards. */
  ManageCampaigns = 'manage_campaigns',
  /** Create and edit rewards & distinctions. */
  ManageRewards = 'manage_rewards',
  /** Approve winners, award and mark rewards distributed. */
  ApproveRewards = 'approve_rewards',
  /** Export invitation reports (CSV / Excel). */
  ExportInvitations = 'export_invitations',
  /** Change the Invitations & Recognition settings. */
  ManageInvitationSettings = 'manage_invitation_settings',

  /* --------------------------------------------------------------------------
     SERVICES & SCHEDULES
  -------------------------------------------------------------------------- */

  /** See services, schedules, calendars and opening hours in the admin center. */
  ViewSchedules = 'view_schedules',
  /** Create services (as drafts). */
  CreateServices = 'create_services',
  /** Edit services and their details. */
  EditServices = 'edit_services',
  /** Publish, unpublish, pause and resume services. */
  PublishServices = 'publish_services',
  /** Change recurring schedules and individual occurrences (cancel, reschedule). */
  ManageRecurringSchedules = 'manage_recurring_schedules',
  /** Edit opening hours. */
  ManageOpeningHours = 'manage_opening_hours',
  /** Temporary closures and special opening hours. */
  ManageTemporaryClosures = 'manage_temporary_closures',
  /** See registrations of services and their participants. */
  ManageServiceRegistrations = 'manage_service_registrations',
  /** See the service history and annual statistics. */
  ViewServiceHistory = 'view_service_history',
  /** Export service reports (CSV / Excel / PDF). */
  ExportScheduleReports = 'export_schedule_reports',
  /** Change the Services & Schedules settings (public page section included). */
  ManageScheduleSettings = 'manage_schedule_settings',

  /* ---------------- Smart Check-in ---------------- */
  /** Open the Smart Check-in section: sessions, live attendance, reports. */
  ViewCheckin = 'view_checkin',
  /** Create, edit, regenerate, disable and revoke presentation screens. */
  ManageCheckinDisplays = 'manage_checkin_displays',
  /** Remote-control screens and open / close attendance for a session. */
  ControlCheckinDisplays = 'control_checkin_displays',
  /** Review attendance correction requests and suspicious check-ins. */
  ManageAttendanceCorrections = 'manage_attendance_corrections',
  /** Export attendance reports (CSV / PDF). */
  ExportAttendanceReports = 'export_attendance_reports',
  /** Change Smart Check-in settings (QR rotation, verification, notifications). */
  ManageCheckinSettings = 'manage_checkin_settings',
}