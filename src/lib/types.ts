export const PIPELINE_STAGES = [
  "applied",
  "interview_requested",
  "interview_booked",
  "interview_completed",
  "test_project",
  "decision_needed",
  "hired",
  "bench",
  "disqualified",
] as const;
export type PipelineStage = (typeof PIPELINE_STAGES)[number];

export const STAGE_LABEL: Record<PipelineStage, string> = {
  applied: "Applied",
  interview_requested: "Interview Requested",
  interview_booked: "Interview Booked",
  interview_completed: "Interview Completed",
  test_project: "Test Project",
  decision_needed: "Decision Needed",
  bench: "Bench",
  hired: "Hired",
  disqualified: "Bad Fit",
};

export const ACTIVE_STAGES: PipelineStage[] = [
  "applied",
  "interview_requested",
  "interview_booked",
  "interview_completed",
  "test_project",
  "decision_needed",
  "hired",
  "bench",
];

export type ApplicationSource = "jotform" | "typeform" | "calendly";

export interface QAPair {
  label: string;
  value: string;
}

export type RoleUrgency = "urgent" | "normal" | "back-burner";

export interface RoleResource {
  label: string;
  url: string;
}

export interface Role {
  id: string;
  title: string;
  slug: string;
  priority: number;
  hire_by_date: string | null;
  target_headcount: number;
  urgency: RoleUrgency;
  is_active: boolean;
  jotform_id: string | null;
  typeform_id: string | null;
  apply_url: string | null;
  kb_markdown: string | null;
  role_description_url: string | null;
  contractor_agreement_url: string | null;
  onboarding_guide_url: string | null;
  bootcamp_url: string | null;
  compensation: string | null;
  employment_type: string | null;
  role_location: string | null;
  additional_resources: RoleResource[];
  test_project_email_subject: string | null;
  test_project_email_body: string | null;
  interview_framework_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface Candidate {
  id: string;
  role_id: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  location: string | null;
  loom_url: string | null;
  portfolio_url: string | null;
  availability: string | null;
  ai_tech_experience: string | null;
  current_situation: string | null;
  monthly_earnings: string | null;
  ultimate_goal: string | null;
  source: ApplicationSource;
  source_form_id: string | null;
  source_submission_id: string;
  stage: PipelineStage;
  is_pinned: boolean;
  is_reviewed: boolean;
  applied_at: string;
  invited_at: string | null;
  booked_at: string | null;
  interview_at: string | null;
  raw_payload: Record<string, unknown> | null;
  qa_pairs: QAPair[] | null;
  referral_source_raw: string | null;
  referral_source_bucket: string | null;
  application_score: number | null;
  application_score_summary: string | null;
  application_scored_at: string | null;
  interview_score: number | null;
  interview_scored_at: string | null;
  overall_score: number | null;
  summary: string | null;
  summary_generated_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Note {
  id: string;
  candidate_id: string;
  body: string;
  author_email: string | null;
  is_pinned: boolean;
  created_at: string;
}

export interface ChecklistItem {
  id: string;
  candidate_id: string;
  stage: string;
  label: string;
  is_done: boolean;
  done_at: string | null;
  done_by_email: string | null;
  sort_order: number;
  created_at: string;
}

// Only form-based applications go through normalization; Calendly self-bookings
// are auto-created directly in the webhook handler with raw payload.
export interface NormalizedApplication {
  source: "jotform" | "typeform";
  source_form_id: string;
  /** Captured from the unified hiring form's "What position are you applying for?"
   *  question. Used to route the candidate to the right role record. */
  position_answer?: string | null;
  /** Captured from the unified hiring form's "What department are you applying for?"
   *  question. Stored as metadata for later filtering. */
  department_answer?: string | null;
  source_submission_id: string;
  applied_at: string;
  name: string;
  email: string | null;
  phone: string | null;
  location: string | null;
  loom_url: string | null;
  portfolio_url: string | null;
  availability: string | null;
  ai_tech_experience: string | null;
  current_situation: string | null;
  monthly_earnings: string | null;
  ultimate_goal: string | null;
  referral_source_raw: string | null;
  raw_payload: Record<string, unknown>;
  qa_pairs: QAPair[];
}
