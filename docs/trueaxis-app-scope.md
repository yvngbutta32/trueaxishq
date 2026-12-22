# TrueAxis HQ — Full App Scope

All-in-one operations platform for independent home-service businesses: booking, scheduling, dispatch, quoting, invoicing, client portal, proposals, intake forms, automations, reporting. Stack: React 19 + Vite + tRPC client (frontend); Express + tRPC + Drizzle ORM + MySQL (backend); Stripe, Google Calendar, SMTP/Twilio optional.

## Server modules (server/*.ts) and their purpose

- `accountingExport.ts` — QuickBooks-format CSV builders (invoices, payments, monthly summary) and accounting summary.
- `automationEngine.ts` — `processDueAutomations()`: runs due automation rules (send_email, create_followup, notify_owner) by trigger.
- `automationPreview.ts` — `parseAutomationPreviewActions`, `buildAutomationPreview`: preview automation actions before save.
- `avatarUpload.ts` — avatar upload router.
- `backgroundJobs.ts` — `startBackgroundJobs` / `stopBackgroundJobs`: hourly in-process scheduler (15 jobs: overdue detection, recurring invoices, follow-up reminders, follow-up rules, monthly report, booking reminders, post-session check-ins, automations, calendar sync, review requests, scheduled campaigns, recurring service visits, webhook delivery retry, Stripe event recovery, daily digest).
- `campaignSender.ts` — `resolveCampaignAudience`, `renderCampaignBody`, `executeCampaignSend`, `runScheduledCampaigns`: marketing email/SMS campaigns.
- `checkoutSessionLock.ts` — pending checkout marker helpers for invoice checkout locking.
- `clientCsvExport.ts` — `buildClientCsv`: client CSV export.
- `clientExperiencePreflight.ts` — `buildClientExperiencePreflight`: client-facing experience readiness checks.
- `csvImport.ts` — CSV parsing, source detection, field mapping, row extraction/validation for clients/services import.
- `dashboardBundle.ts` — `readDashboardBundle`: dashboard bundle reader.
- `db.ts` — `getDb`, `resetDbConnection`, user/client/invoice/booking CRUD helpers.
- `deviceInfo.ts` — device info helpers.
- `digestHandler.ts` — `runDailyDigest`, `dailyDigestHandler`: morning owner digest (bookings, overdue invoices, follow-ups).
- `documentUpload.ts` — document upload handler.
- `googleCalendarSync.ts` — Google Calendar sync.
- `googleOAuthState.ts` — Google OAuth state helpers.
- `icalExport.ts` — ICS feed export.
- `integrationDeliveryHealth.ts` — integration delivery health checks.
- `invoicePaymentPlan.ts` — installment plan helpers.
- `invoicePayments.ts` — invoice payment ledger (record, summarize, days past due).
- `invoicePdf.ts` — invoice PDF generation.
- `jobCostCsvExport.ts` — job cost CSV export.
- `localStorageRouter.ts` — local storage router.
- `logger.ts` — logger.
- `passwordPolicy.ts` — password policy.
- `paymentReturnOrigin.ts` — payment return origin helpers.
- `photoUpload.ts` / `photoUploadSecurity.ts` — photo upload + security.
- `products.ts` — product helpers.
- `publicApi.ts` — public API (QR asset service requests, etc.).
- `pulseEngine.ts` — client pulse engine.
- `recurringInvoiceDeliveryOutcome.ts` — recurring invoice delivery outcome.
- `recurringServiceVisitGenerator.ts` — `generateNextServiceVisit`, `runRecurringServiceVisitGeneration`.
- `routers.ts` — main tRPC appRouter (all domain routers).
- `scheduleSuggestions.ts` — schedule suggestion helpers.
- `security.ts` — CSRF origin guard, rate limiting, security headers, security events.
- `storage.ts` — `storagePut`, `readStoredFile`, file storage.
- `stripeWebhook.ts` — `handleStripeWebhook`, `processDueStripeEvents`, `processEvent`.
- `totp.ts` — TOTP 2FA helpers.
- `utils.ts` — `withTimeout`, `sleep`, `truncate`, `safeErrorMessage`.
- `voiceApi.ts` — voice API router (Twilio webhooks).
- `workflowWebhookDelivery.ts` — `deliverWorkflowWebhookEvent`, `processDueWorkflowWebhookDeliveries`, signing secret helpers.

## Server core (server/_core)

- `asyncRoute.ts` — async route wrapper.
- `checkoutMethods.ts` — Stripe checkout method fallback.
- `connectionCheck.ts` — SMTP/Stripe error classification, timeout.
- `context.ts` — `createContext`: tRPC context.
- `cookies.ts` — session cookie options.
- `customerTwilio.ts` — customer Twilio credentials (managed business lines).
- `email.ts` — `sendEmail`, email templates (forgot password, invoice, booking, follow-up, testimonial).
- `entitlements.ts` — plan tier/feature gating.
- `env.ts` — `ENV` config.
- `geocode.ts` — Nominatim geocoding.
- `llm.ts` — `invokeLLM`: AI calls.
- `metrics.ts` — ops metrics.
- `notification.ts` — `notifyOwner`, `createInAppNotification`.
- `push.ts` — `sendPushToUser`, VAPID keys.
- `reviewRequests.ts` — review request sending + cooldown.
- `sms.ts` — `sendSms`, phone normalization.
- `smsLogin.ts` — SMS login code helpers.
- `smsMeter.ts` — `sendMeteredSms`, allowance/overage logic.
- `stripeConnect.ts` — Stripe Connect account helpers.
- `systemRouter.ts` — system router.
- `trpc.ts` — router/procedure definitions (public, protected, staff, admin, owner).
- `vite.ts` — Vite dev/static serving.
- `voiceAgent.ts` — voice agent languages/phrases.
- `voiceLines.ts` — voice line management (buy/release).
- `voiceTwiML.ts` — TwiML builders.
- `workspaceExport.ts` — workspace export (redaction).

## tRPC routers (server/routers.ts) and purpose

- `admin` — admin tools (users, metrics).
- `agency` — agency sub-accounts.
- `ai` — AI features (LLM).
- `analytics` — analytics/reporting.
- `apiKeys` — API key management.
- `assetInspectionResponses` / `assetInspectionTemplates` — asset inspection templates and responses.
- `auditLog` — audit log.
- `auth` — auth (login, register, logout, password reset).
- `automations` — automation rules CRUD + triggers.
- `billing` — SaaS billing (Stripe subscriptions).
- `booking` / `bookingManage` / `bookings` — public booking, booking management, bookings list.
- `calendarFeed` — ICS calendar feed.
- `campaigns` — marketing campaigns (email/SMS).
- `clients` — client CRUD, CSV export/import.
- `contact` — contact form.
- `contractTemplates` / `contracts` — contracts and proposals.
- `csvImport` — CSV import.
- `customerAssets` — customer assets (equipment).
- `dashboard` — dashboard data bundle.
- `dispatch` — dispatch board (job assignment, capacity).
- `documents` — client documents.
- `emailTemplates` — email templates.
- `expenses` — expenses.
- `followUpRules` / `followUps` — follow-ups and rules.
- `goals` — revenue goals.
- `googleCal` — Google Calendar integration.
- `inbox` — unified inbox.
- `integrations` — integration hub (Stripe Connect, Google, Twilio, etc.).
- `intake` — intake forms and responses.
- `inventory` — inventory items/locations/movements/POs.
- `invoices` — invoices, payments, installments.
- `jobs` — jobs, tasks, activities, phases, photos, subcontractors.
- `leads` — leads.
- `migration` — data migration wizard.
- `notifications` — in-app notifications.
- `onboarding` — onboarding/demo data.
- `ops` — ops metrics.
- `photos` — job photos.
- `portal` / `portalMsg` — client portal + portal messaging.
- `priceBook` — price book items.
- `proposals` — proposals (quote-to-cash).
- `pulse` — client pulse.
- `push` — push notification subscription/test.
- `recurring` — recurring invoices.
- `recurringServicePlans` — recurring service plans/visits.
- `reportSettings` / `reports` — reports and settings.
- `reviews` / `testimonials` — reviews and testimonials.
- `search` — global search.
- `security` — security settings/events.
- `services` — services catalog.
- `sessions` — session management.
- `settings` — user settings.
- `sms` — SMS sending/metering.
- `staffAccess` / `team` — staff/team management.
- `stripeRecovery` — Stripe event recovery.
- `subcontractors` — subcontractors.
- `tags` — client tags.
- `time` — time entries.
- `tracking` — service visit tracking links.
- `twoFactor` — 2FA.
- `voice` — voice settings/lines.
- `webhooks` — workflow webhooks.

## Client pages (client/src/pages)

Public/marketing: `Home`, `About`, `Pricing`, `Compare`, `Contact`, `Privacy`, `Terms`, `Changelog`, `Status`, `Help`, `Login`, `Register`, `ForgotPassword`, `ResetPassword`.

App panels (dashboard): `Dashboard`, `ExecutiveDashboard`, `JobWorkspace`, `DispatchBoard`, `FieldMode`, `Billing`, `BillingPanel`, `Expenses`, `Services`, `Proposals`, `IntakeFormsPanel`, `Automations`, `OutreachPanel` (incl. Campaigns), `CampaignsPanel`, `ClientPulse`, `InsightsPanel`, `RevenueForecastPanel`, `IntegrationHub`, `StaffAccess`, `StaffWorkspace`, `TeamOperations`, `TimeTracking`, `JobPhotosPanel`, `ContractTemplatesPanel`, `WorkflowWebhooks`, `Admin`, `AdminLogin`, `LaunchReadiness`, `Security`.

Client-facing: `ClientPortal`, `ProposalSign`, `BookingPage`, `BookingCancel`, `IntakeFormPage`, `PublicInvoicePayment`, `AssetScan`, `SubJobPage`, `TrackVisit`, `TestimonialSubmit`, `CheckoutSuccess`.

## Background jobs (hourly)

1. Overdue invoice detection
2. Recurring invoices
3. Follow-up reminders
4. Follow-up rules
5. Monthly report
6. Booking reminders
7. Post-session check-ins
8. Automations
9. Calendar sync
10. Review requests
11. Scheduled campaigns
12. Recurring service visits
13. Webhook delivery retry
14. Stripe event recovery
15. Daily digest (8 AM UTC)

## Client (consumer) routes

Public booking, proposal signing, intake forms, invoice payment, asset scan, visit tracking, testimonial submission, sub-job page.

## Database

MySQL via Drizzle ORM; 103 migrations; key tables: users, clients, jobs, jobTasks, jobActivities, invoices, invoicePayments, bookings, proposals, contracts, followUps, automations, campaigns, campaignRecipients, customerAssets, services, expenses, inventory*, subcontractors, serviceVisits, recurringServicePlans, workflowWebhooks, workflowWebhookDeliveries, stripeWebhookEvents, pushSubscriptions, notifications, etc.
