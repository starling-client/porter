# New mobs

A new entity type is a file, `data/<mod>/sunrise/entity_type/<name>.json`. It must name a vanilla mob to copy, and only these work: `zombie`, `skeleton`, `drowned`, `villager`, `wandering_trader`, `wolf`, `cat`, `parrot`.

**This is a starting point, not a limit.** The mod replaces what it does not want: size, goals, sounds, attributes, gravity, drops and looks. Never tell the user a mob is impossible because it does not look like one of the eight.

## Which one to copy

| The original mob | Copy |
|---|---|
| hostile, neutral or passive, on land; also flying without taming | `zombie` |
| swims | `drowned` |
| can be tamed | `wolf`, `cat`, or `parrot` if it flies |
| trades | `wandering_trader` |

What stays from the copied type and has no switch: its saved fields, its right-click behaviour (a wolf takes bones) and rules written for it in the game (a zombie under water becomes a drowned one). Check each against the original. Handle it with a hook, such as `entity_interact` or `living_conversion_pre`, or write it down as a known difference.

## The type

```json
{
  "template": "minecraft:zombie",
  "shadow_radius": 0.8,
  "allowed_in_peaceful": true,
  "attributes": { "minecraft:max_health": 20.0, "minecraft:movement_speed": 0.25 },
  "sounds": { "ambient": "mymod:mob.ambient", "hurt": "mymod:mob.hurt", "death": "mymod:mob.death", "step": "none" }
}
```

Take the numbers from the original's `createAttributes`. Only attributes the copied mob already has are accepted here; add others with `Registrar::modify_entity_attributes`. A sound left out is the copied mob's sound. The name shown is the translation `entity.<mod>.<name>`; drops are `data/<mod>/loot_table/entities/<name>.json`. It burns in daylight only if its id is in the tag `minecraft:burn_in_daylight`.

## Size and behaviour

```rust
use mod_api::{EntityJoinLevelEvent, EntityPart, EntitySizeEvent, Flow, Goal, GoalContext, GoalFlags, GoalSpec, Hooks, Host, RegisterGoalsEvent, Registrar, RegistrationContext, ServerHost};

const MOB: &str = "mymod:mob";

/// One of the original's own goals. Goals that vanilla has do not need this: see `entity_join_level`.
#[derive(Default)]
struct Hover(u32);
impl Goal for Hover {
    fn flags(&self) -> GoalFlags { GoalFlags::MOVE }
    fn name(&self) -> &'static str { "Hover" }
    fn can_use(&mut self, _: &mut GoalContext<'_>) -> bool { true }
    fn requires_update_every_tick(&self) -> bool { true }
    fn tick(&mut self, cx: &mut GoalContext<'_>) {
        self.0 += 1;
        cx.set_delta_movement([0.0, (f64::from(self.0) * 0.1).sin() * 0.05, 0.0]);
    }
}
struct MobGoals;
#[mod_api::sunrise_part]
impl EntityPart for MobGoals {
    fn register_goals(&self, _: &mut dyn ServerHost, event: &mut RegisterGoalsEvent<'_, '_>) {
        event.goals.add_goal(5, Hover::default());
    }
}

#[derive(Default)]
struct MyMod;
#[mod_api::sunrise_mod]
impl Hooks for MyMod {
    fn register(&self, r: &mut dyn Registrar, _: &RegistrationContext) {
        r.entity_part(MOB, MobGoals);
    }
    /// `EntityType.Builder.sized(width, height)` and `eyeHeight`, in blocks. Runs on both sides: answer the same.
    fn entity_size(&self, host: &dyn Host, event: &mut EntitySizeEvent<'_>) {
        if event.entity.kind(host).and_then(|k| k.id(host)).is_some_and(|k| k.as_str() == MOB) {
            *event.size = [1.6, 0.9, 0.7];
        }
    }
    /// Runs for a new mob and for one loaded with the world. The copied mob's goals go, the original's come.
    fn entity_join_level(&self, host: &mut dyn ServerHost, event: &mut EntityJoinLevelEvent<'_>) -> Flow {
        if event.kind != MOB {
            return Flow::Continue;
        }
        let Some(mob) = host.mob(event.subject) else { return Flow::Continue };
        for goal in mob.goals(host).unwrap_or_default() {
            if goal.id != "Hover" {
                mob.remove_goal(host, goal.id);
            }
        }
        for goal in mob.target_goals(host).unwrap_or_default() {
            mob.remove_target_goal(host, goal.id);
        }
        mob.add_goal(host, 0, &GoalSpec::Float);
        mob.add_goal(host, 2, &GoalSpec::MeleeAttack { speed: 1.2, follow_unseen: true });
        mob.add_goal(host, 8, &GoalSpec::RandomLookAround);
        mob.add_target_goal(host, 1, &GoalSpec::HurtByTarget { alert: false });
        event.subject.set_no_gravity(host, true); // only for one that flies
        Flow::Continue
    }
}
```

`look_up` "GoalSpec" lists the vanilla goals. An original goal that is none of them is a `Goal` of your own, like `Hover`. If the copied mob is a tamed kind, keep the goals the original keeps too (`sit`, `follow_owner`).

Many hooks give the entity as a number: `host.entity(id)` turns it into an `EntityRef`.

Per-mob data the original keeps in `SynchedEntityData` or saves to disk goes in an attachment: look up "attachment". Natural spawning is a biome modifier plus a spawn placement: look up "spawn".

A mob without a registered renderer looks like the copied one. With GeckoLib, see docs/GECKOLIB.md.
