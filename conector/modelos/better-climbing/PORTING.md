# Better Climbing: how to finish the port

The original has a single mixin, `original/LivingEntityMixin.java`, with 5 parts. It changes how the **local player** moves on ladders and vines. Client side only.

## Why the mixin cannot be copied

| Java | Starling |
|---|---|
| `LivingEntity.handleOnClimbable` | `sunrise_world::living_air::handle_on_climbable` |
| `LivingEntity.handleRelativeFrictionAndCalculateMovement` | `sunrise_world::living_air::relative_friction_movement` |

Both functions are generic (`<W: LivingAirWorld>`), and the game **refuses a mixin on a generic function**. Do not try `[[native.mixin]]`. Four hooks give the same effect. They run in this order every tick (20 per second):

1. `movement_input_update`: the only one with a `host`. Read the player here.
2. `living_travel`: before the move.
3. *(the game adds the key input to the velocity and applies the ladder limit)*
4. `entity_move`: `event.delta` already has the game's limit applied.
5. `living_travel_moved`: after wall collision, before gravity.
6. *(if the player touched a wall or is jumping, and is on a climbable, the game sets the vertical velocity to 0.2; then it applies gravity)*

`docs/GAME.md` describes what the game does in steps 3 and 6. `docs/API.md` has the signatures.

## Phase 1: the numbers (`src/climb.rs`)

Write the three functions from the Java. The tests at the end of the file hold the right values; do not change them.

- `clamped_map`: below `a` returns `from`, above `b` returns `to`, proportional in between.
- `max_down_speed`: looking 20 to 90 degrees down goes from -0.15 to -0.4; over 60 ticks of going down it grows up to 1.5x.
- `climb_up_speed`: starts at 0.2 x 1.25 and doubles over 60 ticks; never below the current speed.

## Phase 2: read the player (`movement_input_update`)

The other hooks have no `host`, so store what they need in a `static Mutex`: entity id, yaw, pitch, crouching, climbing, on ground, has movement input, sprinting, and the attributes `minecraft:movement_speed` and `minecraft:gravity`.

- If there is no player, clear the id.
- `is_climbing` here is about the position where the previous tick **ended**. Phase 4 depends on that.
- In the other hooks, return early if `context.side()` is not `LoopSide::Client` or `event.entity` is not the stored player. A single-player world runs the server in the same process.

## Phase 3: going down and sideways

Java parts: `modifyHorizontalMovementWhenClimbing` and `modifyVerticalMovementWhenClimbing`.

1. In `living_travel`, only for `TravelMode::Air`: compute the **unlimited** velocity = `event.velocity` + key input. The key input is `Entity.getInputVector` (see `input_vector` in `docs/GAME.md`), with speed 0.02 in the air, 0.026 sprinting, or `movement_speed` on the ground.
2. In `entity_move`, only for `MoveCause::SelfMovement` and while climbing:
   - x and z: if the game cut the value at 0.15, restore the unlimited value, **except** when the player is crouching off the ground;
   - y: if the game cut it at -0.15, use the greater of the unlimited value and `max_down_speed`. If `delta[1]` is 0 because the player is crouching, leave 0.
   - Store the final `delta`.
3. In `living_travel_moved`, while climbing: the game's velocity is still the cut one. For each axis that is **not** 0, set the stored `delta`. An axis at 0 hit something and stays 0.

## Phase 4: going up and the counters

Java parts: `incrementClimbTimer`, `allowJumpingInLadderAndSpeedUpClimbing` and `cancelNonDeliberateCollission`.

The 0.2 climb speed is set after the last hook, so correct it in the `living_travel` of the **next tick**.

1. In `living_travel_moved`, store: touched a wall (`|delta - moved|` of x or z >= 1e-5), `event.jumping` and the y velocity after the move.
2. In `living_travel`, before the phase 3 computation: climbed = on a climbable AND (touched a wall OR jumping).
3. The game left `(0.2 - gravity) * 0.98` in `event.velocity[1]`. Correct it only if it holds that value (difference below 1e-6); otherwise a hit or a jump changed the velocity and it must stay.
   - Climbed with movement input or jumping: set `(climb_up_speed(ticks, stored y) - gravity) * 0.98` and add 1 to the up counter.
   - Climbed with neither: set `(stored y - gravity) * 0.98`. This is what stops the player from climbing by just touching the ladder.
   - If the player did not climb with input or a jump, reset the up counter.
4. Down counter: add 1 if on a climbable, the stored y is below 0 and the pitch is above 20; otherwise reset it.
5. Outside `Air` mode, reset both counters.

## Known differences

With levitation, slow falling or a changed air drag attribute, the value in step 3 does not match and climbing up stays as in the normal game. Mention it in PROGRESS.md and to the user.

## Phase 5: test in game

In survival, with a ladder about 40 blocks tall against a wall:

| Do | Expected |
|---|---|
| Climb holding forward | Starts slightly faster than normal and speeds up for 3 s, to about 8 blocks per second |
| Release everything on the ladder | Goes down slowly, about 3 blocks per second |
| Look down and go down | Speeds up for 3 s, to about 12 blocks per second |
| Crouch on the ladder | Stays still |
| Touch the ladder with no key | Does not climb by itself |
