//! Better Climbing: the player's own movement on ladders and vines.
//! See PORTING.md: each phase says what to write in each hook.
mod climb;

use mod_api::{
    self, ClientHost, EntityMoveEvent, Flow, Hooks, LivingTravelEvent, LivingTravelMovedEvent,
    LoopContext, MovementInputUpdateEvent,
};

#[derive(Default)]
struct BetterClimbing;

#[mod_api::sunrise_mod]
impl Hooks for BetterClimbing {
    /// 1st in the tick: the only hook with a `host`, so the player is read here.
    fn movement_input_update(&self, _host: &dyn ClientHost, _event: &mut MovementInputUpdateEvent<'_>) {
        // TODO phase 2: store the player's state.
    }

    /// 2nd in the tick: before the move.
    fn living_travel(&self, _context: &dyn LoopContext, _event: &mut LivingTravelEvent<'_>) -> Flow {
        // TODO phase 3: velocity without the ladder limit.
        // TODO phase 4: the previous tick's climb and the counters.
        Flow::Continue
    }

    /// 3rd in the tick: the game already applied the ladder limit to `event.delta`.
    fn entity_move(&self, _context: &dyn LoopContext, _event: &mut EntityMoveEvent<'_>) -> Flow {
        // TODO phase 3: replace the game's limit with the mod's.
        Flow::Continue
    }

    /// 4th in the tick: after collision, before gravity.
    fn living_travel_moved(&self, _context: &dyn LoopContext, _event: &mut LivingTravelMovedEvent<'_>) {
        // TODO phase 3: give back the velocity used in the move.
        // TODO phase 4: record whether a wall was touched.
    }
}
