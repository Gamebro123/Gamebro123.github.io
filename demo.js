// DOM Elements
const videoElement = document.getElementById('webcam');
const canvasElement = document.getElementById('output-canvas');
const canvasCtx = canvasElement.getContext('2d');
const loadingSpinner = document.getElementById('loading-spinner');
const loadingText = document.getElementById('loading-text');

// Monitor Panel Elements
const monitorState = document.getElementById('monitor-state');
const monitorTilt = document.getElementById('monitor-tilt');
const monitorColor = document.getElementById('monitor-color');
const monitorScale = document.getElementById('monitor-scale');
const monitorSpeed = document.getElementById('monitor-speed');
const toggleCameraButton = document.getElementById('toggle-camera');
const togglePortalGateCheckbox = document.getElementById('enable-spatial-portal');

// State Variables
let camera = null;
let handsDetector = null;
let isRunning = true;
let rotationDegree = 0;
let currentTheme = 'orange';

// Theme Presets and Asset Mapping
const themeAssets = {
  orange: {
    inner: 'Models/inner_circles/orange.png',
    outer: 'Models/outer_circles/orange.png',
    lineColor: '#ff8c00'
  },
  blue: {
    inner: 'Models/inner_circles/blue.png',
    outer: 'Models/outer_circles/orange.png',
    lineColor: '#00bfff'
  },
  red: {
    inner: 'Models/inner_circles/light_orange.png',
    outer: 'Models/outer_circles/red.png',
    lineColor: '#ff3333'
  }
};

// Initial Circle Image Loads
const innerImg = new Image();
const outerImg = new Image();
innerImg.src = themeAssets[currentTheme].inner;
outerImg.src = themeAssets[currentTheme].outer;

// Concentric Rune Mandala Image Loads
const runesOuterImg = new Image();
runesOuterImg.src = 'Models/portal_runes_outer.jpg';
const runesInnerImg = new Image();
runesInnerImg.src = 'Models/portal_runes_inner.jpg';

// New Spatial Portal Image Loads
const portalDestImg = new Image();
portalDestImg.src = 'Models/portal_destination.jpg';
const portalRingImg = new Image();
portalRingImg.src = 'Models/portal_ring.jpg';

// Global Spatial Portal State
let spatialPortalState = {
  enabled: true,
  active: false,
  scale: 0,
  cx: 0,
  cy: 0,
  radius: 0
};

// Spark Particle Physics System in JS
class Spark {
  constructor(x, y, angle, speedMultiplier = 1, lifeBoost = 0) {
    this.x = x;
    this.y = y;
    const speed = 1.5 + Math.random() * 2.5;
    this.vx = Math.cos(angle) * speed * speedMultiplier;
    this.vy = Math.sin(angle) * speed * speedMultiplier;
    this.life = 12 + Math.floor(Math.random() * 18) + lifeBoost;
    this.maxLife = this.life;
  }

  update() {
    this.x += this.vx;
    this.y += this.vy;
    this.life--;
  }

  draw(ctx, theme) {
    const alpha = this.life / this.maxLife;
    ctx.beginPath();
    ctx.arc(this.x, this.y, 2 + alpha * 1.5, 0, Math.PI * 2);
    
    // Set color based on theme
    if (theme === 'blue') {
      ctx.fillStyle = `rgba(30, ${Math.floor(190 * alpha)}, 255, ${alpha})`;
    } else {
      ctx.fillStyle = `rgba(255, ${Math.floor(140 * alpha)}, 30, ${alpha})`;
    }
    ctx.fill();
  }
}

function getFingerStates(pts, handedness = 'Right') {
  const states = [];
  if (handedness === 'Right') {
    states.push(pts[4].x > pts[3].x);
  } else {
    states.push(pts[4].x < pts[3].x);
  }

  const tipPipPairs = [
    [8, 6],
    [12, 10],
    [16, 14],
    [20, 18]
  ];

  tipPipPairs.forEach(([tip, pip]) => {
    states.push(pts[tip].y < pts[pip].y);
  });

  return states;
}

function classifyGesture(states) {
  const [thumb, index, middle, ring, pinky] = states;

  if (states.every(Boolean)) {
    return 'open_palm';
  }
  if (states.every(state => !state)) {
    return 'fist';
  }
  if (index && !middle && !ring && !pinky) {
    return 'point';
  }
  if (index && middle && !ring && !pinky) {
    return 'peace';
  }
  return 'unknown';
}

// Change theme assets only when theme changes to prevent redundant network re-requests
function updateThemeIfNeeded(newTheme) {
  if (currentTheme !== newTheme) {
    currentTheme = newTheme;
    innerImg.src = themeAssets[newTheme].inner;
    outerImg.src = themeAssets[newTheme].outer;
    
    // Update Monitor UI styles
    monitorColor.className = `monitor-value ${newTheme}`;
    monitorColor.textContent = newTheme === 'orange' ? 'Orange' : newTheme === 'blue' ? 'Blue' : 'Red';
  }
}

// Helper: Calculate distance
function calculateDistance(p1, p2) {
  return Math.hypot(p1.x - p2.x, p1.y - p2.y);
}

// Helper: Draw Glowing Lines (dual overlapping strokes)
function drawGlowingLine(ctx, p1, p2, color, thickness) {
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  
  // Outer colored stroke
  ctx.strokeStyle = color;
  ctx.lineWidth = thickness;
  ctx.lineCap = 'round';
  ctx.stroke();

  // Inner white core
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(1, Math.floor(thickness / 2));
  ctx.stroke();
}

// State dictionary for tracking Left/Right hand portal angles and sparks
const handStates = {
  Left: { angles: [0.0, 0.0, 0.0], sparks: [], pointSparks: [] },
  Right: { angles: [0.0, 0.0, 0.0], sparks: [], pointSparks: [] }
};

// Processing results and rendering loop
function onResults(results) {
  try {
    // Reset monitor styles in case of recovering from a previous error state
    monitorState.style.color = '';

    // Clear canvas and draw mirrored webcam frame
    canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);
    try {
      canvasCtx.drawImage(results.image, 0, 0, canvasElement.width, canvasElement.height);
    } catch (e) {
      console.warn("Webcam frame draw error:", e);
    }

    // Hide loading spinner on first frames
    if (loadingSpinner.style.opacity !== '0') {
      loadingSpinner.style.opacity = '0';
      setTimeout(() => { loadingSpinner.style.display = 'none'; }, 500);
    }

    const width = canvasElement.width;
    const height = canvasElement.height;

    // Default state monitor fallback when no hand is present
    if (!results.multiHandLandmarks || results.multiHandLandmarks.length === 0) {
      monitorState.textContent = 'No Hand Detected';
      monitorTilt.textContent = '0°';
      monitorScale.textContent = '1.0x';
      monitorSpeed.textContent = '1.5°/f';
      spatialPortalState.active = false;
      spatialPortalState.scale += (0.0 - spatialPortalState.scale) * 0.1;
      
      // Clear active sparks
      handStates.Left.sparks = [];
      handStates.Right.sparks = [];
      return;
    }

    // Pre-process all detected hands to check their state
    const openHands = [];
    const processedHands = [];

    for (let hIdx = 0; hIdx < results.multiHandLandmarks.length; hIdx++) {
      const landmarks = results.multiHandLandmarks[hIdx];
      const pts = landmarks.map(lm => ({
        x: lm.x * width,
        y: lm.y * height
      }));

      const wrist = pts[0];
      const thumbTip = pts[4];
      const indexMcp = pts[5];
      const indexTip = pts[8];
      const middleMcp = pts[9];
      const middleTip = pts[12];
      const ringTip = pts[16];
      const pinkyTip = pts[20];

      // Calculate openness ratio
      const indexWristDist = calculateDistance(wrist, indexMcp);
      const indexPinkyDist = calculateDistance(indexTip, pinkyTip);
      const ratio = indexPinkyDist / indexWristDist;

      // Calculate Hand Tilt Angle relative to vertical
      const dx = middleMcp.x - wrist.x;
      const dy = middleMcp.y - wrist.y;
      const rawAngle = Math.atan2(dx, -dy) * 180 / Math.PI;
      const angle = Math.round(rawAngle);

      const isOpenPalm = (ratio >= 1.3);
      const isSemiOpen = (ratio > 0.5 && ratio < 1.3);
      
      // Safely retrieve handedness label (Left/Right)
      let label = 'Left';
      if (results.multiHandedness && results.multiHandedness[hIdx] && 
          results.multiHandedness[hIdx].classification && 
          results.multiHandedness[hIdx].classification[0]) {
        const detectedLabel = results.multiHandedness[hIdx].classification[0].label;
        if (detectedLabel.toLowerCase() === 'left') {
          label = 'Left';
        } else if (detectedLabel.toLowerCase() === 'right') {
          label = 'Right';
        }
      }

      const fingerStates = getFingerStates(pts, label);
      const gesture = classifyGesture(fingerStates);

      let detectedTheme = 'orange';
      if (angle < -15) {
        detectedTheme = 'blue';
      } else if (angle > 15) {
        detectedTheme = 'red';
      }
      if (gesture === 'peace') {
        detectedTheme = 'blue';
      }

      const handData = {
        pts, wrist, thumbTip, indexMcp, indexTip, middleMcp, middleTip, ringTip, pinkyTip,
        ratio, indexWristDist, angle, isOpenPalm, isSemiOpen, label, gesture, theme: detectedTheme
      };

      processedHands.push(handData);

      if (isOpenPalm) {
        openHands.push(handData);
      }
    }

    // Two-hand spatial portal condition
    if (openHands.length === 2 && spatialPortalState.enabled) {
      spatialPortalState.active = true;
      const p1 = openHands[0].middleMcp;
      const p2 = openHands[1].middleMcp;
      spatialPortalState.cx = (p1.x + p2.x) / 2;
      spatialPortalState.cy = (p1.y + p2.y) / 2;
      spatialPortalState.radius = calculateDistance(p1, p2) * 0.6;
    } else {
      spatialPortalState.active = false;
    }

    // Animate Spatial Portal Scale
    const targetPortalScale = spatialPortalState.active ? 1.0 : 0.0;
    spatialPortalState.scale += (targetPortalScale - spatialPortalState.scale) * 0.1;

    // Render Spatial Portal (Space Portal)
    if (spatialPortalState.scale > 0.02) {
      const cx = spatialPortalState.cx;
      const cy = spatialPortalState.cy;
      const animatedRadius = spatialPortalState.radius * spatialPortalState.scale;

      if (animatedRadius > 10) {
        monitorState.textContent = 'Portal Gateway Active';
        monitorTilt.textContent = '0°';
        monitorScale.textContent = `${spatialPortalState.scale.toFixed(1)}x`;
        
        rotationDegree = (rotationDegree + 2.0) % 360;
        const rad = (rotationDegree * Math.PI) / 180;
        monitorSpeed.textContent = '2.0°/f';

        // 1. Draw rotating transparent sparks ring on the portal border (underneath)
        canvasCtx.save();
        canvasCtx.globalCompositeOperation = 'screen';
        canvasCtx.translate(cx, cy);
        canvasCtx.rotate(rad);
        
        const ringDiameter = animatedRadius * 3.0;
        const ringRadius = ringDiameter / 2;
        try {
          canvasCtx.drawImage(portalRingImg, -ringRadius, -ringRadius, ringDiameter, ringDiameter);
        } catch (e) {
          console.warn("Portal ring draw error:", e);
        }
        canvasCtx.restore();

        // 2. Draw circular masked portal showing the cosmic destination scene (on top)
        canvasCtx.save();
        canvasCtx.beginPath();
        canvasCtx.arc(cx, cy, animatedRadius, 0, Math.PI * 2);
        canvasCtx.clip();
        
        // Draw cosmic destination image safely
        try {
          canvasCtx.drawImage(portalDestImg, 0, 0, width, height);
        } catch (e) {
          console.warn("Portal destination draw error:", e);
        }
        canvasCtx.restore();
      }
    }

    // Draw individual hand shields only when the spatial portal is closed
    const drawIndividualShields = (spatialPortalState.scale < 0.05);

    if (drawIndividualShields) {
      for (const hand of processedHands) {
        const {
          wrist, thumbTip, indexMcp, indexTip, middleMcp, middleTip, ringTip, pinkyTip,
          ratio, indexWristDist, angle, isOpenPalm, isSemiOpen, label, gesture, theme
        } = hand;

        // Ensure hand state maps exist for this label
        if (!handStates[label]) {
          handStates[label] = { angles: [0.0, 0.0, 0.0], sparks: [], pointSparks: [] };
        }
        updateThemeIfNeeded(theme);

        const targetSpeed = 3.0; // Base spin speed
        const spinSpeed = Math.min(10.0, Math.max(1.5, targetSpeed + Math.abs(angle) / 6.0));

        const targetScale = ratio * 2.2;
        const shieldScale = Math.min(5.0, Math.max(1.5, targetScale));

        // Update monitor outputs
        monitorTilt.textContent = `${angle}°`;
        monitorScale.textContent = `${shieldScale.toFixed(1)}x`;
        monitorSpeed.textContent = `${spinSpeed.toFixed(1)}°/f`;

        // Clean up sparks when hand is closed or tracking line
        if (!isOpenPalm) {
          handStates[label].sparks = [];
        }
        if (gesture !== 'point') {
          handStates[label].pointSparks = [];
        }

        // Render Individual States
        if (gesture === 'point') {
          monitorState.textContent = 'Pointing Sparks';
          monitorScale.textContent = 'Fingertip';
          monitorSpeed.textContent = 'Ignited';

          const pointSparks = handStates[label].pointSparks || [];
          const fingerAngle = Math.atan2(indexTip.y - indexMcp.y, indexTip.x - indexMcp.x);

          for (let i = 0; i < 4; i++) {
            const spread = (Math.random() - 0.5) * 0.7;
            pointSparks.push(new Spark(indexTip.x, indexTip.y, fingerAngle + spread, 1.4, 8));
          }

          canvasCtx.save();
          canvasCtx.globalCompositeOperation = 'screen';
          const alivePointSparks = [];
          pointSparks.forEach(spark => {
            spark.update();
            if (spark.life > 0) {
              spark.draw(canvasCtx, theme);
              alivePointSparks.push(spark);
            }
          });
          canvasCtx.restore();
          handStates[label].pointSparks = alivePointSparks;
        }
        else if (isSemiOpen && gesture !== 'peace') {
          monitorState.textContent = 'Semi-Open (Tracking)';
          const fingers = [thumbTip, indexTip, middleTip, ringTip, pinkyTip];
          const lineColor = themeAssets[theme].lineColor;

          fingers.forEach(finger => {
            drawGlowingLine(canvasCtx, wrist, finger, lineColor, 5);
          });

          for (let i = 0; i < fingers.length - 1; i++) {
            drawGlowingLine(canvasCtx, fingers[i], fingers[i+1], lineColor, 5);
          }
        } 
        else if (isOpenPalm || gesture === 'peace') {
          monitorState.textContent = gesture === 'peace' ? 'Mirror Dimension Shift' : 'Summoning Palm Shield';
          const centerX = middleMcp.x;
          const centerY = middleMcp.y;
          const diameter = Math.round(indexWristDist * shieldScale);

          // Fetch this hand's angles and increment them independently
          const angles = handStates[label].angles;
          angles[0] = (angles[0] + spinSpeed) % 360;       // Layer 1: Clockwise
          angles[1] = (angles[1] - 0.7 * spinSpeed) % 360; // Layer 2: Counter-Clockwise
          angles[2] = (angles[2] + 1.3 * spinSpeed) % 360; // Layer 3: Clockwise

          // Setup Concentric layers: (image, angle, scale_factor)
          const layers = [
            { img: portalRingImg, angle: angles[0], scale: 1.0 },
            { img: runesOuterImg, angle: angles[1], scale: 0.8 },
            { img: runesInnerImg, angle: angles[2], scale: 0.6 }
          ];

          // Draw concentric layers with soft-bloom glow underneath
          layers.forEach(layer => {
            const d = diameter * layer.scale;
            const r = d / 2;
            const rad = (layer.angle * Math.PI) / 180;

            // 1. Draw Glow (Blurred underlay)
            canvasCtx.save();
            canvasCtx.globalCompositeOperation = 'screen';
            if (theme === 'blue') {
              canvasCtx.filter = 'hue-rotate(180deg) saturate(1.8) blur(10px) brightness(1.2)';
            } else if (theme === 'red') {
              canvasCtx.filter = 'hue-rotate(-35deg) saturate(1.5) blur(10px) brightness(1.15)';
            } else {
              canvasCtx.filter = 'blur(10px) brightness(1.2)';
            }
            canvasCtx.translate(centerX, centerY);
            canvasCtx.rotate(rad);
            try {
              canvasCtx.drawImage(layer.img, -r, -r, d, d);
            } catch (e) {
              console.warn("Glow draw error:", e);
            }
            canvasCtx.restore();

            // 2. Draw Sharp Layer
            canvasCtx.save();
            canvasCtx.globalCompositeOperation = 'screen';
            if (theme === 'blue') {
              canvasCtx.filter = 'hue-rotate(180deg) saturate(1.8)';
            } else if (theme === 'red') {
              canvasCtx.filter = 'hue-rotate(-35deg) saturate(1.5)';
            }
            canvasCtx.translate(centerX, centerY);
            canvasCtx.rotate(rad);
            try {
              canvasCtx.drawImage(layer.img, -r, -r, d, d);
            } catch (e) {
              console.warn("Layer draw error:", e);
            }
            canvasCtx.restore();
          });

          // 3. Spawn active spark particles at boundary
          const sparks = handStates[label].sparks || [];
          const radius = diameter / 2;
          
          for (let i = 0; i < 3; i++) {
            const randAngle = Math.random() * Math.PI * 2;
            const px = centerX + radius * Math.cos(randAngle);
            const py = centerY + radius * Math.sin(randAngle);
            sparks.push(new Spark(px, py, randAngle));
          }

          // 4. Update and draw active sparks
          canvasCtx.save();
          canvasCtx.globalCompositeOperation = 'screen';
          const aliveSparks = [];
          sparks.forEach(spark => {
            spark.update();
            if (spark.life > 0) {
              spark.draw(canvasCtx, theme);
              aliveSparks.push(spark);
            }
          });
          canvasCtx.restore();
          handStates[label].sparks = aliveSparks;
        } else {
          monitorState.textContent = 'Resting State';
        }
      }
    }
  } catch (error) {
    console.error("Critical error in onResults:", error);
    // Display error message directly on screen monitor so developer/user can identify it
    monitorState.textContent = "ERR: " + error.message;
    monitorState.style.color = "#ff3333";
  }
}

// Initialize camera and MediaPipe
async function init() {
  loadingSpinner.style.display = 'block';
  loadingSpinner.style.opacity = '1';
  loadingText.textContent = "Loading MediaPipe Hands model...";

  try {
    if (typeof Hands !== 'function' || typeof Camera !== 'function') {
      throw new Error('MediaPipe scripts did not load. Check CDN access and deployment headers.');
    }

    handsDetector = new Hands({
      locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
    });

    handsDetector.setOptions({
      maxNumHands: 2,
      modelComplexity: 1,
      minDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5
    });

    handsDetector.onResults(onResults);

    loadingText.textContent = "Requesting Webcam Access...";

    canvasElement.width = 1280;
    canvasElement.height = 720;

    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: 1280, height: 720 }
    });
    videoElement.srcObject = stream;
    
    camera = new Camera(videoElement, {
      onFrame: async () => {
        if (isRunning) {
          await handsDetector.send({ image: videoElement });
        }
      },
      width: 1280,
      height: 720
    });
    
    camera.start();
  } catch (error) {
    console.error("Initialization failed:", error);
    loadingSpinner.innerHTML = `
      <div style="color: #ff3333; font-size: 1.5rem; margin-bottom: 10px;">⚠️ Access Denied</div>
      <p style="font-size: 0.9rem; max-width: 340px; margin: 0 auto;">${error.message || 'Startup failed. If this is deployed, check camera permissions and whether MediaPipe CDN assets are being blocked by your hosting headers.'}</p>
    `;
  }
}

// Toggle active camera state
toggleCameraButton.addEventListener('click', () => {
  isRunning = !isRunning;
  if (isRunning) {
    toggleCameraButton.classList.remove('stop');
    toggleCameraButton.querySelector('span').textContent = 'Pause Filter';
  } else {
    toggleCameraButton.classList.add('stop');
    toggleCameraButton.querySelector('span').textContent = 'Resume Filter';
    canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);
  }
});

togglePortalGateCheckbox.addEventListener('change', (e) => {
  spatialPortalState.enabled = e.target.checked;
});

// Run
window.addEventListener('load', init);
