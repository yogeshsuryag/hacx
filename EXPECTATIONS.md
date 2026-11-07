# Hacx expectations

Read this before changing product design, navigation, motion, performance, platform behavior, or the technology used to deliver them.

## Sources and authority

These expectations come from the user's messages in the [shared project discussion](https://chatgpt.com/share/6aeba49b-aef4-83e8-83b6-5471c72f87f2) and their later clarifications in the Hacx build chat, through 6 November 2026. The shared discussion was recovered from this session's earlier browser observations; its live link currently exposes only a shell to the reader. The recovered browser record contains seven user messages: the original HN-with-X concept and HackerTube comparison; direct participation; apps versus website and launch; device demographics; native-feeling technology; smooth post and feed/profile/search transitions; and the rename to Hacx. Those observed user messages are the source, rather than inferred contents of unavailable assistant replies.

User decisions below are requirements. Older answers referring only to numbered options do not establish additional requirements when their questions are unavailable. The acceptance checks translate those decisions into observable behavior; they are not claims that the current build already passes. `PRODUCT.md` defines feature semantics and `README.md` records implementation and verification limits.

## Product intent

- The name is **Hacx**, replacing the earlier name Hax.
- Build a complete Hacker News product with X's UI and UX. Users should browse and participate through Hacx, with HN actions updating Hacker News under their own accounts.
- Follow X closely in structure, density, controls, navigation, and interaction behavior. Preserve Hacx identity and accurate HN authorship and semantics.
- The audience is people interested in technology, including the broader tech Twitter audience. The appeal is valuable HN information in a familiar, enjoyable interface.
- HackerTube is the product precedent: understand how it presents HN's valuable content through a familiar interface. Viral interest is an ambition, not evidence of demand or an acceptance metric.
- Current delivery scope is a **website and installable PWA for desktop, Android, and iPhone**. Native-quality experience is required within that scope; separate native app binaries are not the current deliverable.
- Build toward the complete product. Do not invent an MVP cutoff or narrow functionality around a launch deadline. Launch marketing is not the current priority.

## Native experience is a requirement

The user explicitly wants to “remove that web lag when switching tabs and navigating the website and remove the rough web animations.” They specifically named opening a post and switching between feed, profile, and search. Their latest clarification is that nowhere should Hacx look or feel like a webapp.

Treat the website/PWA as the delivery mechanism. The experienced product should feel like an installed application on each device. This applies to every screen and transition, including settings, authentication, composing, loading, and error recovery. An install icon, responsive CSS, or a chosen framework alone does not satisfy this requirement.

Use these acceptance checks when implementing and reviewing:

- **Navigation:** app-internal navigation responds immediately, without full-page reloads or an empty shell between screens. Cached screens return without unnecessary loading flashes. Deep links, reload, back, and forward still work.
- **Continuity:** returning to a feed or tab restores its position and loaded content. Preserve relevant filters, search state, expanded conversation context, and drafts. Navigation should not make the user reconstruct what they were doing.
- **Motion:** post opening and feed/profile/search transitions feel coherent and smooth. Interruptions and rapid repeated navigation do not produce jumps, overlapping screens, or frozen controls. Honor reduced-motion preferences.
- **Device fit:** desktop supports pointer, hover, focus, and keyboard use; phones support comfortable touch targets, safe areas, browser/OS back behavior, and the on-screen keyboard. Installed PWA chrome, sizing, and scrolling should fit the platform.
- **Visual structure:** use application navigation and content hierarchy. Follow the existing instruction in `AGENTS.md` to cut taglines, helper text, and secondary labels; solve unclear screens through layout and controls. Preserve useful content metadata, accessibility, and actionable errors.
- **Feedback:** acknowledge taps, clicks, and keyboard actions immediately, including while network work continues. Loading, publishing, errors, offline state, and recovery are understandable without disruptive page changes. Keep existing content usable when refreshing. Show actual upstream results; fast-feeling UI must preserve truth and user work.
- **Evidence:** exercise the real journeys, including repeated tab switches, post/back navigation, keyboard interaction, and mobile input. Check installed behavior on physical Android and iPhone devices. Desktop viewport checks cannot prove native phone behavior. Record what was actually measured or observed.

## Engineering decisions

Research technology for this use case, especially navigation latency, state retention, and animation behavior. Use evidence about the audience’s devices when making platform decisions; the original discussion asked for demographic analysis, not an assumption that everyone uses the same device. Treat suggestions from an earlier assistant as proposals until supported by user decisions and current evidence. Avoid choosing or rewriting a stack simply because a framework promises native feel. A UI change meets the native requirement only after its affected journeys have been exercised; record remaining platform or device verification gaps rather than declaring them passed from code inspection.

Apply the UX/DX/AX decision rule already recorded in `AGENTS.md`: intuitive behavior for users, maintainable implementation for developers, and predictable interfaces that agents can inspect and operate. Verify existing behavior after changes. Use Git checkpoints and keep credentials outside the repository. The user authorized creating an HN account with connected Gmail if necessary; that authorization is not evidence that account creation succeeded. Inspect current account state before repeating signup attempts.

## Delegation and token use

- Follow the delegation rule in `AGENTS.md`: prefer Pi fanout in separate Git worktrees when it improves completion speed and efficiency, then review, verify, and merge the results. The user's latest instruction replaces the earlier token-savings-only restriction. Keep small or tightly coupled work local.
- Give Pi bounded work within its available tools. Verify the installed command syntax rather than inventing flags. If Pi has no fanout flag, launch independent Pi processes in their assigned worktrees. Use Pi's configured model and thinking settings unless the task warrants an explicit change.
- Keep connector-dependent and account operations in the chat that owns those capabilities. Pi may not have the same connectors; pass the necessary non-secret material instead of assuming access.
- If Pi cannot handle the task, use Codex subagents when delegation is faster and more efficient. Explicitly select **Luna (`gpt-6-luna`) or Terra (`gpt-6.1-terra`) only**. Choose reasoning effort to suit the task; do not inherit a different model by default.
- Give each worker a bounded question, the minimum relevant context, a clear output, and explicit file ownership when editing. Review the result before integrating it. Avoid overlapping edits and repeated whole-chat handoffs.
