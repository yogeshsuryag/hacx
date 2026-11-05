# Hacx

## Product decisions

- Follow X as the default interface reference: match its layout, density, navigation, controls, and interaction patterns. Keep Hacx branding and Hacker News semantics.
- “Cut taglines, helper text and secondary labels. If a screen needs them to make sense, fix the layout.” Use clear structure and direct action labels. Preserve content metadata, accessible names, and actionable errors.
- “Make the best decision that will elevate all three: the user experience (UX), developer experience (DX), and agent experience (AX) always, without breaking anything.” Evaluate changes across all three: intuitive interactions, maintainable code, and predictable interfaces agents can inspect and operate. Verify existing behavior as well as the change.

## Working context

- Read `PRODUCT.md` when deciding product behavior or checking scope. Read `README.md` when running, testing, or publishing the app.
- Preserve real HN authorship and permissions. Account actions must report the upstream result accurately; account verification must not create public test posts or replies.
- Commit concrete checkpoints to Git. Keep credentials and local account state outside the repository.
- Use pi for bounded repository tasks when it reduces total token use. Keep connector and account operations in the owning chat; do not assume pi has those connectors.
