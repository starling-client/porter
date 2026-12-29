//! The numbers of the original's LivingEntityMixin, with no game access, so they can be tested.

/// Vanilla's speed limit on a climbable, `0.15F` widened.
pub const LIMIT: f64 = 0.15_f32 as f64;
/// Vanilla's speed up a climbable.
pub const VANILLA_CLIMB: f64 = 0.2;

/// `Mth.clampedMap`.
pub fn clamped_map(x: f64, a: f64, b: f64, from: f64, to: f64) -> f64 {
    // TODO phase 1: like Mth.clampedMap. Returns `from` until done.
    let _ = (x, a, b, to);
    from
}

/// The lowest vertical speed going down.
pub fn max_down_speed(pitch: f32, down_ticks: u32) -> f64 {
    // TODO phase 1: better_climbing_modifyVerticalMovementWhenClimbing. For now, the game's value.
    let _ = (pitch, down_ticks);
    -LIMIT
}

/// The vertical speed going up; `current` is the speed after the move.
pub fn climb_up_speed(up_ticks: u32, current: f64) -> f64 {
    // TODO phase 1: better_climbing_allowJumpingInLadderAndSpeedUpClimbing. For now, the game's value.
    let _ = (up_ticks, current);
    VANILLA_CLIMB
}

#[cfg(test)]
mod tests {
    use super::*;
    fn near(a: f64, b: f64) {
        assert!((a - b).abs() < 1e-7, "{a} != {b}");
    }
    #[test]
    fn down() {
        near(max_down_speed(0.0, 0), -0.15);
        near(max_down_speed(20.0, 0), -0.15);
        near(max_down_speed(55.0, 0), -0.275);
        near(max_down_speed(90.0, 0), -0.4);
        near(max_down_speed(90.0, 30), -0.5);
        near(max_down_speed(90.0, 60), -0.6);
        near(max_down_speed(90.0, 500), -0.6);
    }
    #[test]
    fn up() {
        near(climb_up_speed(0, 0.0), 0.25);
        near(climb_up_speed(30, 0.0), 0.375);
        near(climb_up_speed(60, 0.0), 0.5);
        near(climb_up_speed(500, 0.0), 0.5);
        near(climb_up_speed(0, 0.42), 0.42);
    }
}
