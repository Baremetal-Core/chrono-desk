# Chrono Desk — Next-Generation Ambient Display

## 1. Project Objective

Build a next-generation version of Chrono Desk by using the existing `chrono-desk` repository as the reference implementation.

The new application should preserve the original project's identity, core concepts, useful features, and design philosophy while significantly improving its visual quality, animation capabilities, extensibility, and user experience.

The target is a premium interactive ambient display, not a conventional web dashboard.

## 2. Target Environment

- Display client: Samsung Galaxy Note 20 running Samsung DeX.
- External display: 10.5-inch Full HD IPS touchscreen.
- Primary resolution: 1920 × 1080, landscape orientation.
- Touch input is supported and has been verified on the actual hardware.
- Hosting environment: Raspberry Pi 5 running Ubuntu Server.
- The application must be accessible through a local web server.
- HTTPS access should be supported through Caddy Internal CA and Tailscale Serve.
- Home Assistant integration should be supported without requiring Home Assistant to run on the display client.

Do not impose ESP32-specific memory or rendering limitations on the new implementation.

## 3. Reference Repository

Before implementing anything:

- Inspect the existing `chrono-desk` repository thoroughly.
- Understand its architecture, features, UI design, assets, configuration, and dependencies.
- Identify reusable components, business logic, and visual concepts.
- Preserve useful existing functionality.
- Document any architectural changes and explain why they are necessary.

Do not blindly copy the existing implementation. Treat it as a foundation for a more sophisticated product.

Do not modify the original repository unless explicitly instructed.

## 4. Design Philosophy

The application should feel like a dedicated smart display operating system rather than a website.

Design principles:

- Clock-first experience.
- Premium, elegant, and minimalistic visual design.
- Large, beautiful typography.
- Carefully designed spacing and visual hierarchy.
- Smooth and physically convincing animations.
- Touch-friendly navigation.
- Immersive fullscreen experience.
- No unnecessary browser-like interface elements.
- Consistent design language across all applications.

Take visual inspiration from mechanical clocks, premium digital desk clocks, Apple StandBy, and modern smart display interfaces without directly copying proprietary assets.

## 5. Advanced Clock Engine

Implement a modular clock engine supporting multiple interchangeable clock faces.

Each clock face should be an independent component with its own appearance, animation behavior, and configurable settings.

### Mechanical Flip Clock

Create a realistic split-flap clock with:

- Independent upper and lower digit panels.
- Perspective-based 3D rotation.
- Realistic hinge movement.
- Dynamic shadows and highlights.
- Physically convincing acceleration and deceleration.
- Subtle mechanical bounce when a panel settles.
- Proper animation sequencing during minute, hour, and midnight transitions.

Avoid simplistic animations that merely fade or replace digits.

### Animated Flip Calendar

Create a premium mechanical calendar inspired by traditional desktop flip calendars.

Requirements:

- Animate the date by flipping an entire calendar page.
- Support realistic paper bending or folding effects.
- Simulate depth, layered pages, shadows, and lighting.
- Animate month and year transitions independently when appropriate.
- Handle month-end, year-end, and leap-year transitions correctly.
- Support both Gregorian and Vietnamese lunar calendar information.
- Provide a preview mode to demonstrate date transitions without changing the system clock.

The animation should resemble a physical calendar rather than a simple text transition.

### Additional Clock Faces

Design the architecture to support:

- Minimalist digital clock.
- Analog mechanical clock with smooth second-hand movement.
- Retro seven-segment LED clock.
- Nixie-inspired clock.
- Split-flap departure-board-style clock.
- Typography-focused ambient clock.
- Clock faces with dynamic weather backgrounds.

Implement a representative selection first, then make additional clock faces easy to introduce.

## 6. Application Launcher

Create an elegant application launcher inspired by a miniature operating system.

The default screen should always be the clock.

Users should be able to access the launcher through a touch gesture or a discreet navigation control.

The launcher should support:

- Large, visually distinctive application icons.
- Smooth application opening and closing animations.
- Touch-friendly spacing.
- Consistent navigation behavior.
- Configurable application ordering.
- Automatic return to the clock after a configurable inactivity period.

Initial applications:

- Clock
- Weather
- Calendar
- Smart Home
- System Monitor
- Settings

Each application should be implemented as an independent module.

## 7. Animation System

Create a reusable animation system rather than implementing unrelated animations in every component.

Support:

- 3D perspective transformations.
- Spring-based motion.
- Staggered animations.
- Shared-element transitions where appropriate.
- Smooth page transitions.
- Animated weather effects.
- Dynamic shadows and lighting.
- Configurable animation speed and intensity.

Prefer GPU-accelerated CSS transforms and opacity animations where practical.

Use Canvas or WebGL only when they provide meaningful visual improvements.

Avoid excessive animations that make the interface distracting or reduce readability.

Provide three configurable animation profiles:

- Minimal
- Balanced
- Cinematic

Target smooth 60 FPS rendering where practical on the Samsung Note 20, but verify performance on the actual device.

## 8. Display and Power Management

Integrate the browser Screen Wake Lock API where supported.

Provide the following display modes:

- Always On: request a screen wake lock.
- Auto Sleep: release the wake lock after a configurable inactivity period.
- System Default: allow Samsung DeX to manage its own display timeout.
- Night Mode: use a darker, less distracting visual theme.

Handle wake lock acquisition, release, errors, and document visibility changes correctly.

Do not assume that a web application can directly control Samsung DeX standby, external display power, or hardware backlight brightness.

Do not introduce native Android dependencies unless they are genuinely necessary.

Optionally provide subtle pixel shifting to reduce static image retention during prolonged display operation.

## 9. Home Assistant Integration

Provide an extensible integration layer for Home Assistant.

Potential capabilities include:

- Device status monitoring.
- Light and switch control.
- Temperature and humidity.
- Air quality information.
- Power consumption.
- Home occupancy status.
- Automation and scene activation.

Use real-time updates where appropriate.

Keep authentication credentials and long-lived access tokens on the server side. Never expose them in frontend source code or browser bundles.

## 10. Architecture and Hosting

Prefer a modern, maintainable web application architecture.

If compatible with the existing repository, consider:

- React
- TypeScript
- Vite
- CSS or Tailwind CSS
- Motion for complex interface animations
- A lightweight backend only where necessary

The application must support:

- Local network hosting.
- HTTPS through a reverse proxy.
- Remote access through Tailscale.
- Server-side configuration persistence where appropriate.
- Multiple display clients.
- Offline operation for essential clock functionality.
- Automatic recovery after temporary network interruptions.

The clock must continue functioning even if Home Assistant or external weather services become unavailable.

Avoid unnecessary infrastructure and overengineering.

## 11. Configuration

Provide a dedicated settings application with configurable options for:

- Clock face.
- Animation profile and speed.
- Time format.
- Time zone.
- Language.
- Date and lunar calendar display.
- Color theme.
- Weather location.
- Screen wake lock policy.
- Idle timeout.
- Automatic return to the clock.
- Home Assistant integration.

Settings should persist across browser reloads.

Clearly distinguish device-specific preferences from shared server-side configuration.

## 12. Performance and Reliability

The application is intended to operate for extended periods.

Ensure that:

- Animations do not cause unnecessary continuous CPU usage.
- Timers and event listeners are cleaned up correctly.
- Memory consumption remains stable over time.
- Hidden applications do not continue unnecessary rendering.
- Clock animations remain synchronized with actual system time.
- Browser reloads restore a usable application state.
- Network failures are handled gracefully.
- Essential clock functionality does not depend on external APIs.

Test long-running behavior and actual rendering performance on Samsung DeX.

## 13. Implementation Roadmap

### Phase 1 — Foundation

- Analyze the reference repository.
- Establish the application architecture.
- Implement fullscreen layout and navigation.
- Create the application launcher.
- Implement the clock face registry.

### Phase 2 — Premium Clock Experience

- Implement the mechanical flip clock.
- Implement the animated flip calendar.
- Implement additional clock faces.
- Introduce reusable animation primitives.
- Add animation previews and configuration.

### Phase 3 — Applications and Integrations

- Weather.
- Calendar.
- Home Assistant.
- System monitoring.
- Settings.

### Phase 4 — Deployment and Reliability

- Local hosting.
- HTTPS compatibility.
- Screen Wake Lock integration.
- Performance profiling.
- Long-running stability testing.
- Samsung DeX compatibility testing.

## 14. Deliverables

Provide:

- Complete, maintainable source code.
- Clear project structure.
- README with installation and development instructions.
- CLI-based development and build commands.
- Production deployment instructions for Raspberry Pi and Ubuntu Server.
- Example Caddy configuration.
- Configuration documentation.
- Tests for clock and calendar transition logic.
- A summary of features preserved or improved from the reference repository.

Before implementation, present a concise architectural proposal and identify any important assumptions.

Prioritize visual quality, realistic mechanical animations, responsiveness, and long-term maintainability.

The final product should feel like a thoughtfully designed physical smart clock brought to life through software.