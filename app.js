// Create Audio Context
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();

// Master Gain
const masterGain = audioCtx.createGain();
masterGain.gain.value = 0.9;
masterGain.connect(audioCtx.destination);

// ============================================================
// GUITAR STRING ORDER
// ============================================================
const tuning = [
    64, // string 1: high E
    59, // string 2: B
    55, // string 3: G
    50, // string 4: D
    45, // string 5: A
    40  // string 6: low E
];

// ============================================================
// Envelope Settings
// ============================================================
const envelope = {
    attack: 0.005,
    decay: 0.08,
    sustain: 0.6,
    release: 0.25
};

// ============================================================
// Sound Types
// ============================================================
let currentSoundType = "electric_clean";

const soundTypes = {
    electric_clean:      { oscType: "sine", gainBoost: 2.0 },
    electric_distortion: { oscType: "sawtooth", gainBoost: 2.4 },
    nylon:               { oscType: "triangle", gainBoost: 1.8 },
    triangle:            { oscType: "triangle", gainBoost: 1.6 }
};

// ============================================================
// Distortion Curve Generator
// ============================================================
function makeDistortionCurve(amount) {
    const n_samples = 44100;
    const curve = new Float32Array(n_samples);
    const deg = Math.PI / 180;
    let x;

    for (let i = 0; i < n_samples; i++) {
        x = (i * 2 / n_samples) - 1;
        curve[i] = (3 + amount) * x * 20 * deg / (Math.PI + amount * Math.abs(x));
    }

    return curve;
}

// ============================================================
// Convert string+fret → frequency
// ============================================================
function getFrequency(stringNum, fret) {
    const midi = tuning[stringNum] + fret;
    return 440 * Math.pow(2, (midi - 69) / 12);
}

// ============================================================
// Sound Engine (Stereo + Delay + EQ + Saturation + Bass)
// ============================================================
function playUnifiedSound(freqStart, freqEnd = null, vibratoHz = null, gainBoost = 1.0) {
    const now = audioCtx.currentTime;

    // Oscillators (Clean + Nylon + Piano)
    const oscClean = audioCtx.createOscillator();
    oscClean.type = soundTypes[currentSoundType].oscType;
    oscClean.frequency.setValueAtTime(freqStart, now);

    const oscNylon = audioCtx.createOscillator();
    oscNylon.type = "triangle";
    oscNylon.frequency.setValueAtTime(freqStart, now);

    const oscPiano = audioCtx.createOscillator();
    oscPiano.type = "sine";
    oscPiano.frequency.setValueAtTime(freqStart, now);

    // Frequency ramp (bend/slide)
    if (freqEnd !== null) {
        oscClean.frequency.linearRampToValueAtTime(freqEnd, now + 0.25);
        oscNylon.frequency.linearRampToValueAtTime(freqEnd, now + 0.25);
        oscPiano.frequency.linearRampToValueAtTime(freqEnd, now + 0.25);
    }

    // Vibrato
    if (vibratoHz !== null) {
        const vibrato = audioCtx.createOscillator();
        const vibratoGain = audioCtx.createGain();
        vibrato.frequency.value = vibratoHz;
        vibratoGain.gain.value = 10;
        vibrato.connect(vibratoGain);
        vibratoGain.connect(oscClean.frequency);
        vibratoGain.connect(oscNylon.frequency);
        vibratoGain.connect(oscPiano.frequency);
        vibrato.start(now);
        vibrato.stop(now + 1.3);
    }

    // Envelope (LOUDER + SOFTER)
    const gainNode = audioCtx.createGain();
    gainNode.gain.setValueAtTime(0, now);
    gainNode.gain.linearRampToValueAtTime(1.6 * gainBoost, now + envelope.attack);
    gainNode.gain.linearRampToValueAtTime(1.2 * gainBoost, now + envelope.attack + envelope.decay);
    gainNode.gain.linearRampToValueAtTime(0, now + envelope.attack + envelope.decay + envelope.release);

    // EQ (Bass + Mid + Treble)
    const bassEQ = audioCtx.createBiquadFilter();
    bassEQ.type = "lowshelf";
    bassEQ.frequency.value = 180;
    bassEQ.gain.value = 6;

    const midEQ = audioCtx.createBiquadFilter();
    midEQ.type = "peaking";
    midEQ.frequency.value = 1200;
    midEQ.Q.value = 1.2;
    midEQ.gain.value = 2;

    const trebleEQ = audioCtx.createBiquadFilter();
    trebleEQ.type = "highshelf";
    trebleEQ.frequency.value = 4500;
    trebleEQ.gain.value = 3;

    // Saturation
    const saturation = audioCtx.createWaveShaper();
    saturation.curve = makeDistortionCurve(15);
    saturation.oversample = "2x";

    // Stereo widening
    const stereo = audioCtx.createStereoPanner();
    stereo.pan.value = 0.25;

    // Delay
    const delay = audioCtx.createDelay();
    delay.delayTime.value = 0.12;

    const delayGain = audioCtx.createGain();
    delayGain.gain.value = 0.35;

    // Reverb
    const reverb = audioCtx.createConvolver();
    reverb.buffer = makeReverbBuffer(audioCtx, 0.28);

    // Connect chain
    oscClean.connect(gainNode);
    oscNylon.connect(gainNode);
    oscPiano.connect(gainNode);

    gainNode.connect(bassEQ);
    bassEQ.connect(midEQ);
    midEQ.connect(trebleEQ);
    trebleEQ.connect(saturation);
    saturation.connect(stereo);

    stereo.connect(delay);
    delay.connect(delayGain);
    delayGain.connect(reverb);

    stereo.connect(reverb);

    reverb.connect(masterGain);

    // Start/Stop
    oscClean.start(now);
    oscNylon.start(now);
    oscPiano.start(now);

    const stopTime = now + envelope.attack + envelope.decay + envelope.release + 0.05;

    oscClean.stop(stopTime);
    oscNylon.stop(stopTime);
    oscPiano.stop(stopTime);
}

// ============================================================
// Reverb Generator
// ============================================================
function makeReverbBuffer(ctx, length) {
    const rate = ctx.sampleRate;
    const buffer = ctx.createBuffer(2, rate * length, rate);
    for (let c = 0; c < 2; c++) {
        const channel = buffer.getChannelData(c);
        for (let i = 0; i < channel.length; i++) {
            channel[i] =
                (Math.random() * 2 - 1) *
                Math.pow(1 - i / channel.length, 2);
        }
    }
    return buffer;
}

// ============================================================
// Main Note Playback
// ============================================================
function playNote(stringNum, fret, gainBoost = 1.0) {
    const freq = getFrequency(stringNum, fret);
    const boost = soundTypes[currentSoundType].gainBoost * gainBoost;
    playUnifiedSound(freq, null, null, boost);
}

// ============================================================
// Sound Type Switching
// ============================================================
function setSoundType(type) {
    if (soundTypes[type]) {
        currentSoundType = type;
        const btn = document.getElementById("sound-type-button");
        if (btn) btn.textContent = type.replace("_", " ");
    }
}

/* ============================================================
   TECHNIQUE ENGINE
   ============================================================ */

function playHammerOn(stringNum, fromFret, toFret) {
    playUnifiedSound(getFrequency(stringNum, fromFret), null, null, 1.2);
    setTimeout(() => playUnifiedSound(getFrequency(stringNum, toFret), null, null, 1.8), 60);
}

function playPullOff(stringNum, fromFret, toFret) {
    playUnifiedSound(getFrequency(stringNum, fromFret), null, null, 1.8);
    setTimeout(() => playUnifiedSound(getFrequency(stringNum, toFret), null, null, 1.2), 60);
}

function playBend(stringNum, fret, semitones = 1) {
    const base = getFrequency(stringNum, fret);
    const target = base * Math.pow(2, semitones / 12);
    playUnifiedSound(base, target, null, 1.8);
}

function playRelease(stringNum, fret, semitones = 1) {
    const base = getFrequency(stringNum, fret);
    const start = base * Math.pow(2, semitones / 12);
    playUnifiedSound(start, base, null, 1.8);
}

function playSlide(stringNum, fromFret, toFret) {
    const start = getFrequency(stringNum, fromFret);
    const end = getFrequency(stringNum, toFret);
    playUnifiedSound(start, end, null, 1.8);
}

function playGhost(stringNum, fret) {
    playUnifiedSound(getFrequency(stringNum, fret), null, null, 0.8);
}

function playHarmonic(stringNum, fret) {
    playUnifiedSound(getFrequency(stringNum, fret) * 2, null, null, 1.4);
}

function playVibrato(stringNum, fret) {
    playUnifiedSound(getFrequency(stringNum, fret), null, 6, 1.8);
}

function playHold(stringNum, fret) {
    playUnifiedSound(getFrequency(stringNum, fret), null, null, 1.8);
}

function playTechniqueBlock(stringNum, fret, tech, meta) {
    switch (tech) {
        case "hammer": playHammerOn(stringNum, meta.from, meta.to); break;
        case "pull": playPullOff(stringNum, meta.from, meta.to); break;
        case "bend": playBend(stringNum, fret, meta.semitones || 1); break;
        case "release": playRelease(stringNum, fret, meta.semitones || 1); break;
        case "slideUp":
        case "slideDown": playSlide(stringNum, meta.from, meta.to); break;
        case "ghost": playGhost(stringNum, fret); break;
        case "harmonic": playHarmonic(stringNum, fret); break;
        case "vibrato": playVibrato(stringNum, fret); break;
        case "hold": playHold(stringNum, fret); break;
        default: playNote(stringNum, fret); break;
    }
}

function findPrevFretBlock(stringNum, column, grid) {
    for (let c = column - 1; c >= 0; c--) {
        const cell = grid[stringNum][c];
        if (cell && cell.fret !== null) return cell.fret;
    }
    return null;
}

/* ============================================================
   ASCII PARSER + GRID + ASCII RENDERER
   ============================================================ */

function parseTab(rawText) {
    const lines = rawText.split("\n").map(l => l.trimEnd());
    const blocks = [];
    let current = [];

    for (let line of lines) {
        if (line.includes("|") && /^[eBGDAE]/.test(line[0])) {
            current.push(line);
        } else {
            if (current.length === 6) blocks.push(current);
            current = [];
        }
    }

    if (current.length === 6) blocks.push(current);
    return blocks;
}

function blockToGrid(blockLines) {
    const grid = [[], [], [], [], [], []];

    for (let s = 0; s < 6; s++) {
        const asciiLine = blockLines[s];
        const content = asciiLine.substring(
            asciiLine.indexOf("|") + 1,
            asciiLine.lastIndexOf("|")
        );

        let col = 0;

        for (let i = 0; i < content.length; i++) {
            const ch = content[i];

            if (/\d/.test(ch)) {
                let num = ch;
                while (i + 1 < content.length && /\d/.test(content[i + 1])) {
                    num += content[i + 1];
                    i++;
                }
                grid[s][col] = { fret: parseInt(num), technique: "normal" };
                col++;
                continue;
            }

            if (ch === "h") { grid[s][col] = { fret: null, technique: "hammer" }; col++; continue; }
            if (ch === "p") { grid[s][col] = { fret: null, technique: "pull" }; col++; continue; }
            if (ch === "b") { grid[s][col] = { fret: null, technique: "bend" }; col++; continue; }
            if (ch === "/") { grid[s][col] = { fret: null, technique: "slideUp" }; col++; continue; }
            if (ch === "\\") { grid[s][col] = { fret: null, technique: "slideDown" }; col++; continue; }
            if (ch === "~") { grid[s][col] = { fret: null, technique: "vibrato" }; col++; continue; }
            if (ch === "x") { grid[s][col] = { fret: null, technique: "ghost" }; col++; continue; }

            if (ch === "N" && content[i + 1] === "H") {
                grid[s][col] = { fret: null, technique: "harmonic" };
                i++;
                col++;
                continue;
            }

            if (ch === "H" && content[i + 1] === "O" && content[i + 2] === "L" && content[i + 3] === "D") {
                grid[s][col] = { fret: null, technique: "hold" };
                i += 3;
                col++;
                continue;
            }

            grid[s][col] = null;
            col++;
        }
    }

    return grid;
}

function parseMultiBlocks(rawText) {
    return parseTab(rawText).map(block => blockToGrid(block));
}

function gridToAscii(grid) {
    const lines = [];

    for (let s = 0; s < 6; s++) {
        let line = "";

        for (let c = 0; c < grid[s].length; c++) {
            const cell = grid[s][c];

            if (!cell) { line += "-"; continue; }
            if (cell.fret !== null) { line += cell.fret.toString(); continue; }

            switch (cell.technique) {
                case "hammer": line += "h"; break;
                case "pull": line += "p"; break;
                case "bend": line += "b"; break;
                case "slideUp": line += "/"; break;
                case "slideDown": line += "\\"; break;
                case "vibrato": line += "~"; break;
                case "ghost": line += "x"; break;
                case "harmonic": line += "NH"; break;
                case "hold": line += "H"; break;
                default: line += "-"; break;
            }
        }

        lines.push(line);
    }

    return lines.join("\n");
}

function renderTab(grids, container) {
    container.innerHTML = "";

    grids.forEach((grid, blockIndex) => {
        const asciiText = gridToAscii(grid);

        const pre = document.createElement("pre");
        pre.className = "ascii-block";
        pre.dataset.block = blockIndex;
        pre.textContent = asciiText;

        container.appendChild(pre);
    });
}

/* ============================================================
   PLAYLINE ENGINE + FLOW + CLICK-TO-PLAY
   ============================================================ */

let loadedGrids = null;

const playLine = {
    block: 0,
    column: 0,
    flow: 120,
    playing: false,
    timer: null
};

// Create playback line
const playLineEl = document.createElement("div");
playLineEl.id = "play-line";
document.body.appendChild(playLineEl);

// Pixel-perfect column → X position
function getColumnX(blockEl, col) {
    const text = blockEl.textContent.split("\n")[0];
    let x = 0;

    let colCount = 0;
    for (let i = 0; i < text.length && colCount < col; i++) {
        const ch = text[i];
        if (/\d/.test(ch)) {
            let num = ch;
            while (i + 1 < text.length && /\d/.test(text[i + 1])) {
                num += text[++i];
            }
            x += num.length * 8;
            colCount++;
        } else {
            x += 8;
            colCount++;
        }
    }

    return x;
}

// Move play line inside ASCII block (scroll‑safe + pixel‑perfect)
function movePlayLine() {
    const blockEl = document.querySelector(`.ascii-block[data-block="${playLine.block}"]`);
    if (!blockEl) return;

    // Measure actual rendered width up to current column (accurate for digits)
    const span = document.createElement("span");
    span.style.visibility = "hidden";
    span.style.position = "absolute";
    span.style.whiteSpace = "pre";
    span.textContent = blockEl.textContent.split("\n")[0].slice(0, playLine.column);
    blockEl.appendChild(span);
    const x = span.getBoundingClientRect().width;
    blockEl.removeChild(span);

    // SCROLL‑SAFE positioning (offsetLeft/offsetTop NEVER change when scrolling)
    const blockOffsetLeft = blockEl.offsetLeft;
    const blockOffsetTop = blockEl.offsetTop;

    // Final position inside the tab container
    playLineEl.style.position = "absolute";
    playLineEl.style.left = (blockOffsetLeft + x) + "px";
    playLineEl.style.top = blockOffsetTop + "px";
    playLineEl.style.height = blockEl.offsetHeight + "px";
    playLineEl.style.width = "2px";
    playLineEl.style.background = "#ff3b3b";
    playLineEl.style.boxShadow = "0 0 6px #ff3b3b";
    playLineEl.style.display = "block";
}

// Play one column
function stepPlayLine() {
    if (!playLine.playing) return;

    const grid = loadedGrids[playLine.block];

    if (!grid || playLine.column >= grid[0].length) {
        playLine.block++;
        playLine.column = 0;

        if (playLine.block >= loadedGrids.length) {
            stopPlay();
            return;
        }
    }

    const block = loadedGrids[playLine.block];

    for (let s = 0; s < 6; s++) {
        const cell = block[s][playLine.column];
        if (!cell) continue;

        const stringNum = s;
        const fret = cell.fret;
        const tech = cell.technique || "normal";

        const meta = {};
        const prevFret = findPrevFretBlock(stringNum, playLine.column, block);

        if (tech === "hammer" || tech === "pull" || tech === "slideUp" || tech === "slideDown") {
            meta.from = prevFret;
            meta.to = fret;
        }

        if (tech === "bend" || tech === "release") {
            meta.semitones = 1;
        }

        if (tech === "normal") {
            playNote(stringNum, fret);
        } else {
            playTechniqueBlock(stringNum, fret, tech, meta);
        }
    }

    movePlayLine();
    playLine.column++;

        const dashTime = (60000 / playLine.flow) / 10;
    playLine.timer = setTimeout(stepPlayLine, dashTime);
}
// ------------------------------------------------------------
// ELEMENTS
// ------------------------------------------------------------
const playBtn = document.getElementById("play-btn");
const playIcon = document.getElementById("play-icon");
const pauseIcon = document.getElementById("pause-icon");

// ------------------------------------------------------------
// Start Play (resume-safe)
// ------------------------------------------------------------
function startPlay() {
    if (!loadedGrids) return;
    if (playLine.playing) return;

    playLine.playing = true;

    const dashTime = (60000 / playLine.flow) / 10;
    playLine.timer = setTimeout(stepPlayLine, dashTime);

    playIcon.style.display = "none";
    pauseIcon.style.display = "block";
}

// ------------------------------------------------------------
// Pause Play (freeze position)
// ------------------------------------------------------------
function pausePlay() {
    playLine.playing = false;
    clearTimeout(playLine.timer);

    playIcon.style.display = "block";
    pauseIcon.style.display = "none";
}

// ------------------------------------------------------------
// Stop Play (reset everything)
// ------------------------------------------------------------
function stopPlay() {
    playLine.playing = false;
    clearTimeout(playLine.timer);

    playLine.block = 0;
    playLine.column = 0;

    playLineEl.style.display = "none";

    playIcon.style.display = "block";
    pauseIcon.style.display = "none";
}

// ------------------------------------------------------------
// Play/Pause Toggle 
// ------------------------------------------------------------
function togglePlay() {
    if (!loadedGrids) return;

    if (playLine.playing) {
        pausePlay();
    } else {
        startPlay();
    }
}

// ------------------------------------------------------------
// CLICK BUTTON TO TOGGLE PLAY/PAUSE
// ------------------------------------------------------------
playBtn.addEventListener("click", togglePlay);

// ------------------------------------------------------------
// SPACEBAR HOTKEY — PLAY/PAUSE
// ------------------------------------------------------------
document.addEventListener("keydown", (e) => {
    if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
    }
});

// ------------------------------------------------------------
// CLICK-TO-PLAY 
// ------------------------------------------------------------
document.addEventListener("click", (e) => {
    const sel = window.getSelection();
    if (!sel.rangeCount) return;

    const range = sel.getRangeAt(0);
    const node = range.startContainer;

    if (!node || !node.parentNode) return;
    if (!node.parentNode.classList.contains("ascii-block")) return;

    const blockIndex = parseInt(node.parentNode.dataset.block);
    const colIndex = range.startOffset;

    playLine.block = blockIndex;
    playLine.column = colIndex;

    movePlayLine();
    startPlay();
});

// ------------------------------------------------------------
// FLOW SLIDER
// ------------------------------------------------------------
const flowSlider = document.getElementById("flow-slider");

if (flowSlider) {
    flowSlider.value = playLine.flow;

    flowSlider.addEventListener("input", () => {
        playLine.flow = parseInt(flowSlider.value);

        if (playLine.playing) {
            clearTimeout(playLine.timer);
            const dashTime = 60000 / playLine.flow;
            playLine.timer = setTimeout(stepPlayLine, dashTime);
        }
    });
}

// ------------------------------------------------------------
// Load Tab
// ------------------------------------------------------------
document.getElementById("load-btn").addEventListener("click", () => {
    const rawText = document.getElementById("tab-input").value.trim();
    if (!rawText) return;

    loadedGrids = parseMultiBlocks(rawText);

    const container = document.getElementById("tab-container");
    renderTab(loadedGrids, container);

    playLine.block = 0;
    playLine.column = 0;
});



// ------------------------------------------------------------
// Resume Audio Context on any click
// ------------------------------------------------------------
document.addEventListener("click", () => {
    if (audioCtx.state === "suspended") {
        audioCtx.resume();
    }
});
