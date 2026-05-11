// Hiring flow checklist items per stage — derived from
// "Hiring Candidates - Hiring Someone [TEMPLATE].pdf"
export const DEFAULT_CHECKLIST: Record<
  string,
  { label: string; sort_order: number }[]
> = {
  stage_1_group_interview: [
    { label: "Submit call recording & notes", sort_order: 1 },
    { label: "Review ChatGPT grade on candidate", sort_order: 2 },
    { label: "Book follow-up 1-1 interview (if worth it)", sort_order: 3 },
  ],
  stage_2_one_on_one: [
    { label: "Pull 1-1 interview framework from KB", sort_order: 1 },
    { label: "Set aside 45 minutes for interview", sort_order: 2 },
    { label: "Attach JotForm/TypeForm submission", sort_order: 3 },
    { label: "Call 3-5 references (given + LinkedIn)", sort_order: 4 },
    { label: "Check Instagram & Facebook profiles", sort_order: 5 },
    { label: "Review an example call from them", sort_order: 6 },
    { label: "Assign test project", sort_order: 7 },
  ],
  stage_3_meet_team: [
    { label: "Go through hiring competencies checklist", sort_order: 1 },
    { label: "List out monthly salary expectation", sort_order: 2 },
    { label: "Go over position scorecard", sort_order: 3 },
    { label: "Have 2-3 team members on call", sort_order: 4 },
    { label: "Airport test: who would you rather be stuck with?", sort_order: 5 },
    { label: "Better than last person in role?", sort_order: 6 },
    { label: "If everyone was like them, company better or worse?", sort_order: 7 },
    { label: "Send interview to someone respected", sort_order: 8 },
  ],
  stage_4_job_offer: [
    { label: "Send job offer email", sort_order: 1 },
    { label: "Send contract separately", sort_order: 2 },
    { label: "48-hour signing deadline", sort_order: 3 },
    { label: "Send onboarding form after signing", sort_order: 4 },
  ],
};

export const ALLOWED_EMAILS = [
  "cam@pinpointscaling.com",
  "recruiter@example.com",
];
