// GCT Departures MVP v3
// Multi doors + obstruction reopen + real door-beep audio clips (from user files)

const canvas = document.getElementById("world");
const ctx = canvas.getContext("2d");

const timeLabel = document.getElementById("timeLabel");
const trainList = document.getElementById("trainList");

const selectedNone = document.getElementById("selectedNone");
const doorPanel = document.getElementById("doorPanel");
const selName = document.getElementById("selName");
const selLine = document.getElementById("selLine");
const selTrack = document.getElementById("selTrack");
const selDep = document.getElementById("selDep");
const selEta = document.getElementById("selEta");
const selDoor = document.getElementById("selDoor");
const selBuzz = document.getElementById("selBuzz");

const btnOpen = document.getElementById("btnOpen");
const btnClose = document.getElementById("btnClose");
const btnBuzz = document.getElementById("btnBuzz");

const toast = document.getElementById("toast");

function showToast(msg){
  toast.textContent = msg;
  toast.classList.remove("hidden");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(()=>toast.classList.add("hidden"), 1400);
}

// --- Audio (real clips extracted from your files) ---
const SOUND_URLS = {
  "M8": "audio/M8.m4a",
  "M7A": "audio/M7A.m4a",
  "M3A": "audio/M3A.m4a",
  "DIESEL": "audio/DIESEL.m4a"
};

let audioUnlocked = false;
function unlockAudioOnce(){
  if(audioUnlocked) return;
  audioUnlocked = true;
  // iOS needs a user gesture before audio can play; this primes it.
  try{
    const a = new Audio();
    a.src = SOUND_URLS["M7A"];
    a.volume = 0.01;
    a.play().then(()=>{ a.pause(); }).catch(()=>{});
  }catch(e){}
}
function playDoorBeep(trainType){
  const url = SOUND_URLS[trainType] || SOUND_URLS["M7A"];
  const a = new Audio(url);
  a.volume = 1.0;
  a.play().catch(()=>{ /* ignore */ });
}

// --- Helpers ---
function rnd(arr){ return arr[Math.floor(Math.random()*arr.length)]; }
function clamp(v,a,b){ return Math.max(a, Math.min(b,v)); }
function fmtTime(s){
  const m = Math.floor(s/60);
  const r = Math.floor(s%60);
  return String(m).padStart(2,"0")+":"+String(r).padStart(2,"0");
}
function fmtCountdown(sec){
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s/60);
  const r = s%60;
  return `${m}:${String(r).padStart(2,"0")}`;
}

// --- World layout ---
const WORLD = { w: 3000, h: 640, cameraX: 0 };

const TRACK_COUNT = 18;
const trackY0 = 110;
const trackGap = 28;

const TRACKS = [];
for(let i=0;i<TRACK_COUNT;i++){
  TRACKS.push({ index: i+1, y: trackY0 + i*trackGap });
}

const PLATFORMS = [];
for(let i=0;i<TRACKS.length-1;i++){
  const yMid = (TRACKS[i].y + TRACKS[i+1].y)/2;
  if(i % 2 === 0){
    PLATFORMS.push({ between: [TRACKS[i].index, TRACKS[i+1].index], y: yMid, h: trackGap-6 });
  }
}
function pickPlatformForTrack(trackIndex){
  let best = PLATFORMS[0];
  let bestD = Infinity;
  const ty = TRACKS[trackIndex-1].y;
  for(const p of PLATFORMS){
    const d = Math.abs(p.y - ty);
    if(d < bestD){ bestD = d; best = p; }
  }
  return best;
}

// --- Trains ---
const LINES = [
  {name:"Hudson", destinationPool:["Poughkeepsie","Croton-Harmon","Tarrytown","Yonkers"]},
  {name:"Harlem", destinationPool:["White Plains","North White Plains","Mount Kisco","Southeast"]},
  {name:"New Haven", destinationPool:["Stamford","Greenwich","New Haven","Bridgeport"]}
];
const TRAIN_TYPES = ["M8","M7A","M3A","DIESEL"];

let startTime = performance.now();
let nowSec = 0;

let nextTrainId = 300;
const trains = [];
const people = [];

const DOOR_COUNT = 4;
const CLOSE_DURATION = 1.3; // seconds for closing animation

function makeDoors(train){
  // 4 doors evenly spaced along the train body
  const rel = [0.22, 0.42, 0.62, 0.82];
  return rel.map((r, i)=>({
    index: i,
    rel: r,
    state: "open",       // open | closing | closed
    t: 0,                // timer for closing
    flash: 0             // obstruction flash
  }));
}

function spawnTrain(){
  const line = rnd(LINES);
  const dest = rnd(line.destinationPool);
  const type = rnd(TRAIN_TYPES);
  const track = rnd(TRACKS);

  const spawnX = 220;
  const departIn = 60 + Math.floor(Math.random()*95);
  const departAt = nowSec + departIn;

  const t = {
    id: nextTrainId++,
    line: line.name,
    dest,
    type,
    track: track.index,
    x: spawnX,
    y: track.y,
    w: 260,
    h: 16,
    doors: [],
    buzzing: false,
    state: "boarding", // boarding, departing, gone
    departAt,
    depDelay: 0,
    platform: null
  };
  t.platform = pickPlatformForTrack(t.track);
  t.doors = makeDoors(t);
  trains.push(t);

  // Base flow
  const baseCount = 26 + Math.floor(Math.random()*28);
  for(let i=0;i<baseCount;i++){
    spawnPassenger(t, false, i);
  }
}

function doorWorldX(train, door){
  return train.x + train.w * door.rel;
}

function spawnPassenger(train, late=false, seed=0){
  const plat = train.platform;
  const px = 60 + Math.random()*180;
  const py = plat.y + (Math.random()*plat.h - plat.h/2);
  const speed = late ? (95 + Math.random()*60) : (30 + Math.random()*18);

  const laneY = plat.y + (Math.random()*10 - 5);

  // Choose a door (random, but stable per passenger)
  const doorIndex = Math.floor(Math.random()*DOOR_COUNT);

  people.push({
    x: px,
    y: py,
    speed,
    targetTrainId: train.id,
    doorIndex,
    late,
    boarded: false,
    missed: false,
    phase: 0,
    laneY,
    personalXOffset: (seed % 7) * 3
  });
}

function getTrainById(id){ return trains.find(t=>t.id===id) || null; }

let selectedTrainId = null;
function setSelected(train){
  selectedTrainId = train ? train.id : null;
  if(!train){
    selectedNone.classList.remove("hidden");
    doorPanel.classList.add("hidden");
    return;
  }
  selectedNone.classList.add("hidden");
  doorPanel.classList.remove("hidden");
  updateDoorPanel(train);
}

function overallDoorStatus(t){
  const states = t.doors.map(d=>d.state);
  const allOpen = states.every(s=>s==="open");
  const allClosed = states.every(s=>s==="closed");
  const anyClosing = states.some(s=>s==="closing");
  if(allOpen) return "OPEN";
  if(allClosed) return "CLOSED";
  if(anyClosing) return "CLOSING";
  return "MIXED";
}

function updateDoorPanel(t){
  selName.textContent = `${t.type} • ${t.dest}`;
  selLine.textContent = t.line;
  selTrack.textContent = `Track ${t.track}`;
  selDep.textContent = fmtTime(t.departAt);
  selEta.textContent = fmtCountdown(t.departAt - nowSec);
  selDoor.textContent = overallDoorStatus(t);
  selBuzz.textContent = t.buzzing ? "ON" : "OFF";
}

btnOpen.addEventListener("click", ()=>{
  const t = getTrainById(selectedTrainId);
  if(!t || t.state!=="boarding") return;
  unlockAudioOnce();
  for(const d of t.doors){
    d.state = "open";
    d.t = 0;
  }
  t.buzzing = false;
  showToast("Doors OPEN");
  updateDoorPanel(t);
});

btnClose.addEventListener("click", ()=>{
  const t = getTrainById(selectedTrainId);
  if(!t || t.state!=="boarding") return;
  unlockAudioOnce();

  // Start closing animation for any open doors
  let started = false;
  for(const d of t.doors){
    if(d.state === "open"){
      d.state = "closing";
      d.t = CLOSE_DURATION;
      started = true;
    }
  }
  if(started){
    playDoorBeep(t.type); // play the real door-beep clip once per close action
    showToast("Doors CLOSING…");
  } else {
    showToast("Doors already closing/closed");
  }
  updateDoorPanel(t);
});

btnBuzz.addEventListener("click", ()=>{
  const t = getTrainById(selectedTrainId);
  if(!t || t.state!=="boarding") return;
  t.buzzing = true;

  // Late runners appear. They can run, but doors must be open or closing to board.
  const lateCount = 6 + Math.floor(Math.random()*14);
  for(let i=0;i<lateCount;i++){
    spawnPassenger(t, true, i);
  }
  showToast("BUZZ — late runners!");
  updateDoorPanel(t);
});

// --- Drag-to-scroll + tap-to-select ---
let dragging = false;
let dragStartX = 0;
let camStartX = 0;

canvas.addEventListener("pointerdown",(e)=>{
  canvas.setPointerCapture(e.pointerId);
  dragging = true;
  dragStartX = e.clientX;
  camStartX = WORLD.cameraX;
  unlockAudioOnce();
});

canvas.addEventListener("pointermove",(e)=>{
  if(!dragging) return;
  const dx = e.clientX - dragStartX;
  WORLD.cameraX = clamp(camStartX - dx, 0, WORLD.w - canvas.width);
});

canvas.addEventListener("pointerup",(e)=>{
  dragging = false;
  const moved = Math.abs(e.clientX - dragStartX);
  if(moved < 6){
    const rect = canvas.getBoundingClientRect();
    const mx = (e.clientX - rect.left) * (canvas.width / rect.width);
    const my = (e.clientY - rect.top) * (canvas.height / rect.height);
    const wx = mx + WORLD.cameraX;
    const wy = my;

    const hit = trains
      .filter(t=>t.state!=="gone")
      .find(t=> wx>=t.x && wx<=t.x+t.w && wy>=t.y-12 && wy<=t.y+12);

    if(hit) setSelected(hit);
  }
});
canvas.addEventListener("pointercancel", ()=> dragging=false);

// --- UI list ---
function tagForTrain(t){
  const ds = overallDoorStatus(t);
  if(ds==="OPEN") return ["OPEN","open"];
  if(ds==="CLOSED") return ["CLOSED","closed"];
  if(ds==="CLOSING") return ["CLOSING","closing"];
  return ["MIXED","closing"];
}
function rebuildTrainList(){
  const upcoming = [...trains]
    .filter(t=>t.state!=="gone")
    .sort((a,b)=>a.departAt-b.departAt)
    .slice(0, 14);

  trainList.innerHTML = "";
  for(const t of upcoming){
    const card = document.createElement("div");
    card.className = "trainCard";
    card.addEventListener("click", ()=> setSelected(t));
    const tag = tagForTrain(t);
    const eta = fmtCountdown(t.departAt - nowSec);
    card.innerHTML = `
      <div class="top">
        <div><b>${t.line}</b> → ${t.dest}</div>
        <div class="tag ${tag[1]}">${tag[0]}</div>
      </div>
      <div class="small">Track ${t.track} • ${t.type} • departs ${fmtTime(t.departAt)} • in ${eta}</div>
    `;
    trainList.appendChild(card);
  }
}

// --- Simulation ---
let spawnCooldown = 0;

function update(dt){
  nowSec = (performance.now() - startTime)/1000;
  timeLabel.textContent = fmtTime(nowSec);

  spawnCooldown -= dt;
  if(spawnCooldown <= 0){
    const active = trains.filter(t=>t.state!=="gone").length;
    if(active < 7) spawnTrain();
    spawnCooldown = 10 + Math.random()*10;
  }

  // Door closing timers
  for(const t of trains){
    if(t.state !== "boarding") continue;
    for(const d of t.doors){
      if(d.flash > 0) d.flash = Math.max(0, d.flash - dt);
      if(d.state === "closing"){
        d.t -= dt;
        if(d.t <= 0){
          d.state = "closed";
          d.t = 0;
        }
      }
    }
  }

  // Train departure logic:
  // - must be at/after departAt AND buzzing AND all doors closed
  for(const t of trains){
    if(t.state==="gone") continue;

    if(t.state==="boarding"){
      const timeToGo = nowSec >= t.departAt;
      const allClosed = t.doors.every(d=>d.state==="closed");
      if(timeToGo && t.buzzing && allClosed){
        t.state = "departing";
        t.depDelay = 0;
        showToast("Departing!");
      }
    } else if(t.state==="departing"){
      t.depDelay += dt;
      if(t.depDelay > 0.25){
        t.x += 380 * dt; // forward along track
      }
      if(t.x - WORLD.cameraX > canvas.width + 260){
        t.state = "gone";
      }
    }
  }

  // People movement + obstruction logic
  for(const p of people){
    if(p.boarded || p.missed) continue;
    const t = getTrainById(p.targetTrainId);

    if(!t || t.state!=="boarding"){
      p.missed = true;
      continue;
    }

    const plat = t.platform;
    const door = t.doors[p.doorIndex] || t.doors[0];
    const doorX = doorWorldX(t, door);
    const doorY = plat.y;

    // Phase 0 -> lane
    const laneTargetX = t.x - 30 + p.personalXOffset;
    let tx, ty;
    if(p.phase === 0){
      tx = laneTargetX;
      ty = p.laneY;
      if(Math.hypot(tx-p.x, ty-p.y) < 10) p.phase = 1;
    } else {
      tx = doorX;
      ty = doorY;
    }

    const dx = tx - p.x;
    const dy = ty - p.y;
    const dist = Math.hypot(dx,dy);
    if(dist > 0.001){
      const step = p.speed * dt;
      p.x += (dx/dist) * Math.min(step, dist);
      p.y += (dy/dist) * Math.min(step, dist);
    }

    // At door:
    if(p.phase === 1){
      const nearDoor = Math.hypot(p.x-doorX, p.y-doorY) < 9;
      if(nearDoor){
        if(door.state === "open"){
          p.boarded = true;
        } else if(door.state === "closing"){
          // slip in during closing -> obstruction -> door reopens
          p.boarded = true;
          door.state = "open";
          door.t = 0;
          door.flash = 0.7;
          showToast("Door obstructed — reopening");
        } else {
          // closed: bunch up outside
          p.x = clamp(p.x, doorX-14, doorX-6);
        }
      }
    }
  }

  const sel = getTrainById(selectedTrainId);
  if(sel) updateDoorPanel(sel);

  rebuildTrainList();
}

function drawPerson(px, py, late){
  ctx.fillStyle = late ? "rgba(255,255,255,0.95)" : "rgba(255,255,255,0.72)";
  // head
  ctx.beginPath();
  ctx.arc(px, py-3, 2.2, 0, Math.PI*2);
  ctx.fill();
  // body
  ctx.fillRect(px-1.2, py-2, 2.4, 6);
}

function drawDoorMarker(train, door, ox){
  const x = ox + doorWorldX(train, door);
  const y = train.y - 8;
  const h = train.h;
  // open gap width
  let gap = 10;
  if(door.state === "closed") gap = 2;
  if(door.state === "closing"){
    const p = clamp(door.t / CLOSE_DURATION, 0, 1); // 1 -> 0
    gap = 2 + 8*p;
  }

  // door obstruction flash
  if(door.flash > 0){
    ctx.fillStyle = "rgba(239,68,68,0.85)";
    ctx.fillRect(x-7, y, 14, h);
  }

  // door gap indicator
  ctx.fillStyle = "rgba(0,0,0,0.50)";
  ctx.fillRect(x-gap/2, y, gap, h);

  // closing animation panels (optional visual)
  if(door.state === "closing"){
    const p = clamp(door.t / CLOSE_DURATION, 0, 1);
    const offset = 5*p; // panels slide inward as p decreases
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    ctx.fillRect(x-10, y, 3+offset, h);
    ctx.fillRect(x+7-offset, y, 3+offset, h);
  }
}

function draw(){
  ctx.clearRect(0,0,canvas.width,canvas.height);
  const ox = -WORLD.cameraX;

  // background
  ctx.fillStyle = "#06101a";
  ctx.fillRect(0,0,canvas.width,canvas.height);

  // platforms
  for(const p of PLATFORMS){
    const y = p.y - p.h/2;
    ctx.fillStyle = "rgba(255,255,255,0.05)";
    ctx.fillRect(ox+0, y, WORLD.w, p.h);
  }

  // tracks
  for(const tr of TRACKS){
    const y = tr.y;
    ctx.strokeStyle = "rgba(180,210,255,0.16)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(ox+0, y);
    ctx.lineTo(ox+WORLD.w, y);
    ctx.stroke();

    ctx.strokeStyle = "rgba(255,255,255,0.06)";
    ctx.lineWidth = 1;
    for(let x=0; x<WORLD.w; x+=70){
      ctx.beginPath();
      ctx.moveTo(ox+x, y-5);
      ctx.lineTo(ox+x+18, y+5);
      ctx.stroke();
    }

    ctx.fillStyle = "rgba(255,255,255,0.35)";
    ctx.font = "12px system-ui";
    ctx.fillText("T"+tr.index, ox+8, y-10);
  }

  // people
  for(const p of people){
    if(p.boarded || p.missed) continue;
    const t = getTrainById(p.targetTrainId);
    if(!t || t.state!=="boarding") continue;
    drawPerson(ox+p.x, p.y, p.late);
  }

  // trains
  for(const t of trains){
    if(t.state==="gone") continue;
    let fill = "rgba(148,163,184,0.86)";
    const ds = overallDoorStatus(t);
    if(ds==="OPEN") fill = "rgba(34,197,94,0.78)";
    if(ds==="CLOSING") fill = "rgba(250,204,21,0.80)";
    if(ds==="CLOSED") fill = "rgba(148,163,184,0.86)";
    if(t.state==="departing") fill = "rgba(96,165,250,0.88)";

    ctx.fillStyle = fill;
    ctx.fillRect(ox+t.x, t.y-8, t.w, t.h);

    // door markers
    for(const d of t.doors){
      drawDoorMarker(t, d, ox);
    }

    // label
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.font = "12px system-ui";
    const eta = fmtCountdown(t.departAt - nowSec);
    ctx.fillText(`${t.type} • ${t.dest} • dep ${fmtTime(t.departAt)} (${eta})`, ox+t.x, t.y-14);
  }

  // overlay hints
  ctx.fillStyle = "rgba(255,255,255,0.55)";
  ctx.font = "12px system-ui";
  ctx.fillText("Drag left/right to scroll", 12, 22);
  ctx.fillText("Tap a train to select", 12, 38);

  // camera bar
  const ratio = canvas.width / WORLD.w;
  const barW = Math.max(50, canvas.width * ratio);
  const maxCam = (WORLD.w - canvas.width) || 1;
  const barX = (WORLD.cameraX / maxCam) * (canvas.width - barW);

  ctx.fillStyle = "rgba(255,255,255,0.08)";
  ctx.fillRect(10, canvas.height-18, canvas.width-20, 8);
  ctx.fillStyle = "rgba(96,165,250,0.55)";
  ctx.fillRect(10+barX, canvas.height-18, barW, 8);
}

let last = performance.now();
function loop(){
  const now = performance.now();
  const dt = Math.min(0.05, (now-last)/1000);
  last = now;
  update(dt);
  draw();
  requestAnimationFrame(loop);
}

// Start
for(let i=0;i<5;i++) spawnTrain();
rebuildTrainList();
loop();
