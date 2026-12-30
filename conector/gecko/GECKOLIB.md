# GeckoLib

The library is connected: do not add it again and do not write a model loader. `src/gecko.rs` draws the mob. It already turns it to face the right way, tints it red when hurt, tips it over on death and moves the head, so do not do these again. Do not write the bones or animations in code: they are read from the files listed at the end.

A file id is `<mod>:<path>` inside `assets/<mod>/geckolib/models/` (`.geo.json`) or `assets/<mod>/geckolib/animations/` (`.animation.json`). They were moved there from the original's `geo/` and `animations/`.

A texture is `<mod>:entity/x` for `assets/<mod>/textures/entity/x.png`. Folders other than `entity`, `item` and `block` must be listed in `assets/minecraft/atlases/blocks.json`: `{"sources":[{"type":"minecraft:directory","source":"armor","prefix":"armor/"}]}`.

## A mob

```rust
mod gecko;
use gecko::GeckoMob;
use geckolib::{AnimationController, PlayState, RawAnimation};
use mod_api::{Hooks, RegisterEntityRenderersEvent, RegistrationContext};
use std::sync::Arc;

fn mob() -> GeckoMob {
    GeckoMob::new("mymod:entity/mob", "mymod:entity/mob", "mymod:entity/mob")
        // registerControllers: (name, transition ticks, handler)
        .controllers(|| {
            vec![
                AnimationController::new("walk", 5, |test| {
                    let name = if test.is_moving() { "animation.mob.walk" } else { "animation.mob.idle" };
                    test.set_and_continue(RawAnimation::begin().then_loop(name))
                }),
                // A second one only if the original has it. This plays only when the server asks.
                AnimationController::new("attack", 0, |_| PlayState::Stop)
                    .triggerable_anim("bite", RawAnimation::begin().then_play("animation.mob.bite")),
            ]
        })
        // Leave out what the original does not have.
        .head("head")
        .texture_for(|e| if e.living.is_some_and(|l| l.is_baby) { "mymod:entity/mob_baby" } else { "mymod:entity/mob" }.into())
        .scale_for(|e| if e.living.is_some_and(|l| l.is_baby) { 0.5 } else { 1.0 })
}

// inside `impl Hooks for MyMod`
fn register_entity_renderers(&self, _: &RegistrationContext, event: &mut RegisterEntityRenderersEvent<'_>) {
    event.renderers.register("mymod:mob".into(), Arc::new(mob()));
}
```

## From the Java

| Original | Here |
|---|---|
| `getModelResource`, `getAnimationResource`, `getTextureResource` | the three names of `GeckoMob::new`, `.texture_for` |
| `setCustomAnimations` that turns the head | `.head("<bone>")` |
| `thenLoop`, `thenPlay`, `thenWait`, `thenPlayAndHold`, `thenPlayXTimes` | `then_loop`, `then_play`, `then_wait`, `then_play_and_hold`, `then_play_x_times` |
| `state.isMoving()` | `test.is_moving()` |
| `PlayState.STOP` / `CONTINUE` | `PlayState::Stop` / `PlayState::Continue` |
| `controller.setAnimationSpeed(x)` | `.with_animation_speed(x)` on the controller |
| `triggerAnim(controller, animation)` | on the server: `gecko::trigger(host, entity, "attack", "bite")`, after `gecko::register_triggers(r, "mymod:animation")` once in `register` |
| `withScale`, `getDeathMaxRotation` | `.scale_for`, `.death_angle` |

Keep the original's controllers one for one: same number, names and transition ticks. Controllers play on top of each other, so an original with one controller that picks between idle, walk and lying down needs one here too. Split in two, the idle pose leaks into the other.

The handler receives only what the frame has: `test.get_data(DataTickets::IS_IN_WATER)`, `IS_BABY`, `IS_DEAD_OR_DYING`, `ENTITY_PITCH`, `POSITION`. For anything else the entity knows (angry, sitting), use a synced attachment or a triggered animation.

`look_up` does not know GeckoLib. Use only the names in this file and in src/gecko.rs. If the original needs more, say so in PROGRESS.md as a known difference.
