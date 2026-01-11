// ボールクラス
class Ball {
  constructor(x, y) {
    this.pos = createVector(x, y);
    this.vel = createVector(random(-3, 3), random(-5, -2));
    this.acc = createVector(0, 0.3); // 重力
    this.r = 15; // 半径
    this.color = color(random(100, 255), random(100, 255), random(100, 255));
  }
  
  update() {
    this.vel.add(this.acc);
    this.pos.add(this.vel);
    
    // 画面端での反射
    if (this.pos.x - this.r < 0 || this.pos.x + this.r > width) {
      this.vel.x *= -0.9;
      this.pos.x = constrain(this.pos.x, this.r, width - this.r);
    }
    
    // 下端で消える
    if (this.pos.y - this.r > height) {
      return false;
    }
    
    // 上端での反射
    if (this.pos.y - this.r < 0) {
      this.vel.y *= -0.9;
      this.pos.y = this.r;
    }
    
    return true;
  }
  
  checkLineCollision(lines) {
    // Use spatial grid when available to get candidate segments
    let candidates = [];
    if (spatialGrid && Object.keys(spatialGrid).length > 0) {
      candidates = queryNearbySegments(this.pos.x, this.pos.y, this.r + 6);
    } else {
      // fallback: brute-force collect segments from lines (sampled)
      for (let line of lines) {
        let pts = line.points;
        if (!pts || pts.length < 2) continue;
        let step = 1;
        if (pts.length > 40) step = Math.max(1, Math.floor(pts.length / 30));
        for (let i = 0; i < pts.length - 1; i += step) {
          candidates.push({p1: pts[i], p2: pts[i + 1]});
        }
      }
    }

    for (let seg of candidates) {
      let p1 = seg.p1;
      let p2 = seg.p2;
      // numeric closest-point calculation to avoid creating vectors
      let px = this.pos.x;
      let py = this.pos.y;
      let x1 = p1.x, y1 = p1.y;
      let x2 = p2.x, y2 = p2.y;
      let vx = x2 - x1;
      let vy = y2 - y1;
      let lenSq = vx * vx + vy * vy;
      if (lenSq === 0) continue;
      let t = ((px - x1) * vx + (py - y1) * vy) / lenSq;
      t = Math.max(0, Math.min(1, t));
      let cx = x1 + vx * t;
      let cy = y1 + vy * t;
      let dx = px - cx;
      let dy = py - cy;
      let distance = Math.sqrt(dx * dx + dy * dy);
      if (distance < this.r + 3) {
        // collision response: push out and reflect
        let nx = 0, ny = -1;
        if (distance > 0.0001) {
          nx = dx / distance;
          ny = dy / distance;
        }
        // push ball outside
        this.pos.x = cx + nx * (this.r + 3);
        this.pos.y = cy + ny * (this.r + 3);
        // reflect velocity
        let dot = this.vel.x * nx + this.vel.y * ny;
        this.vel.x = this.vel.x - 2 * dot * nx;
        this.vel.y = this.vel.y - 2 * dot * ny;
        this.vel.mult(0.85);
        // sound
        if (typeof bounceOsc !== 'undefined' && bounceEnv) {
          let strength = this.vel.mag();
          let freq = constrain(map(strength, 0, 20, 250, 900), 180, 1200);
          bounceOsc.freq(freq);
          bounceEnv.play(bounceOsc, 0, 0.05);
        }
        break;
      }
    }
  }
  
  display() {
    push();
    fill(this.color);
    noStroke();
    circle(this.pos.x, this.pos.y, this.r * 2);
    // removed highlight to reduce drawing operations
    pop();
  }
}

// Build spatial hash grid from current lines. Each grid cell stores nearby segments.
function buildSpatialGrid() {
  spatialGrid = {};
  if (!lines || lines.length === 0) return;

  for (let li = 0; li < lines.length; li++) {
    let line = lines[li];
    if (!line.points || line.points.length < 2) continue;

    // sample step to limit segments per line
    let pts = line.points;
    let sampleStep = 1;
    if (pts.length > 60) sampleStep = Math.max(1, Math.floor(pts.length / 50));

    for (let i = 0; i < pts.length - 1; i += sampleStep) {
      let p1 = pts[i];
      let p2 = pts[i + 1];
      // segment bbox
      let minX = Math.min(p1.x, p2.x);
      let maxX = Math.max(p1.x, p2.x);
      let minY = Math.min(p1.y, p2.y);
      let maxY = Math.max(p1.y, p2.y);

      // which cells this segment overlaps
      let x0 = Math.floor(minX / gridCellSize);
      let x1 = Math.floor(maxX / gridCellSize);
      let y0 = Math.floor(minY / gridCellSize);
      let y1 = Math.floor(maxY / gridCellSize);

      let seg = {p1: p1, p2: p2};
      for (let gx = x0; gx <= x1; gx++) {
        for (let gy = y0; gy <= y1; gy++) {
          let key = gx + ',' + gy;
          if (!spatialGrid[key]) spatialGrid[key] = [];
          spatialGrid[key].push(seg);
        }
      }
    }
  }
}

// Query nearby segments for a ball position
function queryNearbySegments(x, y, radius) {
  let cx = Math.floor(x / gridCellSize);
  let cy = Math.floor(y / gridCellSize);
  let range = Math.ceil(radius / gridCellSize) + 1;
  let found = [];
  let seen = new Set();
  for (let gx = cx - range; gx <= cx + range; gx++) {
    for (let gy = cy - range; gy <= cy + range; gy++) {
      let key = gx + ',' + gy;
      let arr = spatialGrid[key];
      if (!arr) continue;
      for (let s of arr) {
        // dedupe by pointer
        let id = s.p1.x + '|' + s.p1.y + '|' + s.p2.x + '|' + s.p2.y;
        if (!seen.has(id)) {
          seen.add(id);
          found.push(s);
        }
      }
    }
  }
  return found;
}

// 線クラス
class Line {
  constructor() {
    this.points = [];
    this.maxAge = 300; // 線が消えるまでのフレーム数
    this.age = 0;
    this.color = color(255, 255, 255);
    // bounding box for quick rejection in collision tests
    this.minX = Infinity;
    this.minY = Infinity;
    this.maxX = -Infinity;
    this.maxY = -Infinity;
    this.maxPoints = 250; // cap number of stored points per line to limit cost
    this.maxPoints = 60; // further reduced cap to limit cost
  }
  
  addPoint(x, y) {
    const p = {x: x, y: y};
    this.points.push(p);
    // update bounding box
    if (p.x < this.minX) this.minX = p.x;
    if (p.y < this.minY) this.minY = p.y;
    if (p.x > this.maxX) this.maxX = p.x;
    if (p.y > this.maxY) this.maxY = p.y;

    // limit number of points to avoid pathological growth
    if (this.points.length > this.maxPoints) {
      // remove oldest points and recompute bbox lazily
      this.points.splice(0, this.points.length - this.maxPoints);
      // recompute bbox
      this.minX = Infinity; this.minY = Infinity; this.maxX = -Infinity; this.maxY = -Infinity;
      for (let q of this.points) {
        if (q.x < this.minX) this.minX = q.x;
        if (q.y < this.minY) this.minY = q.y;
        if (q.x > this.maxX) this.maxX = q.x;
        if (q.y > this.maxY) this.maxY = q.y;
      }
    }
  }
  
  update() {
    this.age++;
    return this.age < this.maxAge;
  }
  
  display() {
    if (this.points.length < 2) return;
    
    let alpha = map(this.age, 0, this.maxAge, 255, 0);
    push();
    noFill();
    stroke(red(this.color), green(this.color), blue(this.color), alpha);
    strokeWeight(4);
    strokeCap(ROUND);
    strokeJoin(ROUND);
    
    beginShape();
    for (let p of this.points) {
      vertex(p.x, p.y);
    }
    endShape();
    pop();
  }
}

// グローバル変数
let balls = [];
let lines = [];
let currentLine = null;
let ballSpawnTimer = 0;
// オーディオ用（描画用トランジェントと衝突時の効果音）
let transientOsc, transientEnv, bounceOsc, bounceEnv;
// Audio resume helper
let audioResumeCounter = 0;

// モニタ用
let lastFrameSeen = 0;
let monitorInterval = null;
let stallCounter = 0;
let lastTransientTime = 0;
// Spatial hash grid for collision acceleration
let spatialGrid = {};
let gridCellSize = 120; // cell size in pixels (tuneable)
let gridRebuildCounter = 0;
const GRID_REBUILD_INTERVAL = 12; // rebuild every N frames
// audio filter
let hpFilter = null;

// heartbeat removed (no top-right symbol)
// Play/Pause UI
let pauseButton;
let isPaused = false;

function tryResumeAudio() {
  try {
    let ctx = null;
    if (typeof getAudioContext === 'function') ctx = getAudioContext();
    else if (window && window.audioContext) ctx = window.audioContext;
    if (ctx && ctx.state === 'suspended') {
      ctx.resume && ctx.resume();
      // also try p5-specific helper
      if (typeof userStartAudio === 'function') {
        userStartAudio();
      }
    }
  } catch (e) {
    // ignore
  }
}

// Ensure oscillators exist and are started. Useful when AudioContext was suspended
function ensureOscillators() {
  try {
    // transient oscillator used for drawing events (short, per-move sound)
    if (!transientOsc) {
      transientOsc = new p5.Oscillator('sine');
      transientOsc.start();
      transientOsc.amp(0);
    }
    if (!transientEnv) {
      transientEnv = new p5.Envelope();
      transientEnv.setADSR(0.001, 0.04, 0.0, 0.04);
      transientEnv.setRange(0.15, 0);
    }
    if (!bounceOsc) {
      bounceOsc = new p5.Oscillator('sine');
      bounceOsc.start();
      bounceOsc.amp(0);
    }
    if (!bounceEnv) {
      // shorter, non-sustaining transient and reduced amplitude to avoid booming bass
      bounceEnv = new p5.Envelope();
      bounceEnv.setADSR(0.0008, 0.05, 0.0, 0.05);
      bounceEnv.setRange(0.18, 0);
    }
    // create or adjust a high-pass filter to remove excessive sub-bass
    if (!hpFilter) {
      try {
        hpFilter = new p5.HighPass();
        hpFilter.freq(150); // cut below ~150Hz to avoid deep rumble
      } catch (e) {
        hpFilter = null;
      }
    }
    // route oscillators through hpFilter if available
    try {
      if (hpFilter) {
        // disconnect first to avoid multiple connections
        transientOsc.disconnect();
        bounceOsc.disconnect();
        hpFilter.process(transientOsc);
        hpFilter.process(bounceOsc);
      }
    } catch (e) {
      // ignore routing errors
    }
  } catch (e) {
    console.warn('ensureOscillators failed', e);
  }
}

function setup() {
  createCanvas(windowWidth, windowHeight);
  
  // 最初のボールを追加
  balls.push(new Ball(width / 2, 100));

  // --- オーディオ初期化 (ユーザー操作でコンテキストをアンロックしてから音が出ます) ---
  // オシレータ生成は helper に任せる（サスペンドからの復帰時にも再生成できるように）
  ensureOscillators();

  // イベントでオーディオの再開を試みる（ブラウザの自動サスペンド対策）
  document.addEventListener('click', tryResumeAudio);
  document.addEventListener('touchstart', tryResumeAudio, {passive: true});
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tryResumeAudio(); });
  window.addEventListener('focus', tryResumeAudio);

  // Note: removed on-screen Play/Pause button (UI cleaned up)

  // 監視ループ: draw() が止まった場合に自動復旧を試みる
  lastFrameSeen = frameCount;
  monitorInterval = setInterval(() => {
    // ユーザーが明示的に一時停止している場合は監視しない
    if (isPaused) return;
    if (frameCount === lastFrameSeen) {
      stallCounter++;
      // require multiple consecutive checks to consider it a real stall
      if (stallCounter >= 3) {
        console.warn('Watchdog: draw appears stalled — attempting recovery');
        // attempt recovery: resume audio context, restart draw loop, recreate oscillators
        tryResumeAudio();
        ensureOscillators();
        resetDrawLoop();
        stallCounter = 0;
      }
    } else {
      stallCounter = 0;
    }
    lastFrameSeen = frameCount;
  }, 3000);
}

function resetDrawLoop() {
  try {
    // don't change isPaused state; this is an automatic recovery
    noLoop();
    setTimeout(() => {
      tryResumeAudio();
      ensureOscillators();
      loop();
      // tiny nudge to keep audio context active but inaudible (play a very short transient)
      if (transientOsc && transientEnv) {
        transientEnv.play(transientOsc, 0, 0.02);
      }
      console.info('Watchdog: performed resetDrawLoop');
    }, 80);
  } catch (e) {
    console.warn('resetDrawLoop failed', e);
  }
}

function togglePlayPause() {
  // トグル処理
  if (!isPaused) {
    // 一時停止: 描画とオーディオを停止
    noLoop();
    isPaused = true;
    pauseButton.html('再開');
    try {
      let ctx = getAudioContext && getAudioContext();
      if (ctx && ctx.state === 'running') ctx.suspend && ctx.suspend();
    } catch (e) {}
    // no persistent oscillator to mute
  } else {
    // 再開: 描画とオーディオを再開
    loop();
    isPaused = false;
    pauseButton.html('一時停止');
    tryResumeAudio();
    // Ensure oscillators exist and nudge amplitude
    ensureOscillators();
    if (transientOsc && transientEnv) transientEnv.play(transientOsc, 0, 0.02);
  }
}

function draw() {
  background(26, 26, 26);

  // 定期的にAudioContextのresumeを試みる（稀にブラウザがsuspendするため）
  audioResumeCounter++;
  if (audioResumeCounter > 300) {
    tryResumeAudio();
    audioResumeCounter = 0;
  }

  // (heartbeat visual removed)

  // (removed periodic console logging to avoid console-related slowdowns)
  
  // (UI text removed as requested)
  
  // 自動的にボールを追加
  ballSpawnTimer++;
  // spawn less frequently and cap balls lower to reduce simulation cost
  if (ballSpawnTimer > 240 && balls.length < 5) {
    balls.push(new Ball(random(width * 0.2, width * 0.8), 50));
    ballSpawnTimer = 0;
  }

  // limit total number of lines to avoid CPU blowup (further reduced)
  const MAX_LINES = 4;
  if (lines.length > MAX_LINES) {
    lines.splice(0, lines.length - MAX_LINES);
  }

  // rebuild spatial grid periodically to accelerate collision checks
  gridRebuildCounter++;
  if (gridRebuildCounter >= GRID_REBUILD_INTERVAL) {
    buildSpatialGrid();
    gridRebuildCounter = 0;
  }
  
  // ボールの更新と表示
  for (let i = balls.length - 1; i >= 0; i--) {
    balls[i].checkLineCollision(lines);
    if (!balls[i].update()) {
      balls.splice(i, 1);
      if (balls.length === 0) {
        balls.push(new Ball(width / 2, 100));
      }
    } else {
      balls[i].display();
    }
  }
  
  // 線の更新と表示
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].update()) {
      lines.splice(i, 1);
      // we removed this line, skip calling display() on the removed entry
      continue;
    }
    // defensive: ensure the entry still exists before calling display
    if (lines[i]) lines[i].display();
  }
  
  // 現在描画中の線を表示
  if (currentLine) {
    currentLine.display();
  }
  
  // グリッド効果（オプション） — 無効化して描画負荷を減らす
  // drawGrid();
}

function drawGrid() {
  push();
  stroke(255, 255, 255, 20);
  strokeWeight(1);
  let spacing = 80;
  
  for (let x = 0; x < width; x += spacing) {
    line(x, 0, x, height);
  }
  for (let y = 0; y < height; y += spacing) {
    line(0, y, width, y);
  }
  pop();
}

// マウスとタッチの両方に対応
function mousePressed() {
  // ユーザー操作でオーディオコンテキストをアンロック
  if (typeof userStartAudio === 'function') {
    userStartAudio().then(() => {
      // ensure oscillators are available after user gesture
      ensureOscillators();
    }).catch(()=>{});
  } else {
    ensureOscillators();
  }

  currentLine = new Line();
  currentLine.addPoint(mouseX, mouseY);
}

function mouseDragged() {
  if (currentLine) {
    // 前のポイントから一定距離離れている場合のみ追加
    let lastPoint = currentLine.points[currentLine.points.length - 1];
    if (dist(mouseX, mouseY, lastPoint.x, lastPoint.y) > 5) {
      currentLine.addPoint(mouseX, mouseY);
    }
  }
  // 描画速度に応じて短いトランジェント音を鳴らす（レート制限）
  if (transientOsc && transientEnv) {
    let now = millis();
    if (now - lastTransientTime > 40) {
      let speed = dist(mouseX, mouseY, pmouseX, pmouseY);
      let f = constrain(map(speed, 0, 60, 220, 600), 220, 900);
      transientOsc.freq(f);
      transientEnv.play(transientOsc, 0, 0.04);
      lastTransientTime = now;
    }
  }
}

function mouseReleased() {
  if (currentLine && currentLine.points.length > 1) {
    lines.push(currentLine);
  }
  currentLine = null;
  // nothing persistent to fade; keep audio idle
}

// タッチイベント対応
function touchStarted() {
  // ユーザー操作でオーディオコンテキストをアンロック（タッチでも必要）
  if (typeof userStartAudio === 'function') {
    userStartAudio().then(() => {
      ensureOscillators();
    }).catch(()=>{});
  } else {
      ensureOscillators();
  }

  currentLine = new Line();
  currentLine.addPoint(mouseX, mouseY);
  return false; // デフォルトの動作を防止
}

function touchMoved() {
  if (currentLine) {
    let lastPoint = currentLine.points[currentLine.points.length - 1];
    if (dist(mouseX, mouseY, lastPoint.x, lastPoint.y) > 5) {
      currentLine.addPoint(mouseX, mouseY);
    }
  }
  // タッチの速度で短いトランジェントを鳴らす（レート制限）
  if (transientOsc && transientEnv) {
    let now = millis();
    if (now - lastTransientTime > 40) {
      let speed = dist(mouseX, mouseY, pmouseX, pmouseY);
      let f = constrain(map(speed, 0, 60, 220, 600), 220, 900);
      transientOsc.freq(f);
      transientEnv.play(transientOsc, 0, 0.04);
      lastTransientTime = now;
    }
  }
  return false;
}

function touchEnded() {
  if (currentLine && currentLine.points.length > 1) {
    lines.push(currentLine);
  }
  currentLine = null;
  // nothing persistent to fade
  return false;
}

// ウィンドウサイズ変更時
function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}
