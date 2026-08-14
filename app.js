let loadedGrids = [];

// Playback state
let playLine = {
    block: 0,
    column: 0,
    playing: false,
    flow: 120,
    timer: null
};

// Playline DOM element (vertical bar)
const playLineEl = document.getElementById("play-line");


/* ============================================================
   SOUND ENGINE
   ============================================================ */

// Create Audio Context
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();

// Master Gain
const masterGain = audioCtx.createGain();
masterGain.gain.value = 0.9;
masterGain.connect(audioCtx.destination);

// ============================================================
// REAL GUITAR STRING ORDER (1–6)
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

/* ============================================================
   NEW MODULE — FIXED WAH FILTER (COCKED-WAH TONE)
   ============================================================ */

function createFixedWahFilter() {
    const wah = audioCtx.createBiquadFilter();
    wah.type = "bandpass";
    wah.frequency.value = 1450;   // cocked-wah sweet spot
    wah.Q.value = 3.5;
    return wah;
}

/* ============================================================
   NEW MODULE — SOFT PALM MUTE FILTER
   ============================================================ */

function createPalmMuteFilter() {
    const pm = audioCtx.createBiquadFilter();
    pm.type = "lowpass";
    pm.frequency.value = 900;     // soft clean mute
    pm.Q.value = 0.7;
    return pm;
}

/* ============================================================
   NEW MODULE — SOFT ELECTRIC PINCH HARMONIC TONE
   ============================================================ */

function applyPinchHarmonicTone(freq) {
    return freq * 2.05; // slight brightness, soft electric harmonic
}

/* ============================================================
   NEW MODULE — SHRED NOISE GENERATOR
   ============================================================ */

function playShredNoise() {
    const now = audioCtx.currentTime;

    const bufferSize = 2048;
    const noise = audioCtx.createScriptProcessor(bufferSize, 1, 1);

    noise.onaudioprocess = function(e) {
        const out = e.outputBuffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
            out[i] = (Math.random() * 2 - 1) * 0.35;
        }
    };

    const gain = audioCtx.createGain();
    gain.gain.setValueAtTime(0.6, now);
    gain.gain.exponentialRampToValueAtTime(0.01, now + 0.25);

    noise.connect(gain);
    gain.connect(masterGain);

    setTimeout(() => noise.disconnect(), 300);
}

/* ============================================================
   INSTANT CHORD ENGINE
   ============================================================ */

function playChordInstant(stringFrets) {
    for (const sf of stringFrets) {
        playUnifiedSound(getFrequency(sf.string, sf.fret), null, null, 1.0);
    }
}

/* ============================================================
   STACKED FRETS (FAST SEQUENCE 4 → 2 → 0)
   ============================================================ */
function playStackedFrets(stringNum, frets) {
    if (!Array.isArray(frets) || frets.length === 0) {
        console.warn("Invalid stacked frets:", frets);
        return;
    }

    let delay = 0;
    for (const f of frets) {
        setTimeout(() => {
            playNormal(stringNum, f);
        }, delay);
        delay += 65;
    }
}

/* ============================================================
   PICKUP TONE SHIFT (NECK PICKUP)
   ============================================================ */

function applyNeckPickupTone(filterNode) {
    filterNode.type = "lowshelf";
    filterNode.frequency.value = 300;
    filterNode.gain.value = 4;
}

/* ============================================================
   Unified Sound Engine (Stereo + Delay + EQ + Saturation + Bass)
   ============================================================ */

function playUnifiedSound(freqStart, freqEnd = null, vibratoHz = null, gainBoost = 1.0, extraFilter = null) {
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

    // Envelope
    const gainNode = audioCtx.createGain();
    gainNode.gain.setValueAtTime(0, now);
    gainNode.gain.linearRampToValueAtTime(1.6 * gainBoost, now + envelope.attack);
    gainNode.gain.linearRampToValueAtTime(1.2 * gainBoost, now + envelope.attack + envelope.decay);
    gainNode.gain.linearRampToValueAtTime(0, now + envelope.attack + envelope.decay + envelope.release);

    // EQ Chain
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

    // Extra filter (palm mute, wah, pickup tone)
    let extra = extraFilter || null;

    // Connect chain
    oscClean.connect(gainNode);
    oscNylon.connect(gainNode);
    oscPiano.connect(gainNode);

    gainNode.connect(bassEQ);
    bassEQ.connect(midEQ);
    midEQ.connect(trebleEQ);

    if (extra) {
        trebleEQ.connect(extra);
        extra.connect(saturation);
    } else {
        trebleEQ.connect(saturation);
    }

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

/* ============================================================
   Reverb Generator
   ============================================================ */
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

/* ============================================================
   Main Note Playback
   ============================================================ */
function playNote(stringNum, fret, gainBoost = 1.0) {
    const freq = getFrequency(stringNum, fret);
    const boost = soundTypes[currentSoundType].gainBoost * gainBoost;
    playUnifiedSound(freq, null, null, boost);
}

/* ============================================================
   Sound Type Switching
   ============================================================ */
function setSoundType(type) {
    if (soundTypes[type]) {
        currentSoundType = type;
        const btn = document.getElementById("sound-type-button");
        if (btn) btn.textContent = type.replace("_", " ");
    }
}
/* ============================================================
   PART 2 — TECHNIQUE ENGINE (FULL SAFE VERSION)
   ============================================================ */

// Hammer-on
function playHammerOn(stringNum, fromFret, toFret) {
    if (!Number.isFinite(fromFret) || !Number.isFinite(toFret)) return;
    playUnifiedSound(getFrequency(stringNum, fromFret), null, null, 1.2);
    setTimeout(() => {
        playUnifiedSound(getFrequency(stringNum, toFret), null, null, 1.8);
    }, 55);
}

// Pull-off
function playPullOff(stringNum, fromFret, toFret) {
    if (!Number.isFinite(fromFret) || !Number.isFinite(toFret)) return;
    playUnifiedSound(getFrequency(stringNum, fromFret), null, null, 1.8);
    setTimeout(() => {
        playUnifiedSound(getFrequency(stringNum, toFret), null, null, 1.2);
    }, 55);
}

// Hammer/Pull sequence
function playHammerPullSequence(stringNum, frets) {
    if (!Array.isArray(frets) || frets.length < 2) {
        console.warn("Invalid hammer/pull sequence:", frets);
        return;
    }

    let delay = 0;
    for (let i = 0; i < frets.length - 1; i++) {
        const from = frets[i];
        const to = frets[i + 1];

        if (!Number.isFinite(from) || !Number.isFinite(to)) continue;

        setTimeout(() => {
            if (to > from) playHammerOn(stringNum, from, to);
            else playPullOff(stringNum, from, to);
        }, delay);

        delay += 65;
    }
}

// Bend
function playBend(stringNum, fret, semitones = 1) {
    if (!Number.isFinite(fret)) return;
    const base = getFrequency(stringNum, fret);
    const target = base * Math.pow(2, semitones / 12);
    playUnifiedSound(base, target, null, 1.8);
}

// Release bend
function playRelease(stringNum, fret, semitones = 1) {
    if (!Number.isFinite(fret)) return;
    const base = getFrequency(stringNum, fret);
    const start = base * Math.pow(2, semitones / 12);
    playUnifiedSound(start, base, null, 1.8);
}

// Bend + Release
function playBendRelease(stringNum, bendFret, releaseFret) {
    if (!Number.isFinite(bendFret) || !Number.isFinite(releaseFret)) return;
    playBend(stringNum, bendFret, 1);
    setTimeout(() => playRelease(stringNum, releaseFret, 1), 180);
}

// Slide
function playSlide(stringNum, fromFret, toFret) {
    if (!Number.isFinite(fromFret) || !Number.isFinite(toFret)) return;
    const start = getFrequency(stringNum, fromFret);
    const end = getFrequency(stringNum, toFret);
    playUnifiedSound(start, end, null, 1.8);
}

// Ghost note
function playGhost(stringNum, fret) {
    if (!Number.isFinite(fret)) return;
    playUnifiedSound(getFrequency(stringNum, fret), null, null, 0.6);
}

// Natural harmonic
function playNaturalHarmonic(stringNum, fret) {
    if (!Number.isFinite(fret)) return;
    playUnifiedSound(getFrequency(stringNum, fret) * 2, null, null, 1.4);
}

// Pinch harmonic
function playPinchHarmonic(stringNum, fret) {
    if (!Number.isFinite(fret)) return;
    const freq = getFrequency(stringNum, fret);
    const phFreq = applyPinchHarmonicTone(freq);
    playUnifiedSound(phFreq, null, null, 1.5);
}

// Vibrato
function playVibrato(stringNum, fret) {
    if (!Number.isFinite(fret)) return;
    playUnifiedSound(getFrequency(stringNum, fret), null, 6, 1.8);
}

// Long vibrato
function playVibratoSustain(stringNum, fret) {
    if (!Number.isFinite(fret)) return;
    playUnifiedSound(getFrequency(stringNum, fret), null, 6, 2.0);
}

// HOLD sustain
function playHold(stringNum, fret) {
    if (!Number.isFinite(fret)) return;
    playUnifiedSound(getFrequency(stringNum, fret), null, null, 2.0);
}

// Palm mute
function playPalmMute(stringNum, fret) {
    if (!Number.isFinite(fret)) return;
    const pm = createPalmMuteFilter();
    playUnifiedSound(getFrequency(stringNum, fret), null, null, 1.0, pm);
}

// Wah
function playWah(stringNum, fret) {
    if (!Number.isFinite(fret)) return;
    const wah = createFixedWahFilter();
    playUnifiedSound(getFrequency(stringNum, fret), null, null, 1.0, wah);
}

// Pickup tone
function playPickupTone(stringNum, fret) {
    if (!Number.isFinite(fret)) return;
    const filter = audioCtx.createBiquadFilter();
    applyNeckPickupTone(filter);
    playUnifiedSound(getFrequency(stringNum, fret), null, null, 1.0, filter);
}

// Shred noise
function playShred() {
    playShredNoise();
}

// Stacked frets
function playStacked(stringNum, frets) {
    if (!Array.isArray(frets)) return;
    playStackedFrets(stringNum, frets);
}

// Instant chord
function playChord(stringFrets) {
    if (!Array.isArray(stringFrets)) return;
    playChordInstant(stringFrets);
}

/* ============================================================
   MASTER TECHNIQUE DISPATCHER
   ============================================================ */

function playTechniqueBlock(stringNum, fret, tech, meta) {

        const safeFret =
        Number.isFinite(fret) ? fret :
        Number.isFinite(meta?.fret) ? meta.fret :
        Number.isFinite(meta?.from) ? meta.from :
        Number.isFinite(meta?.to) ? meta.to :
        null;

    if (tech !== "shred" && tech !== "stacked" && tech !== "chord") {
        if (!Number.isFinite(safeFret)) {
            console.warn("Technique skipped due to invalid fret:", tech, meta);
            return;
        }
    }

    switch (tech) {

        case "hammer":
            playHammerOn(stringNum, meta.from, meta.to);
            break;

        case "pull":
            playPullOff(stringNum, meta.from, meta.to);
            break;

        case "hammerPullSeq":
            playHammerPullSequence(stringNum, meta.sequence);
            break;

        case "bend":
            playBend(stringNum, safeFret, meta.semitones || 1);
            break;

        case "release":
            playRelease(stringNum, safeFret, meta.semitones || 1);
            break;

        case "bendRelease":
            playBendRelease(stringNum, meta.bendFret, meta.releaseFret);
            break;

        case "slideUp":
        case "slideDown":
            playSlide(stringNum, meta.from, meta.to);
            break;

        case "ghost":
            playGhost(stringNum, safeFret);
            break;

        case "harmonic":
            playNaturalHarmonic(stringNum, safeFret);
            break;

        case "pinch":
            playPinchHarmonic(stringNum, safeFret);
            break;

        case "vibrato":
            playVibrato(stringNum, safeFret);
            break;

        case "vibratoLong":
            playVibratoSustain(stringNum, safeFret);
            break;

        case "hold":
            playHold(stringNum, safeFret);
            break;

        case "palmMute":
            playPalmMute(stringNum, safeFret);
            break;

        case "wah":
            playWah(stringNum, safeFret);
            break;

        case "pickupTone":
            playPickupTone(stringNum, safeFret);
            break;

        case "shred":
            playShred();
            break;

        case "stacked":
            playStacked(stringNum, meta.frets);
            break;

        case "chord":
            playChord(meta.stringFrets);
            break;

        default:
            playNote(stringNum, safeFret);
            break;
    }
}


/* ============================================================
   FIND PREVIOUS FRET IN COLUMN (for slides, hammer, pull)
   ============================================================ */

function findPrevFretBlock(stringNum, column, grid) {
    for (let c = column - 1; c >= 0; c--) {
        const cell = grid[stringNum][c];
        if (cell && cell.fret !== null) return cell.fret;
    }
    return null;
}

/* ============================================================
   DIAGNOSTIC PARSER
   ============================================================ */

function debug(msg) {
    console.log("%c[DEBUG] " + msg, "color:#00e1ff;font-weight:bold;");
}

/* ============================================================
   UNIVERSAL CLEANER
   ============================================================ */
function cleanTabText(raw) {
    debug("Cleaning raw text...");

    return raw
        // Remove page numbers like "Page 1/10"
        .replace(/Page\s+\d+\/\d+/gi, "")

        // Remove Guitar Pro track labels (gtr1, gtr2, etc.)
        .replace(/gtr\d+/gi, "")

        // Normalize repeat markers
        .replace(/\|\:/g, "|")
        .replace(/\:\|/g, "|")

        // Remove trailing spaces
        .replace(/[ \t]+$/gm, "");
}

/* ============================================================
   UNIVERSAL TAB LINE DETECTOR
   ============================================================ */
function isTabLine(line) {
      return (
        /^([eEbBgGdDaA][bB]?)\|/.test(line) ||   
        /^\|[-0-9hpbs~\\/]+/.test(line)         
    );
}


/* ============================================================
   UNIVERSAL TAB PARSER
   ============================================================ */
function parseTab(rawText) {
    const cleaned = cleanTabText(rawText);
    const lines = cleaned.split("\n").map(l => l.trim());

    const blocks = [];
    let current = [];

    for (let line of lines) {

        if (isTabLine(line)) {
            current.push(line);

            if (current.length === 6) {
                blocks.push([...current]);
                current = [];
            }

            continue;
        }

    }

    return blocks;
}

/* ============================================================
   PARSE BLOCK → GRID
   ============================================================ */
function splitFrets(numStr) {
    // Split multi-digit numbers into valid frets (0–24)
    const result = [];
    let i = 0;

    while (i < numStr.length) {
        // Try 2-digit fret first
        if (i + 1 < numStr.length) {
            const two = parseInt(numStr.substring(i, i + 2));
            if (two <= 24) {
                result.push(two);
                i += 2;
                continue;
            }
        }

        // Fallback to 1-digit fret
        const one = parseInt(numStr[i]);
        result.push(one);
        i++;
    }

    return result;
}



/* ============================================================
   MULTI-BLOCK PARSER
   ============================================================ */
function parseMultiBlocks(rawText) {
    debug("parseMultiBlocks called.");
    const blocks = parseTab(rawText);

    debug("Converting blocks to grids...");
    const grids = blocks.map(block => blockToGrid(block));

    debug("Total grids: " + grids.length);
    return grids;
}

/* ============================================================
   TECHNIQUE DETECTION HELPERS
   ============================================================ */

function detectHammerPullSequence(str) {
    const seq = [];
    let num = "";

    for (let i = 0; i < str.length; i++) {
        const ch = str[i];

        if (/\d/.test(ch)) {
            num += ch;
            continue;
        }

        if (num.length > 0) {
            seq.push(parseInt(num));
            num = "";
        }
    }

    if (num.length > 0) seq.push(parseInt(num));

    return seq.length >= 2 ? seq : null;
}

function detectStackedFrets(str) {
    if (/^\d{3}$/.test(str)) {
        return str.split("").map(n => parseInt(n));
    }
    return null;
}

function detectBendRelease(str) {
    const match = str.match(/b(\d+)b(\d+)/);
    if (!match) return null;
    return {
        bendFret: parseInt(match[1]),
        releaseFret: parseInt(match[2])
    };
}

/* ============================================================
   BLOCK → GRID PARSER 
   ============================================================ */

function splitFrets(numStr) {
    const result = [];
    let i = 0;

    while (i < numStr.length) {
        if (i + 1 < numStr.length) {
            const two = parseInt(numStr.substring(i, i + 2));
            if (two <= 24) {
                result.push(two);
                i += 2;
                continue;
            }
        }
        result.push(parseInt(numStr[i]));
        i++;
    }
    return result;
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
            let ch = content[i];

            /* ============================================================
               PARENTHESIS NOTES ( (15) )
               ============================================================ */
            if (ch === "(") {
                let num = "";
                let j = i + 1;
                while (j < content.length && /\d/.test(content[j])) {
                    num += content[j++];
                }
                if (content[j] === ")") {
                    const frets = splitFrets(num);
                    for (const f of frets) {
                        grid[s][col++] = { fret: f, technique: "normal" };
                    }
                    i = j;
                    continue;
                }
            }

            /* ============================================================
               MULTI-DIGIT FRETS (WITH SPLITTING)
               ============================================================ */
            if (/\d/.test(ch)) {
                let num = ch;
                while (i + 1 < content.length && /\d/.test(content[i + 1])) {
                    num += content[++i];
                }

                if (num.length === 3 && parseInt(num) > 24) {
                    grid[s][col++] = {
                        fret: null,
                        technique: "stacked",
                        frets: num.split("").map(n => parseInt(n))
                    };
                    continue;
                }

                const frets = splitFrets(num);
                for (const f of frets) {
                    grid[s][col++] = { fret: f, technique: "normal" };
                }
                continue;
            }

            /* ============================================================
               FULL BEND (full)
               ============================================================ */
            if (content.slice(i, i + 4) === "full") {
                grid[s][col++] = { fret: null, technique: "bendFull" };
                i += 3;
                continue;
            }

            /* ============================================================
               HALF BEND (hb)
               ============================================================ */
            if (content.slice(i, i + 2) === "hb") {
                grid[s][col++] = { fret: null, technique: "bendHalf" };
                i += 1;
                continue;
            }

            /* ============================================================
               BEND RELEASE (br)
               ============================================================ */
            if (content.slice(i, i + 2) === "br") {
                grid[s][col++] = { fret: null, technique: "bendRelease" };
                i += 1;
                continue;
            }

            /* ============================================================
               BEND (b)
               ============================================================ */
            if (ch === "b") {
                grid[s][col++] = { fret: null, technique: "bend" };
                continue;
            }

            /* ============================================================
               HAMMER + PULL CHAINS (h15p14)
               ============================================================ */
            if (ch === "h" || ch === "p") {
                let seq = ch;
                let j = i + 1;
                while (j < content.length && (/\d/.test(content[j]) || content[j] === "h" || content[j] === "p")) {
                    seq += content[j++];
                }
                grid[s][col++] = { fret: null, technique: "legatoChain", chain: seq };
                i = j - 1;
                continue;
            }

            /* ============================================================
               SLIDE PREFIX (s14)
               ============================================================ */
            if (ch === "s" && /\d/.test(content[i + 1])) {
                let num = "";
                let j = i + 1;
                while (j < content.length && /\d/.test(content[j])) {
                    num += content[j++];
                }
                const frets = splitFrets(num);
                grid[s][col++] = { fret: frets[0], technique: "slideUp" };
                i = j - 1;
                continue;
            }

            /* ============================================================
               SLIDE SUFFIX (12s)
               ============================================================ */
            if (ch === "s" && /\d/.test(content[i - 1])) {
                grid[s][col++] = { fret: null, technique: "slideUp" };
                continue;
            }

            /* ============================================================
               SLIDE /11 or \10
               ============================================================ */
            if (ch === "/" || ch === "\\") {
                let dir = ch === "/" ? "slideUp" : "slideDown";
                let num = "";
                let j = i + 1;
                while (j < content.length && /\d/.test(content[j])) {
                    num += content[j++];
                }
                if (num.length > 0) {
                    const frets = splitFrets(num);
                    grid[s][col++] = { fret: frets[0], technique: dir };
                    i = j - 1;
                    continue;
                }
                grid[s][col++] = { fret: null, technique: dir };
                continue;
            }

            /* ============================================================
               LONG VIBRATO (~~~~~~)
               ============================================================ */
            if (ch === "~") {
                let count = 1;
                while (i + 1 < content.length && content[i + 1] === "~") {
                    count++;
                    i++;
                }
                grid[s][col++] = {
                    fret: null,
                    technique: count >= 4 ? "vibratoLong" : "vibrato"
                };
                continue;
            }

            /* ============================================================
               GHOST NOTE
               ============================================================ */
            if (ch === "x") {
                grid[s][col++] = { fret: null, technique: "ghost" };
                continue;
            }

            /* ============================================================
               NATURAL HARMONIC (NH)
               ============================================================ */
            if (content.slice(i, i + 2) === "NH") {
                grid[s][col++] = { fret: null, technique: "harmonic" };
                i++;
                continue;
            }

            /* ============================================================
               PINCH HARMONIC (PH)
               ============================================================ */
            if (content.slice(i, i + 2) === "PH") {
                grid[s][col++] = { fret: null, technique: "pinch" };
                i++;
                continue;
            }

            /* ============================================================
               HOLD
               ============================================================ */
            if (content.slice(i, i + 4) === "HOLD") {
                grid[s][col++] = { fret: null, technique: "hold" };
                i += 3;
                continue;
            }

            /* ============================================================
               DEFAULT EMPTY CELL
               ============================================================ */
            grid[s][col++] = null;
        }
    }

    return grid;
}


/* ============================================================
   MULTI-BLOCK PARSER
   ============================================================ */

function parseMultiBlocks(rawText) {
    return parseTab(rawText).map(block => blockToGrid(block));
}

/* ============================================================
   ASCII RENDERER
   ============================================================ */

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
                case "bendRelease": line += "b"; break;
                case "slideUp": line += "/"; break;
                case "slideDown": line += "\\"; break;
                case "vibrato": line += "~"; break;
                case "vibratoLong": line += "~~~"; break;
                case "ghost": line += "x"; break;
                case "harmonic": line += "NH"; break;
                case "pinch": line += "PH"; break;
                case "hold": line += "HOLD"; break;
                case "palmMute": line += "PM"; break;
                case "wah": line += "wah"; break;
                case "pickupTone": line += "PH"; break;
                case "shred": line += "\\\\\\\\"; break;
                case "stacked": line += cell.frets.join(""); break;
                case "hammerPullSeq": line += "h"; break;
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
   UI + UTILITY INTEGRATION
   ============================================================ */

/* ============================================================
   DOM ELEMENTS
   ============================================================ */

const tabInput = document.getElementById("tab-input");
const loadBtn = document.getElementById("load-btn");
const tabContainer = document.getElementById("tab-container");

const playBtn = document.getElementById("play-btn");
const playIcon = document.getElementById("play-icon");
const pauseIcon = document.getElementById("pause-icon");

const soundTypeBtn = document.getElementById("sound-type-button");
const flowSliderEl = document.getElementById("flow-slider");

/* ============================================================
   SOUND TYPE BUTTON
   ============================================================ */

if (soundTypeBtn) {
    soundTypeBtn.addEventListener("click", () => {
        const types = Object.keys(soundTypes);
        const idx = types.indexOf(currentSoundType);
        const next = types[(idx + 1) % types.length];
        setSoundType(next);
    });
}

/* ============================================================
   LOAD TAB BUTTON
   ============================================================ */

if (loadBtn) {
    loadBtn.addEventListener("click", () => {
        const rawText = tabInput.value.trim();
        if (!rawText) return;

        loadedGrids = parseMultiBlocks(rawText);
        renderTab(loadedGrids, tabContainer);

        playLine.block = 0;
        playLine.column = 0;
        playLineEl.style.display = "none";
    });
}

/* ============================================================
   FLOW SLIDER
   ============================================================ */

if (flowSliderEl) {
    flowSliderEl.value = playLine.flow;

    flowSliderEl.addEventListener("input", () => {
        playLine.flow = parseInt(flowSliderEl.value);

        if (playLine.playing) {
            clearTimeout(playLine.timer);
            const dashTime = (60000 / playLine.flow) / 10;
            playLine.timer = setTimeout(stepPlayLine, dashTime);
        }
    });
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

    // Move to next block if column ends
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
        const tech = cell.technique || "normal";

        // Find previous fret for techniques
        const prevFret = findPrevFretBlock(stringNum, playLine.column, block);

        // ============================================================
        // NORMAL NOTE SAFETY
        // ============================================================
        if (tech === "normal") {

            if (!Number.isFinite(cell.fret)) {
                console.warn("INVALID NORMAL NOTE:", {
                    string: s,
                    column: playLine.column,
                    cell
                });
                continue;
            }

            playNote(stringNum, cell.fret);
            continue;
        }

        // ============================================================
        // TECHNIQUE META BUILDER
        // ============================================================
        const meta = {};

        // Hammer / Pull / Slide
        if (tech === "hammer" || tech === "pull" || tech === "slideUp" || tech === "slideDown") {
            meta.from = Number.isFinite(prevFret) ? prevFret : null;
            meta.to   = Number.isFinite(cell.to) ? cell.to :
                        Number.isFinite(cell.fret) ? cell.fret : null;

            if (!Number.isFinite(meta.from) || !Number.isFinite(meta.to)) {
                console.warn("INVALID HAMMER/PULL/SLIDE:", {
                    string: s,
                    column: playLine.column,
                    cell,
                    meta
                });
                continue;
            }
        }

        // Bend / Release
        if (tech === "bend" || tech === "release") {
            const baseFret =
                Number.isFinite(cell.fret) ? cell.fret :
                Number.isFinite(cell.from) ? cell.from :
                Number.isFinite(prevFret)  ? prevFret :
                Number.isFinite(cell.to)   ? cell.to :
                null;

            if (!Number.isFinite(baseFret)) {
                console.warn("INVALID BEND/RELEASE:", {
                    string: s,
                    column: playLine.column,
                    cell
                });
                continue;
            }

            meta.fret = baseFret;
            meta.semitones = 1;
        }

        // Vibrato / Harmonic / Ghost / Pinch
        if (tech === "vibrato" || tech === "harmonic" || tech === "ghost" || tech === "pinch") {
            const baseFret =
                Number.isFinite(cell.fret) ? cell.fret :
                Number.isFinite(prevFret)  ? prevFret : null;

            if (!Number.isFinite(baseFret)) {
                console.warn("INVALID VIBRATO/HARMONIC/GHOST/PINCH:", {
                    string: s,
                    column: playLine.column,
                    cell
                });
                continue;
            }

            meta.fret = baseFret;
        }

        // ============================================================
        // SAFE FRET RESOLUTION
        // ============================================================
        const safeFret =
            Number.isFinite(meta.fret) ? meta.fret :
            Number.isFinite(cell.fret) ? cell.fret :
            Number.isFinite(prevFret)  ? prevFret :
            Number.isFinite(meta.from) ? meta.from :
            Number.isFinite(meta.to)   ? meta.to :
            null;

        if (!Number.isFinite(safeFret) &&
            tech !== "shred" &&
            tech !== "stacked" &&
            tech !== "chord") {

            console.warn("INVALID TECHNIQUE FRET:", {
                string: s,
                column: playLine.column,
                tech,
                cell,
                meta
            });

            continue;
        }

        // ============================================================
        // EXECUTE TECHNIQUE
        // ============================================================
        playTechniqueBlock(stringNum, safeFret, tech, meta);
    }

    // Move play cursor
    movePlayLine();
    playLine.column++;

    // Timing
    const dashTime = (60000 / playLine.flow) / 10;
    playLine.timer = setTimeout(stepPlayLine, dashTime);
}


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


/* ============================================================
   PLAY BUTTON
   ============================================================ */

if (playBtn) {
    playBtn.addEventListener("click", togglePlay);
}

/* ============================================================
   SPACEBAR HOTKEY
   ============================================================ */

document.addEventListener("keydown", (e) => {
    if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
    }
});

function togglePlay() {
    if (!loadedGrids.length) return;

    if (playLine.playing) {
        pausePlay();
    } else {
        startPlay();
    }
}


/* ============================================================
   CLICK-TO-PLAY (jump + immediate play)
   ============================================================ */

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

/* ============================================================
   AUTO RESUME AUDIO CONTEXT
   ============================================================ */

document.addEventListener("click", () => {
    if (audioCtx.state === "suspended") {
        audioCtx.resume();
    }
});

/* ============================================================
   SCROLL BEHAVIOR — KEEP PLAYLINE VISIBLE
   ============================================================ */

document.addEventListener("scroll", () => {
    if (playLine.playing) movePlayLine();
});

/* ============================================================
   INITIAL UI STATE
   ============================================================ */

playIcon.style.display = "block";
pauseIcon.style.display = "none";
playLineEl.style.display = "none";
