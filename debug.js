/*
 * Edge of Abstracia debug system.
 *
 * This module owns diagnostic visuals and readouts only. Gameplay systems
 * provide live state through getState(), so debug tools do not become a second
 * physics or streaming implementation.
 */

// FUNCTION: createDebugSystem — creates and returns the complete debug feature set.
export function createDebugSystem(options) {
  const {
    THREE,
    scene,
    camera,
    player,
    marble,
    colliders,
    chunks,
    afterimagePool,
    debugReadout,
    viewDistance,
    streamBound,
    afterimagePoolSize,
    viewConeEdges,
    getState
  } = options;

  const debugGroup = new THREE.Group();
  debugGroup.visible = false;
  scene.add(debugGroup);
  const debugEntries = new Map();
  const gravityDebugEntries = new Map();
  const debugPlayer = new THREE.Mesh(
    new THREE.SphereGeometry(player.radius, 16, 10),
    new THREE.MeshBasicMaterial({ color: 0xffe66b, wireframe: true, transparent: true, opacity: .9, depthTest: false })
  );
  debugGroup.add(debugPlayer);

  const debugHalo = new THREE.Group();
  const haloSphere = new THREE.Mesh(
    new THREE.SphereGeometry(player.radius * 2.1, 24, 16),
    new THREE.MeshBasicMaterial({ color: 0x91f7ff, wireframe: true, transparent: true, opacity: .34, depthTest: false })
  );
  const haloRingX = new THREE.Mesh(
    new THREE.TorusGeometry(player.radius * 1.8, .045, 6, 36),
    new THREE.MeshBasicMaterial({ color: 0xff6675, transparent: true, opacity: .9, depthTest: false })
  );
  const haloRingY = new THREE.Mesh(
    new THREE.TorusGeometry(player.radius * 1.8, .045, 6, 36),
    new THREE.MeshBasicMaterial({ color: 0x73f58d, transparent: true, opacity: .9, depthTest: false })
  );
  const haloRingZ = new THREE.Mesh(
    new THREE.TorusGeometry(player.radius * 1.8, .045, 6, 36),
    new THREE.MeshBasicMaterial({ color: 0x66aaff, transparent: true, opacity: .9, depthTest: false })
  );
  haloRingX.rotation.y = Math.PI * .5;
  haloRingY.rotation.x = Math.PI * .5;
  debugHalo.add(haloSphere, haloRingX, haloRingY, haloRingZ);
  debugGroup.add(debugHalo);

  const debugTrident = new THREE.Group();
  const tridentX = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(), 5.5, 0xff5968, 1.2, .7);
  const tridentY = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(), 5.5, 0x70f58a, 1.2, .7);
  const tridentZ = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(), 5.5, 0x5ea5ff, 1.2, .7);
  for (const arrow of [tridentX, tridentY, tridentZ]) {
    arrow.line.material.depthTest = false;
    arrow.cone.material.depthTest = false;
    arrow.line.material.fog = false;
    arrow.cone.material.fog = false;
  }
  debugTrident.add(tridentX, tridentY, tridentZ);
  debugTrident.visible = false;
  debugTrident.frustumCulled = false;
  debugTrident.renderOrder = 100;
  scene.add(debugTrident);

  const gravityArrow = new THREE.ArrowHelper(new THREE.Vector3(0, -1, 0), new THREE.Vector3(), 9, 0xffd166, 1.8, 1.1);
  gravityArrow.visible = false;
  debugGroup.add(gravityArrow);

  const viewConeCorners = Array.from({ length: 8 }, () => new THREE.Vector3());
  const viewConeGeometry = new THREE.BufferGeometry();
  viewConeGeometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(viewConeEdges.length * 2 * 3), 3));
  const viewCone = new THREE.LineSegments(
    viewConeGeometry,
    new THREE.LineBasicMaterial({ color: 0x65e6ff, transparent: true, opacity: .3, depthTest: false, depthWrite: false, fog: false })
  );
  viewCone.visible = false;
  viewCone.renderOrder = 19;
  viewCone.frustumCulled = false;
  debugGroup.add(viewCone);

  let debugMode = false;
  const debugReadoutElement = debugReadout || document.querySelector('#debug-readout');
  const temp = new THREE.Vector3();
  const collisionLocal = new THREE.Vector3();
  const debugWorldQuaternion = new THREE.Quaternion();

  // FUNCTION: createDebugCollider — builds a wireframe visualization for one collider type.
  function createDebugCollider(collider) {
    const info = collider.userData.collider;
    const isIsland = info.type === 'island';
    let visual;
    if (isIsland) {
      if (info.islandType === 'sphere') {
        visual = new THREE.Mesh(
          new THREE.SphereGeometry(info.sphereRadius, 24, 14),
          new THREE.MeshBasicMaterial({ color: 0x66f5ff, wireframe: true, transparent: true, opacity: .78, depthTest: false })
        );
        debugGroup.add(visual);
        debugEntries.set(collider, visual);
        return visual;
      }
      const lineVertices = [];
      for (let i = 0; i < info.topPolygon.length; i++) {
        const j = (i + 1) % info.topPolygon.length;
        const [tx, tz] = info.topPolygon[i], [tnx, tnz] = info.topPolygon[j];
        const [bx, bz] = info.bottomPolygon[i], [bnx, bnz] = info.bottomPolygon[j];
        const bottomOffset = info.bottomY - info.topY;
        lineVertices.push(tx, 0, tz, tnx, 0, tnz);
        lineVertices.push(bx, bottomOffset, bz, bnx, bottomOffset, bnz);
        lineVertices.push(bx, bottomOffset, bz, tx, 0, tz);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(lineVertices, 3));
      visual = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0x66f5ff, transparent: true, opacity: .78, depthTest: false }));
    } else if (info.type === 'shape') {
      let geometry;
      if (info.shape === 'box' || info.shape === 'cube' || info.shape === 'flat-rectangular-prism') geometry = new THREE.BoxGeometry(info.halfExtents[0] * 2, info.halfExtents[1] * 2, info.halfExtents[2] * 2);
      else if (info.shape === 'cylinder') geometry = new THREE.CylinderGeometry(info.radius, info.radius, info.halfHeight * 2, 14, 1, true);
      else if (info.shape === 'triangular-prism') geometry = new THREE.CylinderGeometry(info.radius, info.radius, info.radius * 2, 3, 1, true);
      else if (info.shape === 'cone') geometry = new THREE.ConeGeometry(info.radius, info.radius * 2, 14, 1, true);
      else geometry = new THREE.SphereGeometry(info.radius, 14, 10);
      visual = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: 0xffd166, wireframe: true, transparent: true, opacity: .62, depthTest: false }));
    } else {
      visual = new THREE.Mesh(
        new THREE.SphereGeometry(info.radius, 12, 8),
        new THREE.MeshBasicMaterial({ color: 0xff70d5, wireframe: true, transparent: true, opacity: .5, depthTest: false })
      );
    }
    debugGroup.add(visual);
    debugEntries.set(collider, visual);
    return visual;
  }

  // FUNCTION: createGravityDebugVisual — builds a visible gravity hemisphere or sphere field.
  function createGravityDebugVisual(collider) {
    const info = collider.userData.collider;
    const geometry = info.islandType === 'sphere'
      ? new THREE.SphereGeometry(info.gravityRadius, 32, 16)
      : new THREE.SphereGeometry(info.gravityRadius, 32, 16, 0, Math.PI * 2, 0, Math.PI * .5);
    const visual = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({ color: 0x4de9ff, wireframe: true, transparent: true, opacity: .16, depthTest: false, depthWrite: false })
    );
    visual.frustumCulled = false;
    visual.renderOrder = 20;
    debugGroup.add(visual);
    gravityDebugEntries.set(collider, visual);
    return visual;
  }

  // FUNCTION: updateDebugReadout — writes live movement, gravity, stream, and performance diagnostics.
  function updateDebugReadout(dt) {
    if (!debugMode || !debugReadoutElement) return;
    const state = getState();
    const { camera, cameraDistance, freeCameraEnabled, cameraCollisionHit, islandGlowEnabled, focusBlurEnabled, fogEnabled, fullbrightEnabled, spawnPosition, keys, fantasyGoalType, fantasyGoalWireframe, fantasyGoalColor, fantasyGoalColorIndex, fantasyGoalDistance, fantasyGoalBpm, fantasyGoalVisible, fantasyGoalFiltered, fantasyGoalState, fantasyGoalMatchCount, fantasyGoalColorMode, fantasyGoalColorMatch, fantasyGoalModeMatch, fantasyPhotocellMode, fantasyPhotocellLight, fantasyPhotocellLightReceived, fantasyPhotocellInterference, fantasyPhotocellSaturationInterference, fantasyPhotocellOpacityInterference, fantasyStaticLevel, fantasySignalLost, fantasyShapesFound, fantasyImuReceived, fantasyImuShakeEnergy, fantasyShapeDisplayMode, fantasyColorFilter, fantasyColorFilterTransition, fantasyPot, fantasyPotReceived, fantasyPotZone, fantasyPotAll, fantasyPotColor, fantasySerialConnected, fantasySerialSynchronized, fantasyGoalId, fantasyPicoGoalId, fantasyPicoGoalColor, fantasyPicoGoalColorIndex } = state;
    const horizontalSpeed = Math.hypot(player.velocity.x, player.velocity.z);
    const distanceFromSpawn = player.position.distanceTo(spawnPosition);
    const flightMode = !freeCameraEnabled && (keys.has('ShiftLeft') || keys.has('ShiftRight'));
    const afterimageCount = afterimagePool.reduce((count, sphere) => count + (sphere.active ? 1 : 0), 0);
    const shapeCount = colliders.reduce((count, collider) => count + (collider.userData.collider.type === 'shape' && collider.userData.collider.enabled !== false ? 1 : 0), 0);
    const gravityRadius = player.gravitationalIsland ? player.gravitationalIsland.userData.collider.gravityRadius : 0;
    const islandType = player.gravitationalIsland?.userData.collider.islandType?.toUpperCase() || 'NONE';
    const goalColorHex = Number.isFinite(fantasyGoalColor) ? `#${Math.max(0, fantasyGoalColor).toString(16).padStart(6, '0')}` : '---';
    const picoGoalColorHex = Number.isFinite(fantasyPicoGoalColor) ? `#${Math.max(0, fantasyPicoGoalColor).toString(16).padStart(6, '0')}` : '---';
    const colorNames = new Map([
      [0xe85a6a, 'RED'], [0xed9147, 'ORANGE'], [0xffd83d, 'YELLOW'],
      [0x7bd67e, 'GREEN'], [0x4ebbe5, 'BLUE'], [0x7889df, 'INDIGO'], [0xbd63d2, 'VIOLET']
    ]);
    const goalColorName = colorNames.get(fantasyGoalColor) || 'CUSTOM';
    const picoGoalColorName = colorNames.get(fantasyPicoGoalColor) || 'CUSTOM';
    const picoGoalColorIndexText = Number.isInteger(fantasyPicoGoalColorIndex) && fantasyPicoGoalColorIndex >= 0
      ? `${fantasyPicoGoalColorIndex + 1}/7`
      : '---';
    const colorLinkState = fantasySerialSynchronized
      ? (fantasyGoalColor === fantasyPicoGoalColor ? 'MATCH' : 'MISMATCH')
      : 'WAITING';
    const goalDistanceText = Number.isFinite(fantasyGoalDistance) ? `${fantasyGoalDistance.toFixed(1)} u` : 'NO MATCH IN RANGE';
    debugReadoutElement.textContent = [
      'DEBUG / LIVE PHYSICS',
      `SPEED       ${player.velocity.length().toFixed(1)} u/s`,
      `HORIZONTAL  ${horizontalSpeed.toFixed(1)} u/s`,
      `VERTICAL    ${player.velocity.y.toFixed(1)} u/s`,
      `HEIGHT      ${player.position.y.toFixed(1)}`,
      `FROM SPAWN  ${distanceFromSpawn.toFixed(1)}`,
      `POSITION X  ${player.position.x.toFixed(1)}`,
      `POSITION Y  ${player.position.y.toFixed(1)}`,
      `POSITION Z  ${player.position.z.toFixed(1)}`,
      `FLIGHT      ${flightMode ? 'ON' : 'OFF'}`,
      `FREE CAM    ${freeCameraEnabled ? 'ON' : 'OFF'} (C)`,
      `GROUNDED    ${player.grounded ? 'YES' : 'NO'}`,
      `DRIVE       ${player.driveTime.toFixed(2)} s`,
      `ISLAND GLOW ${islandGlowEnabled ? 'ON' : 'OFF'} (L)`,
      `GRAVITY     ${player.gravitationalIsland ? 'ISLAND FIELD' : 'FREE SPACE'}`,
      `ISLAND TYPE ${islandType}`,
      `GRAVITY ACC ${player.gravity.length().toFixed(1)} u/s2`,
      `FIELD RAD   ${gravityRadius.toFixed(1)} u`,
      `VIEW FOV    ${camera.fov.toFixed(0)} deg / ${camera.aspect.toFixed(2)} ar`,
      `VIEW RANGE  ${viewDistance.toFixed(0)} u`,
      `CONE BOUND  ${streamBound.toFixed(0)} u`,
      `CONE MODE   ${freeCameraEnabled ? 'FROZEN' : 'LIVE'}`,
      `CAM COLLIDE ${freeCameraEnabled ? 'OFF' : cameraCollisionHit ? 'HIT' : 'CLEAR'}`,
      `ZOOM        ${cameraDistance.toFixed(1)} u`,
      `GBLUR       ${focusBlurEnabled ? 'ON' : 'OFF'} (G)`,
      `FOG         ${fogEnabled ? 'ON' : 'OFF'} (F)`,
      `FULLBRIGHT  ${fullbrightEnabled ? 'ON' : 'OFF'} (B)`,
      `CHUNKS      ${chunks.size}`,
      `COLLIDERS   ${colliders.length}`,
      `SHAPES      ${shapeCount}`,
      `OBJECTIVE   ${fantasyGoalType ? fantasyGoalType.toUpperCase() : 'NONE'}`,
      `OBJ MODE    ${fantasyGoalType ? (fantasyGoalWireframe ? 'WIREFRAME' : 'SOLID') : '---'}`,
      `OBJ COLOR   ${goalColorName} ${goalColorHex}`,
      `OBJ RX CLR  ${picoGoalColorName} ${picoGoalColorHex}`,
      `OBJ RX IDX  ${picoGoalColorIndexText}`,
      `CLR LINK    ${colorLinkState}`,
      `OBJ DIST    ${goalDistanceText}`,
      `OBJ VIEW    ${fantasyGoalFiltered ? 'FILTERED' : fantasyGoalVisible ? 'VISIBLE' : 'OUT OF VIEW'}`,
      `OBJ BPM     ${Number.isFinite(fantasyGoalBpm) ? fantasyGoalBpm.toFixed(0) : '---'}`,
      `OBJ STATE   ${fantasyGoalState || '---'}`,
      `OBJ MATCHES  ${Number.isFinite(fantasyGoalMatchCount) ? fantasyGoalMatchCount : '---'}`,
      `OBJ COLOR    ${fantasyGoalColorMode || '---'}`,
      `FILTER MATCH ${fantasyGoalColorMatch === false ? 'WRONG' : 'MATCH'}`,
      `MODE MATCH   ${fantasyGoalModeMatch === false ? 'WAIT' : 'MATCH'}`,
      `SHAPE MODE   ${fantasyShapeDisplayMode || 'SOLID'}`,
      `PHOTOCELL    ${fantasyPhotocellMode || 'WAITING'}`,
      `LIGHT        ${fantasyPhotocellLightReceived && Number.isFinite(fantasyPhotocellLight) ? `${Math.round(fantasyPhotocellLight * 1023)} / 1023` : 'WAITING'}`,
      `INTERFERENCE ${fantasyPhotocellLightReceived ? `${Math.round((fantasyPhotocellInterference || 0) * 100)}%` : 'OFF'}`,
      `STATIC      ${fantasySignalLost ? 'SIGNAL LOST' : `${Math.round((fantasyStaticLevel || 0) * 100)}%`}`,
      `SHAPES FOUND ${Number.isFinite(fantasyShapesFound) ? fantasyShapesFound : 0}`,
      `IMU SHAKE   ${fantasyImuReceived ? `${Math.round((fantasyImuShakeEnergy || 0) * 100)}%` : 'WAITING'}`,
      `COLOR TINT   ${fantasyColorFilter || '---'}${fantasyColorFilterTransition > 0 ? ` ${(fantasyColorFilterTransition * 100).toFixed(0)}%` : ''}`,
      `OBJ LINK    ${fantasySerialConnected ? (fantasySerialSynchronized ? 'SYNCED' : 'WAITING') : 'OFFLINE'} ${fantasyGoalId ?? '---'}/${fantasyPicoGoalId ?? '---'}`,
      '- PICO -',
      `POT VALUE   ${fantasyPotReceived && Number.isFinite(fantasyPot) ? fantasyPot : '---'} / 1010`,
      `POT ZONE    ${fantasyPotReceived ? (fantasyPotAll ? 'ALL COLORS' : fantasyPotZone ? `${fantasyPotZone} / 7` : '---') : '---'}`,
      `POT COLOR   ${fantasyPotReceived ? (fantasyPotColor || '---') : 'WAITING'}`,
      `AFTERIMAGE  ${afterimageCount} / ${afterimagePoolSize}`,
      `FPS         ${(dt > 0 ? 1 / dt : 0).toFixed(0)}`
    ].join('\n');
  }

  // FUNCTION: updateDebugVisuals — synchronizes debug collider, gravity, halo, trident, and view-cone visuals.
  function updateDebugVisuals() {
    const state = getState();
    debugTrident.visible = debugMode;
    if (!debugMode) return;
    for (const [collider, visual] of debugEntries) {
      if (!colliders.includes(collider) || collider.userData.collider.enabled === false) {
        debugGroup.remove(visual);
        visual.geometry.dispose();
        visual.material.dispose();
        debugEntries.delete(collider);
      }
    }
    for (const [collider, visual] of gravityDebugEntries) {
      if (!colliders.includes(collider) || collider.userData.collider.enabled === false) {
        debugGroup.remove(visual);
        visual.geometry.dispose();
        visual.material.dispose();
        gravityDebugEntries.delete(collider);
      }
    }
    for (const collider of colliders) {
      const info = collider.userData.collider;
      if (info.enabled === false) continue;
      const visual = debugEntries.get(collider) || createDebugCollider(collider);
      collider.getWorldPosition(temp);
      visual.position.copy(temp);
      if (info.type === 'island') {
        collider.updateMatrixWorld(true);
        collider.getWorldQuaternion(debugWorldQuaternion);
        collisionLocal.set(0, info.islandType === 'sphere' ? (info.sphereCenterY || 0) : info.topY + .1, 0).applyMatrix4(collider.matrixWorld);
        visual.position.copy(collisionLocal);
        visual.quaternion.copy(debugWorldQuaternion);
      } else if (info.type === 'shape') {
        visual.quaternion.copy(collider.quaternion);
        const colliderColor = collider.material?.color?.getHex?.() ?? -1;
        const isObjective = info.shape === state.fantasyGoalType
          && Boolean(info.wireframe) === Boolean(state.fantasyGoalWireframe)
          && (Number.isInteger(state.fantasyGoalColorIndex) && Number.isInteger(collider.userData.colorIndex)
            ? collider.userData.colorIndex === state.fantasyGoalColorIndex
            : colliderColor === state.fantasyGoalColor);
        visual.material.color.set(isObjective ? 0x64ff9a : 0xffd166);
        visual.material.opacity = isObjective ? .98 : .62;
      }
      if (info.type === 'island') {
        const gravityVisual = gravityDebugEntries.get(collider) || createGravityDebugVisual(collider);
        collisionLocal.set(0, info.islandType === 'sphere' ? (info.sphereCenterY || 0) : info.topY, 0).applyMatrix4(collider.matrixWorld);
        gravityVisual.position.copy(collisionLocal);
        gravityVisual.quaternion.copy(debugWorldQuaternion);
        gravityVisual.material.color.set(collider === player.gravitationalIsland ? 0xffd166 : 0x4de9ff);
        gravityVisual.material.opacity = collider === player.gravitationalIsland ? .3 : .12;
      }
    }
    debugPlayer.position.copy(player.position);
    debugHalo.position.copy(player.position);
    debugHalo.quaternion.copy(marble.quaternion);
    camera.updateMatrixWorld(true);
    const tridentDistance = 12;
    const tridentHalfHeight = tridentDistance * Math.tan(THREE.MathUtils.degToRad(camera.fov * .5));
    const tridentHalfWidth = tridentHalfHeight * camera.aspect;
    debugTrident.position.set(tridentHalfWidth - 4.4, tridentHalfHeight - 4.4, -tridentDistance).applyMatrix4(camera.matrixWorld);
    debugTrident.quaternion.copy(state.spawnFrameQuaternion);
    gravityArrow.visible = Boolean(player.gravitationalIsland);
    if (gravityArrow.visible) {
      gravityArrow.position.copy(player.position);
      gravityArrow.setDirection(player.gravity.clone().normalize());
      gravityArrow.setLength(9, 1.8, 1.1);
    }
    viewCone.visible = debugMode;
    if (!viewCone.visible) return;
    const coneOrigin = state.freeCameraEnabled && state.freeViewConeLocked ? state.freeViewConeOrigin : camera.position;
    const coneQuaternion = state.freeCameraEnabled && state.freeViewConeLocked ? state.freeViewConeQuaternion : camera.quaternion;
    const nearDistance = Math.max(camera.near, 2);
    const farDistance = viewDistance;
    const nearHalfHeight = nearDistance * Math.tan(THREE.MathUtils.degToRad(camera.fov * .5));
    const farHalfHeight = farDistance * Math.tan(THREE.MathUtils.degToRad(camera.fov * .5));
    const nearHalfWidth = nearHalfHeight * camera.aspect;
    const farHalfWidth = farHalfHeight * camera.aspect;
    const corners = viewConeCorners;
    corners[0].set(-nearHalfWidth, -nearHalfHeight, -nearDistance);
    corners[1].set(-nearHalfWidth, nearHalfHeight, -nearDistance);
    corners[2].set(nearHalfWidth, nearHalfHeight, -nearDistance);
    corners[3].set(nearHalfWidth, -nearHalfHeight, -nearDistance);
    corners[4].set(-farHalfWidth, -farHalfHeight, -farDistance);
    corners[5].set(-farHalfWidth, farHalfHeight, -farDistance);
    corners[6].set(farHalfWidth, farHalfHeight, -farDistance);
    corners[7].set(farHalfWidth, -farHalfHeight, -farDistance);
    for (const corner of corners) corner.applyQuaternion(coneQuaternion).add(coneOrigin);
    const positions = viewCone.geometry.attributes.position.array;
    let offset = 0;
    for (const [from, to] of viewConeEdges) {
      const a = corners[from], b = corners[to];
      positions[offset++] = a.x;
      positions[offset++] = a.y;
      positions[offset++] = a.z;
      positions[offset++] = b.x;
      positions[offset++] = b.y;
      positions[offset++] = b.z;
    }
    viewCone.geometry.attributes.position.needsUpdate = true;
  }

  // FUNCTION: toggle — toggles the debug overlay and its readout visibility.
  function toggle() {
    debugMode = !debugMode;
    debugGroup.visible = debugMode;
    debugReadoutElement.hidden = !debugMode;
    updateDebugVisuals();
    updateDebugReadout(0);
  }

  return {
    get enabled() { return debugMode; },
    toggle,
    update: updateDebugVisuals,
    updateReadout: updateDebugReadout,
    isDebugObject(child) { return child === debugGroup || child === debugTrident; }
  };
}
