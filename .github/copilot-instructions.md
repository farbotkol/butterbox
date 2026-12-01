# Butterbox Copilot instructions

Read `AGENTS.md` and the assigned issue. Keep the approved business requirements fixed.

For autonomous delivery tasks explicitly authorized by the controller's standing policy, follow `.github/autonomy-policy.json`. Ordinary product changes in permitted paths need no additional per-file or per-story approval. Use only necessary changes; preserve permissions, tenant isolation, data and tests. New backward-compatible migrations are permitted only for listed supported operations, with matching restrictive RPC ACLs where applicable, database and browser validation, and independent acceptance. Do not change migration history, governance, CI, secrets, production settings or access policies. For legacy leases, obey their narrower original work area until the controller authorizes a new lease. Report genuine policy blockers instead of circumventing them.
