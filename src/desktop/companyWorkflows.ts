export interface CompanyWorkflow {
  id: string;
  name: string;
  summary: string;
  members: { role: string; reportsTo?: string; checkedBy?: string }[]; // the first member leads
  steps: string[]; // the usual order of work; the lead adapts it to the goal
}

const team = (lead: string, checker: string, workers: string[]): CompanyWorkflow["members"] => [
  { role: lead },
  ...workers.map((role) => ({ role, reportsTo: lead, checkedBy: checker })),
  { role: checker, reportsTo: lead },
];

export const COMPANY_WORKFLOWS: CompanyWorkflow[] = [
  { id: "builtin-software", name: "Software team", summary: "Plan, build and test a change", members: team("lead", "qa", ["architect", "dev", "tech-writer"]),
    steps: ["Architect: only for a change that needs a design, describe it", "Developer: build it with tests", "Tech Writer: update the docs people read"] },
  { id: "builtin-marketing", name: "Marketing team", summary: "Research, write and fact-check a campaign", members: team("marketing-lead", "fact-checker", ["market-researcher", "content-writer", "social-media"]),
    steps: ["Market researcher: audience, alternatives and proof points, with sources", "Content writer: the main text, built on the research", "Social media: posts based on the main text"] },
  { id: "builtin-legal", name: "Legal team", summary: "Draft and review documents for a lawyer to approve", members: team("legal-lead", "legal-reviewer", ["compliance-researcher", "contract-drafter"]),
    steps: ["Compliance researcher: the rules that apply, with official sources and dates", "Contract drafter: the document, built on that research"] },
  { id: "builtin-hr", name: "HR team", summary: "Write job posts, interview plans and policies", members: team("hr-lead", "hr-reviewer", ["recruiter", "policy-writer"]),
    steps: ["Recruiter: job posts, interview questions and scoring guides", "Policy writer: policies, onboarding plans and staff messages"] },
  { id: "builtin-media", name: "Media team", summary: "Script and plan videos, audio or articles", members: team("media-producer", "fact-checker", ["script-writer", "visual-planner"]),
    steps: ["Script writer: the script, with a source for each fact", "Visual planner: shot list, on-screen text and thumbnail ideas that match the script"] },
];
