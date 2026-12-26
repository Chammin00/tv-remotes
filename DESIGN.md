# DESIGN.md — TV Remotes Hardware Instrument UI

## Direction
- **Archetype**: Hardware Instrument (tactile anodized charcoal remote control deck)
- **Surface Polarity**: Calibrated dark hardware chassis (`#111214` canvas, `#191b1f` deck surface, `#22252b` raised keycap, `#2c3038` active/hover keycap, `1px solid #2e323a` hairlines).
- **Text Hierarchy**: Primary `#f3f4f6` (>= 13:1 on deck), Secondary `#a1a7b3` (>= 6.8:1 on deck), Muted `#828996` (>= 4.7:1 on deck).
- **Accent Discipline**: Neutral chassis (92%), warm amber signal `#f59e0b` for active focus/selection, emerald `#22c55e` for connected state, crimson `#ef4444` strictly for Power/Mute/Error states. Brand color strips (`3px` indicator bars) on the 9 one-click app keys keep tiles instantly scannable without neon card soup.
- **Typography**: System UI sans-serif (`Inter`, `Segoe UI`, system-ui) with `tabular-nums` for IP addresses, ports, and status telemetry.
- **Ergonomics**: Minimum `44x44px` touch targets on all keys, concentric nested radii (`R_outer = R_inner + padding`), `:active` physical press (`translateY(1px)`), explicit `:focus-visible` ring, zero horizontal overflow from `320px` to `1920px+`, `prefers-reduced-motion` respected.
