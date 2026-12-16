/*
 * Fantasy hardware/peripheral bridge.
 *
 * This module deliberately does not own gameplay physics. It translates
 * external inputs into a small state object that the site can use for
 * atmosphere, rendering quality, and the Pico TFT goal finder.
 *
 * Pico -> browser (newline-delimited JSON):
 *   {"light":421,"pot":683}
 *   LIGHT,421
 *   IMU,0.01,-0.02,1.00
 *
 * The live potentiometer path also accepts the compact form:
 *   POT,683
 *
 * Browser -> Pico:
 *   {"type":"goal","goal":{"x":...},"player":{"x":...},"signal":0.7}
 *   GOAL,...,photocellMode
 *   DATA,proximity,bpm,visible,filtered,colorMatch,modeMatch,filterIndex,staticLevel,shapesFound,signalLost
 */

const clamp01 = value => Math.max(0, Math.min(1, Number(value) || 0));
const lerp = (a, b, t) => a + (b - a) * t;

export function createFantasyController({ renderer, composer, camera, player, getGoalTelemetry = () => ({}) }) {
  const state = {
    light: 0.5,
    lightReceived: false,
    signal: 1,
    pot: 1023,
    potReceived: false,
    motion: { alpha: 0, beta: 0, gamma: 0 },
    imu: { x: 0, y: 0, z: 1 },
    imuReceived: false,
    imuShakeEnergy: 0,
    cameraConnected: false,
    imuConnected: false,
    serialConnected: false,
    serialSynchronized: false,
    goalId: 0,
    picoGoalId: null,
    picoGoalColor: null,
    picoGoalColorIndex: null,
    goal: null,
    proximity: 0,
    goalDistance: null,
    goalBpm: 50,
    goalVisible: false,
    goalFiltered: false,
    goalColorMatch: true,
    goalModeMatch: true,
    staticLevel: 0,
    shapesFound: 0,
    signalLost: false,
    photocellMode: 'SATURATION',
    photocellInterference: 0,
    photocellSaturationInterference: 0,
    photocellOpacityInterference: 0,
    lastPicoHeartbeat: null,
    colorFilterIndex: null,
    colorFilterName: 'UNSET',
    colorFilterTransition: 0,
    colorFilterAll: false,
    colorFilterIncomingIndex: null,
    shapeDisplayMode: 'solid',
    shapeDisplayWireframe: false,
    quality: { fps: 60, pixelRatio: Math.min(devicePixelRatio, 1.7) }
  };

  let serialPort = null;
  let serialWriter = null;
  let serialReader = null;
  let serialReadTask = null;
  let serialWriteQueue = Promise.resolve();
  let serialBuffer = '';
  let lastRenderAt = 0;
  let lastQualityUpdate = 0;
  let lastGoalSend = 0;
  let lastTelemetrySend = 0;
  let lastHeartbeatSend = 0;
  let lastGoalPacketId = null;
  let lastGoalPacketSentAt = 0;
  let motionListener = null;
  let videoElement = null;
  let reconnectTimer = null;
  let reconnectInFlight = false;
  let serialConnectTask = null;
  let preferredSerialInfo = null;
  let connectionMessage = '';

  const thermalPrint = document.createElement('div');
  thermalPrint.id = 'fantasy-thermal-print';
  thermalPrint.setAttribute('aria-hidden', 'true');
  thermalPrint.hidden = true;
  thermalPrint.style.cssText = [
    'position:fixed', 'inset:0', 'pointer-events:none', 'z-index:2',
    'opacity:0', 'mix-blend-mode:screen',
    'background:radial-gradient(ellipse at 30% 35%, rgba(255,125,32,.5), transparent 30%),radial-gradient(ellipse at 70% 65%, rgba(96,190,255,.42), transparent 36%),repeating-linear-gradient(0deg, rgba(255,190,90,.12) 0 1px, transparent 1px 5px)',
    'filter:contrast(1.25) saturate(.65)',
    'transition:opacity .2s ease'
  ].join(';');
  document.body.appendChild(thermalPrint);

  const status = document.createElement('div');
  status.id = 'fantasy-status';
  status.style.cssText = [
    'position:fixed', 'left:14px', 'bottom:14px', 'z-index:5',
    'font:10px/1.4 monospace', 'letter-spacing:.08em', 'color:rgba(210,235,255,.7)',
    'pointer-events:none', 'text-transform:uppercase', 'text-shadow:0 1px 4px #000'
  ].join(';');
  document.body.appendChild(status);

  const controls = document.createElement('div');
  controls.style.cssText = [
    'position:fixed', 'right:14px', 'bottom:14px', 'z-index:6',
    'display:flex', 'gap:6px', 'font:10px monospace', 'pointer-events:auto'
  ].join(';');
  const makeButton = (label, action) => {
    const button = document.createElement('button');
    button.textContent = label;
    button.type = 'button';
    button.style.cssText = 'padding:5px 7px;background:rgba(5,10,20,.8);border:1px solid rgba(170,220,255,.35);color:#d8efff;font:10px monospace;cursor:pointer';
    button.addEventListener('click', async () => {
      try {
        await action();
      } catch (error) {
        connectionMessage = `FANTASY ERROR: ${describeSerialError(error)}`;
        updateStatus();
      }
    });
    controls.appendChild(button);
    return button;
  };
  const picoLinkButton = makeButton('PICO LINK', connectSerial);
  makeButton('MOTION', enableMotion);
  makeButton('CAMERA', enableCamera);
  document.body.appendChild(controls);

  function updateStatus() {
    const linkState = state.serialConnected
      ? (state.serialSynchronized ? 'PICO SYNC' : 'PICO WAIT')
      : 'LOCAL';
    picoLinkButton.textContent = state.serialConnected
      ? (state.serialSynchronized ? 'PICO SYNC' : 'PICO WAIT')
      : 'PICO LINK';
    status.textContent = [
      `FANTASY LINK  ${linkState}`,
      `SIGNAL ${Math.round(state.signal * 100)}%  ${state.quality.fps}FPS`,
      `PROX ${Math.round(state.proximity * 100)}%`,
      `TINT ${state.colorFilterName || 'UNSET'}${state.colorFilterTransition > 0 ? ' SHIFTING' : ''}`,
      `SHAPES ${state.shapeDisplayMode.toUpperCase()}`,
      'THERMAL OFF',
      state.signalLost ? 'SIGNAL LOST' : state.goal ? 'GOAL LINKED' : 'GOAL UNSET',
      connectionMessage
    ].join('  /  ');
  }

  function applyQuality(now) {
    if (now - lastQualityUpdate < 250) return;
    lastQualityUpdate = now;
    const signal = state.signal;
    state.quality.fps = Math.round(lerp(12, 60, signal));
    state.quality.pixelRatio = lerp(.55, Math.min(devicePixelRatio, 1.7), signal);
    renderer.setPixelRatio(state.quality.pixelRatio);
    renderer.setSize(innerWidth, innerHeight, false);
    composer.setSize(innerWidth, innerHeight);
    document.documentElement.style.setProperty('--fantasy-clarity', signal.toFixed(3));
  }

  function parseMessage(message) {
    if (!message || typeof message !== 'object') return;
    if ('light' in message) {
      state.light = clamp01(Number(message.light) > 1 ? Number(message.light) / 1023 : message.light);
      state.lightReceived = true;
    }
    if ('pot' in message) {
      state.pot = Number(message.pot) || 0;
      state.potReceived = true;
      state.signal = clamp01(state.pot > 1 ? state.pot / 1023 : state.pot);
    }
    if ('signal' in message) state.signal = clamp01(message.signal);
    if (message.motion) Object.assign(state.motion, message.motion);
    if (message.goal) setGoal(message.goal);
    updateStatus();
  }

  function resetSerialState() {
    state.serialConnected = false;
    state.serialSynchronized = false;
    state.picoGoalId = null;
    state.picoGoalColor = null;
    state.picoGoalColorIndex = null;
    state.lastPicoHeartbeat = null;
    state.imuReceived = false;
    state.imuShakeEnergy = 0;
    state.lightReceived = false;
    state.photocellInterference = 0;
    state.photocellSaturationInterference = 0;
    state.photocellOpacityInterference = 0;
    lastGoalPacketId = null;
    lastGoalPacketSentAt = 0;
    lastHeartbeatSend = 0;
  }

  function markSerialOffline(scheduleRecovery = true) {
    resetSerialState();
    if (!connectionMessage) connectionMessage = 'CONNECTION LOST';
    updateStatus();
    if (scheduleRecovery) scheduleSerialRecovery();
  }

  function describeSerialError(error) {
    const name = error?.name ? `${error.name}: ` : '';
    const message = error?.message || String(error);
    return `${name}${message}`;
  }

  async function openSerialPort(port) {
    // Native-USB Pico boards can briefly re-enumerate after opening. Give that
    // reset window a few short chances before reporting a real failure.
    if (port.readable || port.writable) return;
    let lastError = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await port.open({ baudRate: 115200 });
        return;
      } catch (error) {
        lastError = error;
        if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)));
      }
    }
    throw lastError;
  }

  async function readSerial(portAtRead = serialPort) {
    if (!portAtRead?.readable) return;
    const decoder = new TextDecoder();
    const reader = portAtRead.readable.getReader();
    serialReader = reader;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        serialBuffer += decoder.decode(value, { stream: true });
        const lines = serialBuffer.split(/\r?\n/);
        serialBuffer = lines.pop() || '';
        for (const line of lines) {
          handleSerialLine(line.trim());
          try { parseMessage(JSON.parse(line)); } catch { /* Ignore partial/noisy lines. */ }
        }
      }
    } catch {
      // A physical disconnect makes reader.read() reject. The finally block
      // below owns the cleanup and schedules one serialized reconnect attempt.
    } finally {
      reader.releaseLock();
      if (serialReader === reader) serialReader = null;
      if (serialPort === portAtRead && state.serialConnected) {
        serialPort = null;
        if (serialWriter) {
          serialWriter.releaseLock();
          serialWriter = null;
        }
        await portAtRead.close().catch(() => {});
        markSerialOffline();
      }
    }
  }

  async function closeSerialTransport() {
    const portAtClose = serialPort;
    // Detach the port before cancelling the reader. This prevents the reader's
    // normal cancellation path from being mistaken for a physical unplug.
    serialPort = null;
    const readerAtClose = serialReader;
    const readTaskAtClose = serialReadTask;
    serialReader = null;
    serialReadTask = null;
    if (readerAtClose) await readerAtClose.cancel().catch(() => {});
    if (readTaskAtClose) await readTaskAtClose.catch(() => {});
    if (serialWriter) {
      serialWriter.releaseLock();
      serialWriter = null;
    }
    if (portAtClose) await portAtClose.close().catch(() => {});
  }

  function scheduleSerialRecovery() {
    if (reconnectTimer || serialConnectTask || !('serial' in navigator)) return;
    reconnectTimer = setTimeout(async () => {
      reconnectTimer = null;
      if (state.serialConnected || reconnectInFlight || serialConnectTask) return;
      reconnectInFlight = true;
      try {
        await reconnectAuthorizedSerial();
      } catch {
        scheduleSerialRecovery();
      } finally {
        reconnectInFlight = false;
      }
    }, 1000);
  }

  async function connectSerial(existingPort = null) {
    if (!('serial' in navigator)) throw new Error('Web Serial is unavailable in this browser.');

    // Manual selection and automatic reconnect must share one in-flight open.
    // Without this guard, two open() calls can race and strand the port in a
    // state where the browser says it is selected but the Pico sees nothing.
    if (serialConnectTask) return serialConnectTask;
    if (state.serialConnected && serialPort) return serialPort;

    const task = (async () => {
      connectionMessage = 'OPENING SERIAL PORT';
      updateStatus();
      if (serialPort) await closeSerialTransport();
      let port = null;
      try {
        port = existingPort || await navigator.serial.requestPort();
        serialPort = port;
        await openSerialPort(port);
        serialWriter = port.writable?.getWriter() || null;
        serialWriteQueue = Promise.resolve();
        serialBuffer = '';
        preferredSerialInfo = port.getInfo?.() || preferredSerialInfo;
        state.serialConnected = true;
        state.serialSynchronized = false;
        state.picoGoalId = null;
        state.picoGoalColor = null;
        state.picoGoalColorIndex = null;
        state.lastPicoHeartbeat = null;
        lastGoalPacketId = null;
        lastGoalPacketSentAt = 0;
        lastHeartbeatSend = 0;
        serialReadTask = readSerial(port);
        connectionMessage = 'WAITING FOR GOAL ACK';
        updateStatus();
        return port;
      } catch (error) {
        if (port && serialPort === port) await closeSerialTransport();
        else if (port) await port.close().catch(() => {});
        connectionMessage = `SERIAL OPEN FAILED: ${describeSerialError(error)}`;
        markSerialOffline(false);
        throw error;
      }
    })();
    serialConnectTask = task;
    try {
      return await task;
    } finally {
      if (serialConnectTask === task) serialConnectTask = null;
    }
  }

  async function reconnectAuthorizedSerial() {
    if (!('serial' in navigator)) return false;
    if (state.serialConnected && serialPort) return true;
    const authorizedPorts = await navigator.serial.getPorts();
    if (authorizedPorts.length === 0) return false;
    const preferredPort = preferredSerialInfo
      ? authorizedPorts.find(port => {
          const info = port.getInfo?.() || {};
          return info.usbVendorId === preferredSerialInfo.usbVendorId
            && info.usbProductId === preferredSerialInfo.usbProductId;
        })
      : null;
    await connectSerial(preferredPort || authorizedPorts[0]);
    return true;
  }

  async function disconnectSerial() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    await closeSerialTransport();
    connectionMessage = 'DISCONNECTED BY USER';
    markSerialOffline(false);
  }

  function handleSerialLine(line) {
    const imu = line.match(/^IMU,(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/);
    if (imu) {
      const next = { x: Number(imu[1]), y: Number(imu[2]), z: Number(imu[3]) };
      const delta = Math.hypot(next.x - state.imu.x, next.y - state.imu.y, next.z - state.imu.z);
      state.imu = next;
      state.imuReceived = true;
      state.imuShakeEnergy = Math.max(state.imuShakeEnergy, clamp01(delta / 1.15));
      updateStatus();
      return;
    }
    const light = line.match(/^LIGHT,(\d+)$/);
    if (light) {
      state.light = clamp01(Number(light[1]) / 1023);
      state.lightReceived = true;
      updateStatus();
      return;
    }
    const pot = line.match(/^POT,(\d+)$/);
    if (pot) {
      state.pot = Math.max(0, Math.min(1023, Number(pot[1])));
      state.potReceived = true;
      updateStatus();
      return;
    }
    const mode = line.match(/^MODE,([AB])$/);
    if (mode) {
      state.shapeDisplayWireframe = mode[1] === 'B';
      state.shapeDisplayMode = state.shapeDisplayWireframe ? 'wireframe' : 'solid';
      updateStatus();
      return;
    }
    if (line === 'PONG' || line === 'READY') {
      state.lastPicoHeartbeat = performance.now();
      // READY confirms startup; PONG proves the serial device remains alive
      // even when the browser has temporarily stopped producing telemetry.
      state.serialConnected = true;
      if (line === 'READY') {
        // The Pico emits READY after a reset. Its RAM no longer contains the
        // previous goal, so force a fresh GOAL packet and ACK handshake.
        state.serialSynchronized = false;
        state.picoGoalId = null;
        state.picoGoalColor = null;
        state.picoGoalColorIndex = null;
        lastGoalPacketId = null;
        lastGoalPacketSentAt = 0;
        connectionMessage = 'WAITING FOR GOAL ACK';
      }
      updateStatus();
      return;
    }
    const ack = line.match(/^ACK,(\d+),(\d+)(?:,(-?\d+))?$/);
    if (ack) {
      state.picoGoalId = Number(ack[1]);
      state.picoGoalColor = Number(ack[2]);
      state.picoGoalColorIndex = ack[3] === undefined ? null : Number(ack[3]);
      const colorMatches = state.picoGoalColor === state.goal?.color;
      const indexMatches = state.picoGoalColorIndex === null
        || state.goal?.colorIndex === null
        || state.picoGoalColorIndex === state.goal?.colorIndex;
      state.serialSynchronized = state.picoGoalId === state.goalId && colorMatches && indexMatches;
      connectionMessage = state.serialSynchronized ? '' : 'GOAL ACK MISMATCH';
      updateStatus();
    }
  }

  async function sendText(textValue) {
    if (!serialWriter) return;
    const bytes = new TextEncoder().encode(`${textValue}\n`);
    const writerAtQueueTime = serialWriter;
    serialWriteQueue = serialWriteQueue.catch(() => {}).then(() => writerAtQueueTime.write(bytes));
    try {
      await serialWriteQueue;
    } catch (error) {
      // A queued write from an old transport can reject after a new port has
      // already been opened. Never let that stale rejection tear down the new
      // connection.
      if (serialWriter !== writerAtQueueTime) throw error;
      await closeSerialTransport();
      markSerialOffline();
      throw error;
    }
  }

  async function send(message) {
    return sendText(JSON.stringify(message));
  }

  async function enableMotion() {
    if (typeof DeviceOrientationEvent === 'undefined') throw new Error('Device orientation is unavailable.');
    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
      const permission = await DeviceOrientationEvent.requestPermission();
      if (permission !== 'granted') throw new Error('Motion permission was not granted.');
    }
    motionListener = event => {
      state.motion.alpha = event.alpha || 0;
      state.motion.beta = event.beta || 0;
      state.motion.gamma = event.gamma || 0;
      state.imuConnected = true;
    };
    addEventListener('deviceorientation', motionListener);
    updateStatus();
  }

  async function enableCamera() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access is unavailable.');
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    videoElement = document.createElement('video');
    videoElement.autoplay = true;
    videoElement.muted = true;
    videoElement.playsInline = true;
    videoElement.srcObject = stream;
    videoElement.style.display = 'none';
    document.body.appendChild(videoElement);
    state.cameraConnected = true;
    updateStatus();
  }

  function setGoal(goal) {
    const rawColor = goal?.color;
    const parsedColor = typeof rawColor === 'string'
      ? parseInt(rawColor.replace(/^#/, ''), 16)
      : Number(rawColor);
    const parsedColorIndex = Number(goal?.colorIndex);
    state.goal = goal ? {
      x: Number(goal.x) || 0,
      y: Number(goal.y) || 0,
      z: Number(goal.z) || 0,
      shape: String(goal.shape || 'triangle').toLowerCase(),
      wireframe: Boolean(goal.wireframe),
      color: Number.isFinite(parsedColor) ? parsedColor : 0xffffff,
      colorIndex: Number.isInteger(parsedColorIndex) ? parsedColorIndex : null,
      photocellMode: goal.photocellMode === 'OPACITY' ? 'OPACITY' : 'SATURATION'
    } : null;
    state.photocellMode = state.goal?.photocellMode || 'SATURATION';
    state.goalId++;
    state.serialSynchronized = false;
    updateStatus();
  }

  function update(dt, now = performance.now()) {
    applyQuality(now);
    const light = clamp01(state.light);
    state.photocellSaturationInterference = state.lightReceived && state.photocellMode === 'SATURATION'
      ? clamp01((light - 0.60) / 0.40)
      : 0;
    state.photocellOpacityInterference = state.lightReceived && state.photocellMode === 'OPACITY'
      ? clamp01((0.55 - light) / 0.55)
      : 0;
    state.photocellInterference = Math.max(
      state.photocellSaturationInterference,
      state.photocellOpacityInterference
    );
    state.imuShakeEnergy = Math.max(0, state.imuShakeEnergy - dt * 2.8);
    const goalTelemetry = getGoalTelemetry();
    if (Number.isFinite(goalTelemetry.proximity)) state.proximity = clamp01(goalTelemetry.proximity);
    state.goalDistance = Number.isFinite(goalTelemetry.goalDistance) ? goalTelemetry.goalDistance : null;
    if (Number.isFinite(goalTelemetry.goalBpm)) state.goalBpm = goalTelemetry.goalBpm;
    state.goalVisible = Boolean(goalTelemetry.goalVisible);
    state.goalFiltered = Boolean(goalTelemetry.goalFiltered);
    // Missing this field remains compatible with older firmware and means
    // that no explicit wrong-color condition has been reported.
    state.goalColorMatch = goalTelemetry.goalColorMatch !== false;
    state.goalModeMatch = goalTelemetry.goalModeMatch !== false;
    if (Number.isFinite(goalTelemetry.staticLevel)) state.staticLevel = clamp01(goalTelemetry.staticLevel);
    if (Number.isFinite(goalTelemetry.shapesFound)) state.shapesFound = Math.max(0, Math.floor(goalTelemetry.shapesFound));
    state.signalLost = Boolean(goalTelemetry.signalLost);
    if (state.goal && state.serialConnected && (state.goalId !== lastGoalPacketId || (!state.serialSynchronized && now - lastGoalPacketSentAt > 500))) {
      lastGoalPacketId = state.goalId;
      lastGoalPacketSentAt = now;
      const colorIndex = Number.isInteger(state.goal.colorIndex) ? state.goal.colorIndex : -1;
      const colorNames = ['RED', 'ORANGE', 'YELLOW', 'GREEN', 'BLUE', 'INDIGO', 'VIOLET'];
      const colorName = colorNames[colorIndex] || 'CUSTOM';
      void sendText(`GOAL,${state.goalId},${state.goal.shape},${state.goal.wireframe ? 'wireframe' : 'solid'},${state.goal.color},${colorIndex},${colorName},${state.goal.photocellMode}`).catch(() => {});
    }
    // Do not flood a freshly opened port before the Pico has acknowledged its
    // goal. GOAL retries and PING keep startup alive while the handshake is
    // being established; DATA begins only after synchronization.
    if (state.goal && state.serialConnected && state.serialSynchronized && now - lastTelemetrySend > 100) {
      lastTelemetrySend = now;
      void sendText(`DATA,${goalTelemetry.proximity ?? 0},${Math.min(1000, goalTelemetry.goalBpm ?? 50)},${goalTelemetry.goalVisible ? 1 : 0},${goalTelemetry.goalFiltered ? 1 : 0},${goalTelemetry.goalColorMatch === false ? 0 : 1},${goalTelemetry.goalModeMatch === false ? 0 : 1},${Number.isInteger(goalTelemetry.goalFilterIndex) ? goalTelemetry.goalFilterIndex : -1},${clamp01(goalTelemetry.staticLevel ?? 0)},${Math.max(0, Math.floor(goalTelemetry.shapesFound ?? 0))},${goalTelemetry.signalLost ? 1 : 0}`).catch(() => {});
    }
    // Keep the hardware link alive independently of the gameplay telemetry.
    // This prevents the Pico from returning to its launch screen simply
    // because the scene has stopped updating or the tab has been throttled.
    if (state.serialConnected && now - lastHeartbeatSend >= 500) {
      lastHeartbeatSend = now;
      void sendText('PING').catch(() => {});
    }
    updateStatus();
  }

  function shouldRender(now = performance.now()) {
    const interval = 1000 / state.quality.fps;
    if (now - lastRenderAt < interval) return false;
    lastRenderAt = now;
    return true;
  }

  function resize() {
    renderer.setPixelRatio(state.quality.pixelRatio);
    renderer.setSize(innerWidth, innerHeight, false);
    composer.setSize(innerWidth, innerHeight);
  }

  if ('serial' in navigator) {
    navigator.serial.addEventListener('disconnect', event => {
      if (event.port !== serialPort) return;
      connectionMessage = 'PICO DISCONNECTED - RETRYING';
      void closeSerialTransport().then(() => markSerialOffline());
    });
    navigator.serial.addEventListener('connect', () => {
      if (!state.serialConnected) scheduleSerialRecovery();
    });
    // A reload creates a new random objective. Reuse the browser-authorized
    // Pico port when possible, without showing another chooser dialog.
    void reconnectAuthorizedSerial().catch(() => updateStatus());
  }

  updateStatus();
  return {
    state,
    connectSerial,
    reconnectAuthorizedSerial,
    disconnectSerial,
    enableMotion,
    enableCamera,
    setGoal,
    parseMessage,
    update,
    shouldRender,
    resize,
    send
  };
}
