# DotBook Studio

- Work on feature branches with descriptive commits and PRs. Keep the roadmap and issue acceptance checks aligned with shipped behavior.
- Review docs/architecture.md before changing conversion or print policy. Keep React, API/storage, image processing, geometry and PDF drawing separate. Prefer one service.
- Never transmit personal images to a third party. Keep photos, project archives, databases, secrets, generated books and local proofs out of Git. Use synthetic or clearly licensed fixtures. Never invent manufacturer swatches.
- A book has one ordered marker table. Use identical indices and physical geometry in every preview, key and export. Keep puzzle ink uniform. Reject unsafe layouts. Use points internally and verify rendered trim and binding clearances.
- Use uv for Python dependencies and commit uv.lock with pyproject.toml. Test meaningful changes with pytest, Ruff, ty, frontend lint, format, type checking, Vitest, build and Playwright as applicable. See README for commands. Inspect changed visuals and print a physical proof before claiming printer acceptance.
- Fix lint and type findings instead of suppressing them. A suppression names one rule and gives the reason.
- In T3/RH Code delegate independent heavy jobs to agent-box-dylan via t3_environment_links and delegate_task. Keep unsynced or Mac-only tasks local. Use the matching remote project, or No project for scratch work. Include the following in every EC2 brief and verify cleanup even on failure or cancellation.

> Isolate and track your resources. As soon as they're no longer needed, stop and remove the Docker containers you created and delete your temporary volumes, databases, files and other disposable data. Preserve deliverables and shared or pre-existing resources. Never prune globally. Verify cleanup and report anything left and why.
