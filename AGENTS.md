# Hacx

## Product decisions

- Deliver an application that feels native on desktop, Android, and iPhone through the website/PWA. Apply the concrete review checks in `EXPECTATIONS.md` to every screen and transition.
- Follow X as the default interface reference: match its layout, density, navigation, controls, and interaction patterns. Keep Hacx branding and Hacker News semantics.
- Cut taglines, helper text and secondary labels. If a screen needs them to make sense, fix the layout. Use clear structure and direct action labels. Preserve content metadata, accessible names, and actionable errors.
- Make the best decision that will elevate all three: the user experience (UX), developer experience (DX), and agent experience (AX) always, without breaking anything. Evaluate changes across all three: intuitive interactions, maintainable code, and predictable interfaces agents can inspect and operate. Verify existing behavior as well as the change.

## Working context

- Read `EXPECTATIONS.md` before changing design, navigation, motion, performance, or PWA behavior, and before delegating. It captures the user’s native-experience requirements and working preferences.
- Read `PRODUCT.md` when deciding product behavior or checking scope. Read `README.md` when running, testing, or publishing the app.
- Preserve real HN authorship and permissions. Account actions must report the upstream result accurately; account verification must not create public test posts or replies.
- Commit concrete checkpoints to Git. Keep credentials and local account state outside the repository.
- Use Pi fanout in separate Git worktrees when parallel work will finish faster and more efficiently. Give workers independent tasks, review their changes, and merge improvements after verification. Keep small or tightly coupled work local. For tasks outside Pi’s scope, use Codex subagents with Luna or Terra and task-appropriate reasoning. Keep connector and account operations in the owning chat.
