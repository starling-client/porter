//! Draws GeckoLib mobs. Written by the porter: use it as it is, and put the mod's own code in other files.
//! It does what GeckoLib's `GeoEntityRenderer` does around the model (facing, death fall, hurt tint, scale,
//! head turn, one texture per variant), which the Rust library leaves to the mod.
#![allow(dead_code)]
use geckolib::{AnimatableInstanceCache, AnimationController, AnimationProcessor, BoneSnapshots, DataTickets, GeoRenderState, renderer::submit_geo_model};
use geckolib::network::PendingAnimCommand;
use mod_api::{BlockEntityDrawContext, EntityRef, EntityRenderState, EntityRenderer, PayloadId, Registrar, ServerHost, ToClient};
use std::{collections::HashMap, sync::{Arc, OnceLock}};

/// (entity, controller, animation)
type Trigger = (u32, String, String);
static TRIGGER: OnceLock<ToClient<Trigger>> = OnceLock::new();

/// Call once in `register`, with a name of the mod (`mymod:animation`), to use `trigger`.
pub fn register_triggers(r: &mut dyn Registrar, id: &str) {
    let mut payloads = r.payload_handlers();
    let token = payloads.registrar("1").play_to_client_typed::<Trigger>(PayloadId(id.into()), |(entity, controller, anim_name), _| {
        geckolib::runtime().triggers().push_entity(entity, PendingAnimCommand::Trigger { controller_name: Some(controller), anim_name });
        Ok(())
    });
    let _ = TRIGGER.set(token);
}

/// `triggerAnim(controller, animation)` on the server: everyone who sees the entity plays it once.
/// The controller must have it as a `triggerable_anim`.
pub fn trigger(host: &mut dyn ServerHost, entity: EntityRef, controller: &str, animation: &str) {
    if let Some(token) = TRIGGER.get() {
        let _ = token.send_tracking_entity(host, entity, false, &(entity.id(), controller.into(), animation.into()));
    }
}

type Controllers = Box<dyn Fn() -> Vec<AnimationController> + Send + Sync>;
type Texture = Box<dyn Fn(&EntityRenderState) -> String + Send + Sync>;
type Size = Box<dyn Fn(&EntityRenderState) -> f32 + Send + Sync>;

pub struct GeckoMob {
    model: String,
    animations: String,
    texture: Texture,
    controllers: Controllers,
    head: Option<String>,
    scale: Size,
    death_angle: f32,
    instances: Arc<AnimatableInstanceCache>,
}

impl GeckoMob {
    /// `model` and `animations` are ids of files in `assets/<mod>/geckolib/models/` and `.../animations/`
    /// (`mymod:entity/x`); `texture` is the PNG under `textures/` without `.png` (`mymod:entity/x`).
    pub fn new(model: &str, animations: &str, texture: &str) -> Self {
        let instances = Arc::new(AnimatableInstanceCache::new());
        geckolib::runtime().register_instance_cache(&instances);
        let texture = texture.to_owned();
        Self {
            model: model.into(),
            animations: animations.into(),
            texture: Box::new(move |_| texture.clone()),
            controllers: Box::new(Vec::new),
            head: None,
            scale: Box::new(|_| 1.0),
            death_angle: 90.0,
            instances,
        }
    }
    /// `registerControllers`: the list is built once for each entity.
    pub fn controllers(mut self, f: impl Fn() -> Vec<AnimationController> + Send + Sync + 'static) -> Self {
        self.controllers = Box::new(f);
        self
    }
    /// `getTextureResource` when it depends on the entity.
    pub fn texture_for(mut self, f: impl Fn(&EntityRenderState) -> String + Send + Sync + 'static) -> Self {
        self.texture = Box::new(f);
        self
    }
    /// The bone the original's `setCustomAnimations` turns to where the mob looks.
    pub fn head(mut self, bone: &str) -> Self {
        self.head = Some(bone.into());
        self
    }
    /// `withScale`, or a size that depends on the entity. A baby is not made smaller by itself: `living.is_baby` says which.
    pub fn scale_for(mut self, f: impl Fn(&EntityRenderState) -> f32 + Send + Sync + 'static) -> Self {
        self.scale = Box::new(f);
        self
    }
    /// `getDeathMaxRotation`: 90 unless the original says otherwise; 0 when it has its own death animation.
    pub fn death_angle(mut self, degrees: f32) -> Self {
        self.death_angle = degrees;
        self
    }

    fn pose(&self, model: &geckolib::BakedGeoModel, entity: &EntityRenderState) -> BoneSnapshots {
        let (age, living, runtime) = (f64::from(entity.age), entity.living, geckolib::runtime());
        let moving = living.is_some_and(|l| l.walk_animation_speed > 0.015);
        let mut state = GeoRenderState::new(age, entity.partial, 0);
        state.add_data(DataTickets::TICK, age);
        state.add_data(DataTickets::POSITION, entity.position);
        state.add_data(DataTickets::ENTITY_YAW, entity.yaw);
        state.add_data(DataTickets::ENTITY_PITCH, entity.pitch);
        if let Some(l) = living {
            state.add_data(DataTickets::IS_MOVING, moving);
            state.add_data(DataTickets::IS_DEAD_OR_DYING, l.death_time > 0.0);
            state.add_data(DataTickets::IS_BABY, l.is_baby);
            state.add_data(DataTickets::IS_IN_WATER, l.is_in_water);
            state.add_data(DataTickets::ENTITY_BODY_YAW, l.body_rot);
        }
        let animations = runtime.cache().get_animations(&self.animations);
        let manager = self.instances.manager_for(i64::from(entity.id), |m| (self.controllers)().into_iter().for_each(|c| m.add_controller(c)));
        let mut manager = manager.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        runtime.triggers().drain_entity(entity.id, &mut manager, age);
        let first = manager.mark_rendered_at(age);
        let mut bones = BoneSnapshots::from_model(model);
        for c in manager.controllers_mut() {
            let now = c.extract_state(age, first, entity.partial, moving, &state, HashMap::new(), |name| animations.as_ref().and_then(|a| a.get(name).cloned()));
            if let Some(now) = now {
                AnimationProcessor::apply_controller_state_with_life_time(&now, &mut bones, Some(age / 20.0));
            }
        }
        if let (Some(head), Some(l)) = (self.head.as_ref().and_then(|h| bones.get_mut(h)), living) {
            head.rotation.x = -l.x_rot.to_radians();
            head.rotation.y = -l.y_rot.to_radians();
        }
        bones
    }
}

impl EntityRenderer for GeckoMob {
    fn submit(&self, entity: &EntityRenderState, draw: &mut dyn BlockEntityDrawContext) -> Result<(), String> {
        let Some(model) = geckolib::runtime().cache().get_model(&self.model) else {
            return Err(format!("no GeckoLib model {}: check assets/<mod>/geckolib/models/", self.model));
        };
        let bones = self.pose(&model, entity);
        let (mut scale, mut tint) = ((self.scale)(entity), 0xFF_FFFF);
        draw.push();
        if let Some(l) = entity.living {
            scale *= l.scale;
            draw.rotate_about([0.0, 1.0, 0.0], 180.0 - l.body_rot, [0.0; 3]);
            if l.death_time > 0.0 {
                let fall = ((l.death_time - 1.0).max(0.0) / 20.0 * 1.6).sqrt().min(1.0);
                draw.rotate_about([0.0, 0.0, 1.0], fall * self.death_angle, [0.0; 3]);
            }
            if l.has_red_overlay {
                tint = 0xFF_8080;
            }
        } else {
            draw.rotate_about([0.0, 1.0, 0.0], 180.0 - entity.yaw, [0.0; 3]);
        }
        draw.scale([scale; 3]);
        submit_geo_model(&model, &bones, &(self.texture)(entity), tint, &mut Corners(draw));
        draw.pop();
        Ok(())
    }
}

/// The library hands `quad` its corners from the top right; the game reads them from the top left.
pub struct Corners<'a>(pub &'a mut dyn BlockEntityDrawContext);
impl BlockEntityDrawContext for Corners<'_> {
    fn push(&mut self) {
        self.0.push()
    }
    fn pop(&mut self) {
        self.0.pop()
    }
    fn translate(&mut self, by: [f32; 3]) {
        self.0.translate(by)
    }
    fn rotate_about(&mut self, axis: [f32; 3], degrees: f32, pivot: [f32; 3]) {
        self.0.rotate_about(axis, degrees, pivot)
    }
    fn scale(&mut self, by: [f32; 3]) {
        self.0.scale(by)
    }
    fn quad(&mut self, sprite: &str, [a, b, c, d]: [[f32; 3]; 4], [u0, v0, u1, v1]: [f32; 4], tint: u32) -> bool {
        self.0.quad(sprite, [b, c, d, a], [u1, v0, u0, v1], tint)
    }
}
