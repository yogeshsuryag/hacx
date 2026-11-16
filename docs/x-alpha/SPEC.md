# Hacx x-alpha: new X (Nov 2026) redesign spec
Sources: Surya's X bookmark folder "X new design": @enough_yt UI tour video (Android, light), @rutu_3 splash video, @martiano screenshots (img1-3). Files: /workspace/x-redesign/.

## Global
- Pill indicators everywhere; no underline tab indicators.
- Big radii: media 16px, cards 16-20px, sheets 24px top, buttons fully pill.
- Feed: generous spacing between posts (12-16px); hairline dividers are optional/softer.
- Respect prefers-reduced-motion (instant transitions).

## Chrome
- Bottom nav: floating stadium pill, 16-24px above the bottom (+safe-area), translucent with backdrop-filter blur, 5 icons; active icon is filled/bold, inactive outlined grey; no background behind the active icon.
- FAB: solid black circle (white in dark mode) with "+", subtle shadow, right side above the nav. Home only: on other tabs it scales to 0 (and back with a spring).
- Header (avatar left, X logo center) + Home tabs hide on scroll down by translating up, and slide back in on scroll up. The bottom nav and FAB stay fixed.
- Home tabs: active = solid black pill (white text; inverted in dark mode) with a small chevron; inactive = grey text. Optional trailing "+". No sliding indicator.
- Secondary tabs (Notifications All/Priority/Mentions, profile Posts/Replies...): active = light grey pill (notifications) or black pill (profile/home).
- Floating "new posts" pill centered under the header with overlapping avatars (use for "N new stories" in Hacx).

## Motion
- Press feedback: buttons/FAB scale to ~0.9 on press, spring back ~150ms.
- Composer: the FAB scales to 0 while a bottom sheet slides up (~300ms ease-out, e.g. cubic-bezier(.2,.8,.2,1)) with a dim backdrop fade. Close slides down ~250ms, the backdrop fades out, and the FAB springs back from 0 with a slight overshoot.
- Composer layout (img1/img2): rounded dark card, "New Post v" title, Drafts, "Everyone" audience pill + globe, X close; avatar + "What's happening?"; tool icons row; a round "+" and a "Post" pill (disabled grey until text is entered).
- Bottom-tab switch: instant (no slide).
- Push nav (post detail, profile): the new page slides in from the right and the old one shifts left (~300ms ease-out). Back reverses it. Keep the existing back-gesture and scroll-restore behaviour.
- Image viewer: shared-element expand from the feed thumbnail's rect to full width (radius 16 to 0), backdrop fades to dark, ~350ms spring with overshoot. Swipe down / close reverses it into the exact source rect.
- Overflow "..." menus: bottom sheet slide-up ~250ms ease-out, dimmed backdrop, rounded top.
- Splash (Surya: Hacx-branded only, NEVER the X logo; drop it if there is no usable vector): standalone PWA cold start only, black bg, white Hacx mark drawn with a stroke-dashoffset path animation. Both strokes draw simultaneously (thin one bottom-left to top-right, thick one top-left to bottom-right) over ~600ms, then the logo settles to 0.95 scale with a spring. Hand off by fading the splash out (~200ms) once the feed is ready. Max total ~1.2s, and never block content longer than that.
- Loading: skeleton placeholders (img2): grey rounded bars + circle avatar + rounded media block, subtle shimmer. No spinners for the feed.
- Not shown in the source (design it in X style, keep subtle): like/repost/bookmark micro-interactions (icon pop scale 1 to 1.2 to 1 with a colour fill ~200ms), pull to refresh.

## Cards
- "What's happening" style cards (img3): rounded 16-20px, subtle border, title bold, rows "Category · Trending" grey + bold item + "..." on the right, a blue "Show more".

## Addendum: smooth.mp4 (Nov 9, Android, dark mode, "buttery smooth on a budget phone")
The tour video (Nov 15, light) is the newer source and stays the base. Take these from smooth.mp4:
- Dark-mode bottom nav: floating pill, OPAQUE near-black with a thin subtle lighter border (no blur in dark mode). Active tab = white filled circle behind the icon, icon black. Indicator switches instantly, no slide. Nav icons have no press scale.
- Floating reply pill (post detail page): a narrower dark pill directly above the bottom nav with the avatar, a "Post your reply" placeholder and media icons, opening the reply composer. On scroll down it translates down toward the nav and fades out (~250ms ease-out); on scroll up it returns. The bottom nav itself never moves.
- Bottom-tab switch is an instant cut or a <50ms crossfade.
- Feed scrolling must be plain native scroll (no JS scroll hijack), 60fps on low-end Android: transform/opacity only, passive listeners, rAF-batched scroll direction detection, contain: content on post cells, lazy/decoded images with fixed aspect boxes (no layout shift).

## Overrides from Surya (authoritative, supersede anything above)
- Splash: NEVER use or recreate the X logo. The splash is Hacx-branded: the existing Hacx mark from public/favicon.svg (the "h" path + the arrow strokes, white on the orange #ef622d rounded square). Draw it in with the same stroke style: stroke-dashoffset draw of the "h" outline and the arrow simultaneously ~600ms, then the fill fades in and the mark settles to 0.95 scale with a spring; fade the splash out ~200ms once the feed is ready; max total ~1.2s; standalone PWA cold start only (display-mode: standalone), never blocks content longer than 1.2s.
- Where smooth.mp4 and the tour video conflict, the tour video wins EXCEPT for the dark-mode bottom nav described in the addendum (opaque, white circle active, no blur in dark mode).

## Performance (hard goal: buttery smooth on budget Android phones)
- Animate transform and opacity ONLY. Never animate width/height/top/left/margin/padding/box-shadow/filter/border-radius on large elements; no layout thrashing (never read layout then write styles in a loop within a frame).
- will-change only while an animation runs (add on start, remove on animationend/transitionend); never permanently on many elements.
- Scroll listeners must be { passive: true } and rAF-batched (one read per frame, no work in the listener itself). Plain native scroll, no JS scroll hijacking.
- backdrop-filter only on small fixed chrome (light-mode bottom nav pill, header), never on scrolling content or full-screen layers; solid translucent fallback when unsupported.
- contain: content on post cells; lazy + async-decoded images in fixed aspect boxes (no layout shift).
- prefers-reduced-motion: no motion, instant state changes.
