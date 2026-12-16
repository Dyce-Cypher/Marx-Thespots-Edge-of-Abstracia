/*
 * Edge of Abstracia configuration.
 *
 * This file contains tuning values only. Rendering objects, player state, and
 * runtime collections belong to the systems that consume these values.
 */

// World scale and streaming.
export const TAU = Math.PI * 2;
export const CHUNK_SIZE = 620;
export const VIEW_DISTANCE = 2;
export const PLAY_AREA_SCALE = 2;
export const ISLANDS_PER_CHUNK = 2;
export const FIRST_PERSON_CAMERA_DISTANCE = .85;
export const ISLAND_VIEW_DISTANCE = CHUNK_SIZE * (VIEW_DISTANCE + .8) * PLAY_AREA_SCALE;
export const ISLAND_STREAM_BOUND_RADIUS = 520;
export const STREAM_RETENTION_DISTANCE = CHUNK_SIZE * 1.15;
export const ISLAND_VIEW_HALF_ANGLE_FIRST_PERSON = 24 * Math.PI / 180;
export const ISLAND_VIEW_HALF_ANGLE_THIRD_PERSON = 72 * Math.PI / 180;
export const SHAPE_STREAM_BOUND_RADIUS = 1560;
export const SHAPE_STREAM_RETENTION_DISTANCE = CHUNK_SIZE * 1.15;
export const FOG_RENDER_MARGIN = 0;

// Shape and ambient object population.
export const SHAPES_PER_CHUNK_MIN = 16;
export const SHAPES_PER_CHUNK_MAX = 24;
export const SHAPE_MIN_SIZE = 4;
export const SHAPE_MAX_SIZE = 24;
export const SMALLEST_ISLAND_RADIUS = 16 * 1.35;
export const SHAPE_OPACITY = .62;
export const SHAPE_FADE_DELAY = .22;
// Keep procedural objects distributed across almost the entire active play
// radius instead of concentrating them near the player.
export const OBJECT_SPAWN_MIN_DISTANCE = ISLAND_VIEW_DISTANCE * .04;
export const OBJECT_SPAWN_MAX_DISTANCE = ISLAND_VIEW_DISTANCE * .92;

// Distant atmosphere and autonomous trail population.
export const AUTONOMOUS_MARBLE_COUNT = 14;
export const AUTONOMOUS_TRAIL_POINTS = 28;
export const AUTONOMOUS_TRAIL_TICK = .065;
export const AUTONOMOUS_MIN_RADIUS = ISLAND_VIEW_DISTANCE * .6;
export const AUTONOMOUS_MAX_RADIUS = ISLAND_VIEW_DISTANCE * 1.25;
export const AUTONOMOUS_RECENTER_DISTANCE = ISLAND_VIEW_DISTANCE * 1.45;

// Gravity, world limits, and movement.
export const ISLAND_GRAVITY_ACCELERATION = 30;
export const GRAVITY_ORIENTATION_RESPONSE = 2.4;
export const WORLD_TOP = 1500;
export const WORLD_BOTTOM = -WORLD_TOP;
export const WORLD_SPAWN_MARGIN = 120;
export const WORLD_REBASE_LIMIT = 3600;
export const WORLD_BOUNDARY_ZONE = 220;
export const GROUND_ACCELERATION = 65;
export const AIR_ACCELERATION = 18;
export const FLIGHT_ACCELERATION = 110;
export const GROUND_FRICTION = 2.15;
export const AIR_DRAG = .22;
export const GROUND_MAX_SPEED = 55;
export const AIR_MAX_SPEED = 68;
export const FLIGHT_MAX_SPEED = 240;
export const FLIGHT_DRAG = .72;
export const JUMP_SPEED = 36;
export const SPHERE_GRAVITY_HEIGHT = (JUMP_SPEED * JUMP_SPEED) / (2 * ISLAND_GRAVITY_ACCELERATION) * .75;

// Afterimage behavior.
export const AFTERIMAGE_SPEED_THRESHOLD = 90;
export const AFTERIMAGE_MAX_SPEED = 120;
export const AFTERIMAGE_TICK = 1 / 60;
export const AFTERIMAGE_LIFETIME = 2.2;
export const AFTERIMAGE_POOL_SIZE = 72;
