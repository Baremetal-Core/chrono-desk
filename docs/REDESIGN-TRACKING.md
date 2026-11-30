# Personal command center redesign

Source: [writing-block.md](../writing-block.md). Status is updated alongside the linked GitHub issues.
The existing application remains the baseline; optional integrations must not prevent the clock from working.

| Milestone | Issue | Status | Acceptance |
|---|---|---|---|
| Responsive visual foundation | [#8](https://github.com/Baremetal-Core/chrono-desk/issues/8) | Done (on-device check in #7) | Midnight tokens, responsive Bento grid, dock, widget registry, clearly labelled mock states, reviewed screenshots and touch navigation |
| Live core integrations | [#9](https://github.com/Baremetal-Core/chrono-desk/issues/9) | Not started | Real clock, calendar and weather; extended forecast; compatible settings and offline behavior |
| Authentication and Home Assistant | [#10](https://github.com/Baremetal-Core/chrono-desk/issues/10) | Not started | Authenticated and authorized controls, real-time HA updates, protected secrets and tested failures |
| Infrastructure and energy | [#11](https://github.com/Baremetal-Core/chrono-desk/issues/11) | Not started | Configurable providers, safe actions, meaningful unknown states, energy and tariff views |
| Media providers | [#12](https://github.com/Baremetal-Core/chrono-desk/issues/12) | Not started | Capability-aware providers and controls; Android companion feasibility evaluated |
| Customization and modes | [#13](https://github.com/Baremetal-Core/chrono-desk/issues/13) | Not started | Layout profiles, themes, optional automatic modes, compact and immersive faces |
| Reliability and deployment | [#14](https://github.com/Baremetal-Core/chrono-desk/issues/14) | Not started | Reconnection, security, documentation, physical DeX profiling and soak verified |

Existing issues [#5](https://github.com/Baremetal-Core/chrono-desk/issues/5),
[#6](https://github.com/Baremetal-Core/chrono-desk/issues/6), and
[#7](https://github.com/Baremetal-Core/chrono-desk/issues/7) continue to track deployment, additional
faces and DeX verification respectively.

## Baseline

- Existing: immersive clock faces, animation previews, lunar/calendar logic, weather cache, server-side
  Home Assistant REST proxy, device/shared settings, wake lock, DeX correction, Caddy and systemd scripts.
- Missing: responsive dashboard, widget registry, authenticated controls, real-time HA, multi-host
  monitoring, energy and media providers.
- Baseline verification: `pnpm typecheck`, `pnpm test` (26 web and 9 server tests), and `pnpm build` pass.
- Hardware and external integrations require separate evidence; mock results do not establish device compatibility.

## Milestone log

### #8 Responsive visual foundation — done

- Dashboard is home (`apps/web/src/dashboard/`): 12-column Bento grid with header status, dock and the default
  layout from the spec; stacks and scrolls below 900 px wide or 600 px tall.
- Midnight tokens (`--md-*`), Lucide icons, container-query typography, 48 px touch targets.
- Widget registry: type, name, icon, sizes, row weight, stacked height, options schema (zod), data hook, view,
  expanded app. Cards render `loading / empty (+action) / error / ready (stale)`.
- Layout schema `DashboardLayoutSchema` in `packages/shared` (persistence comes with #13).
- `?mock=demo|degraded|offline` sample data with a MOCK DATA badge.
- Real data already wired: clock/lunar, weather, the Chrono Desk host (CPU % and `MemAvailable` added to
  `/api/system`), Home Assistant entities (read-only on the dashboard).
- Preserved: immersive clock faces, launcher (now with a Dashboard tile) and full-screen apps on their original
  canvas; swipe/keyboard navigation; per-device DeX correction (still opt-in, applied to the root container only).
- Fixed along the way: a mouse/touch drag that navigated could also click the card under the pointer.
- Evidence: `pnpm typecheck`, 34 web + 11 server tests, `pnpm build`; headless Chromium screenshots at 1920×1280,
  1920×1080, 1440×900, 1280×800, 390×844 and 844×390 for real, demo, degraded and offline data with an automated
  overflow check (no clipping; no scrolling on landscape sizes); navigation flows (card → app, dock, launcher,
  swipes, empty-state action, DeX transform) scripted and passing; night palette reviewed.
- Not verified here: real touch and frame rate on the Note 20 (#7), real Home Assistant entities.
- Known gaps for later milestones: no upcoming calendar event yet (#9), media has no provider (#12), only the
  local host in Infrastructure (#11), dashboard HA tiles are read-only (#10), night palette tuning (#13).

## Dependencies and safeguards

Visual foundation precedes live dashboard integrations and customization. Authentication precedes
remote actions and companion transport. Reliability validation follows implementation. Preserve existing
configuration and device-local preferences, never expose HA credentials, and distinguish missing or stale
data from measured values. The Android companion is subject to a feasibility decision. The DeX correction
remains an opt-in per-device setting, not a global layout assumption.
