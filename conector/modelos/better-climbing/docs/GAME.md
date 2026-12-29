# What the game does in one tick of air movement

A description of how Starling (Minecraft 26.3) behaves. It is the same as Java.

1. **Key input.** `velocity += input_vector(input, speed, yaw)`. `speed` is `movement_speed` on ordinary ground, 0.02 in the air, or 0.026 sprinting in the air.
2. **Ladder limit**, only if the player is on a climbable: x and z are kept between -0.15 and 0.15; y never goes below -0.15. If y ended up negative and the player is crouching (not on scaffolding), y becomes 0. The 0.15 is an `f32` widened to `f64`: use `0.15_f32 as f64`.
3. **`entity_move` hook**, with `delta` = the limited velocity.
4. **Move and collision.** Uses the `delta` the hook left. In the velocity, an axis that hit something becomes 0; the others keep the value from step 2, not your `delta`.
5. **`living_travel_moved` hook.**
6. **Climbing up.** If the player hit a wall or is jumping, and is on a climbable (new position), y velocity = 0.2.
7. **Gravity and drag.** `y = (y - gravity) * 0.98`, with `0.98_f32` and a normal gravity of 0.08.

## `input_vector(input, speed, yaw)`

- `input` is `[sideways, vertical, forward]`. If the sum of squares is below 1e-7, the result is zero.
- If the length is above 1, divide by the length.
- Multiply by `speed` and rotate: `x = sideways*cos - forward*sin`, `z = forward*cos + sideways*sin`, with yaw in radians. y does not rotate.
