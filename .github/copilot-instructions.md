# Butterbox Copilot instructions

Read `AGENTS.md` and the assigned issue. Keep the approved business requirements fixed.

For owner-approved native UX queue assignments, follow `.github/autonomy-policy.json`. Ordinary necessary product changes in permitted paths need no additional per-file approval. Issue path lists are context, not additional restrictions. Preserve permissions, tenant isolation, data and tests. New backward-compatible migrations are permitted only for listed supported operations, with matching restrictive RPC ACLs where applicable, database and browser validation, and independent code review. Do not change migration history, governance, CI, secrets, production settings or access policies. Report genuine blockers instead of circumventing them.

Use native GitHub issue assignment, PRs, CI and code review. Do not resume a legacy delivery lease. Link the issue with a native closing reference only when its requirements are complete. Report actual test results and limitations. Do not merge your own PR or resolve unaddressed review findings.

When reviewing, check the fixed requirements, standing-policy scope, security and business rules, negative and concurrency tests, and whether migrations preserve tenant checks, RPC privileges, compatibility and data. Raise actionable blocking concerns in review threads; do not treat green CI alone as proof of correctness.
