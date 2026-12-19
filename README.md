# JanSeva — Officer Workflow Management Portal

A responsive officer workflow portal for reviewing, verifying, and disposing income certificate applications across Tehsil office desks (Intake Clerk, Field Officer / Patwari, Revenue Inspector, and Naib Tehsildar).

> **Demo Notice:** This is a prototype workflow application and is not an official government portal. Sample applicants and records are fictional. The AI Assistant panel provides deterministic rule-based review suggestions.

## Core Features

- **Officer Authentication & Cloud Sync:** Firebase Authentication (Google Sign-In and Email/Password) with per-officer Firestore persistence and role-scoped security rules.
- **Dashboard & SLA Tracking:** Live pending counts, 15-day service timeline alerts, stage workload distribution, and recent activity feed.
- **Search, Filter & Export:** Filter applications by stage, priority, and text search, and export filtered lists or reports to CSV.
- **Four-Stage Workflow:**
  1. **Application Intake** — Initial screening and document checklist verification.
  2. **Field Verification** — Field officer / Patwari verification and remarks.
  3. **Inspector Review** — Supervisory verification of remarks and evidence.
  4. **Final Decision** — Approval, rejection, or return for correction with mandatory logged reasons.
- **Audit History & AI Review Assistant:** Append-only per-case action history subcollection and rule-based preliminary check suggestions.
