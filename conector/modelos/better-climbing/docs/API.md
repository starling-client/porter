# API for this port

Use only what is here. If you need anything else, write it in PROGRESS.md and tell the user; do not invent names.

`use mod_api::{...}`: `ClientHost, EntityMoveEvent, Flow, Hooks, LivingTravelEvent, LivingTravelMovedEvent, LoopContext, LoopSide, MoveCause, MovementInputUpdateEvent, TravelMode`. The package is called `sunrise-mod-api` in Cargo.toml, but its name in code is `mod_api`.

## With `host` (only in `movement_input_update`)

```rust
host.local_player() -> Option<PlayerRef>
player.entity() -> EntityRef
entity.id() -> u32
entity.rotation(host) -> Option<[f32; 2]>        // [yaw, pitch]
entity.on_ground(host) -> Option<bool>
entity.is_crouching(host) -> Option<bool>
entity.is_sprinting(host) -> Option<bool>
host.living(entity) -> Option<LivingRef>
living.is_climbing(host) -> Option<bool>
living.attribute_value(host, "minecraft:gravity") -> Option<f64>
event.input.move_vector: [f32; 2]                // [sideways, forward]
```

## Events

```rust
LivingTravelEvent      { entity: u32, kind: &str, mode: TravelMode, input: &mut [f64; 3], velocity: &mut [f64; 3], cancelled: bool }
EntityMoveEvent        { entity: u32, kind: &str, cause: MoveCause, delta: &mut [f64; 3], cancelled: bool }
LivingTravelMovedEvent { entity: u32, kind: &str, mode: TravelMode, moved: [f64; 3], on_ground_before: bool, on_ground: bool, jumping: bool, velocity: &mut [f64; 3] }

context.side() -> LoopSide        // LoopSide::Client or LoopSide::Server
TravelMode::{Air, Water, Lava, Glide, Flying, VelocityOnly}
MoveCause::SelfMovement           // the body's own movement
Flow::Continue                    // Flow::Cancel prevents the move: do not use it here
```

Hooks take `&self` and may run on more than one thread. Mutable state lives in a `static STATE: Mutex<State>`. Do not hold the lock while calling another function that also takes it.
