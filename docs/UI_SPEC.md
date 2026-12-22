# WSwift UI Spec

## Tokens
- bg: #0B0D11
- surface: rgba(255,255,255,0.03)
- border: rgba(255,255,255,0.08), 1px
- text: #E7E9EE, muted: #8A90A0
- amber (primary): #F59E0B, orange (secondary): #FB7C2A, glow: 0 0 24px rgba(245,158,11,0.18)
- ok #22C55E, warn #EAB308, error #EF4444, info #38BDF8
- Radius 12 (cards) / 8 (buttons). Font: Inter (UI), JetBrains Mono (logs/code). 4px spacing grid.
- Frosted cards: backdrop-blur-xl + surface + border. Amber only for primary action, focus ring, active nav.

## Layout (1280x720 min)
- Titlebar 36px: logo + "WSwift", centered Ctrl+K command bar pill, right window controls. Drag region everywhere except controls.
- Left rail 64px: Dashboard, Projects, Build, Devices, Cloud, Editor, Settings (icon + tooltip).
- Main area: page content.
- Right sidebar 300px bento grid: iPhone status card (device name, iOS version, connected/not, "Attach via USBIPD"), Cloud Mac card (runner status, last run, minutes), WSL card, Quick actions.
- Bottom log drawer: collapsible, resizable, tabs per run, toolbar: clear, copy, wrap, cancel.

## Dashboard
1. Hero strip: project selector + three big action buttons: Run on Windows, Install on iPhone, Build on Cloud Mac. A disabled button shows WHY ("Fix WSL first") and links to the failing Doctor card.
2. Environment Doctor grid: cards with status dot, title, one-line detail, fix button. Overall health bar ("6/8 ready").
3. Recent runs list: status, duration, project, "Open logs".
4. Translator panel under failed runs: plain-English cause, numbered fix steps, "Show raw", "Copy for AI".

## UX rules
- First launch: 4-step wizard, not a wall of cards.
- Every long task shows progress and a cancel button. Never a frozen UI.
- Admin-needed steps explain why before the UAC prompt.
- Apple ID notes: "free account apps expire in 7 days", "use a secondary Apple ID".
- Toasts bottom-right, 4s; errors persist until dismissed.
- Keyboard: Ctrl+K palette, Ctrl+` toggle logs, Ctrl+B sidebar, Ctrl+Enter run default action.
- Motion: 150ms ease-out, amber pulse on running, respect prefers-reduced-motion.
- Accessibility: focus rings, 4.5:1 contrast, aria-labels on icon buttons.

## Copy tone
Short, friendly, no jargon. "Your iPhone isn't visible to WSL yet. Click Attach to share it." instead of "usbipd: error: device not attached".
