
const canvas = document.getElementById("droneCanvas");
const ctx = canvas.getContext("2d");

const password = document.getElementById("password");
const unlock = document.getElementById("unlock");
const message = document.getElementById("message");
const status = document.getElementById("status");
const replay = document.getElementById("replay");

const CONFIG = {
    contrast: 115,
    brightness: 110,
    photoOpacity: 0.45,
    maxDrones: 22000,
    particleSize: 0.65,
    lineOpacity: 0.15,
    lineWidth: 0.45,
    formationTime: 22000,
    gamma: 1.6,
    edgeBoost: 0.08
};

let W, H;
let image = null;
let drones = [];
let connections = [];
let portraitLayer;
let portrait;
let animationID;
let startTime = null;

// SCREEN SETUP

function resize() {
    W = window.innerWidth;
    H = window.innerHeight;

    const dpr = Math.min(
        window.devicePixelRatio || 1, 2
    );

    canvas.width = W * dpr;
    canvas.height = H * dpr;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

resize();

window.addEventListener("resize", () => {
    resize();

    if (image) {
        createFormation();
        startShow();
    }
});

// PASSWORD DECRYPTION

async function unlockPhoto() {

    if (!password.value) {
        message.textContent = "Enter password";
        return;
    }

    unlock.disabled = true;
    message.textContent = "Decrypting...";

    let imageURL;

    try {
        const response = await fetch("./encrypted.json");

        if (!response.ok) {
            throw new Error("Encrypted file missing");
        }

        const encrypted = await response.json();

        const material = await crypto.subtle.importKey(
            "raw",
            new TextEncoder().encode(password.value),
            "PBKDF2",
            false,
            ["deriveKey"]
        );

        const key = await crypto.subtle.deriveKey(
            {
                name: "PBKDF2",
                salt: new Uint8Array(encrypted.salt),
                iterations: encrypted.iterations,
                hash: "SHA-256"
            },
            material,
            {
                name: "AES-GCM",
                length: 256
            },
            false,
            ["decrypt"]
        );

        const decrypted = await crypto.subtle.decrypt(
            {
                name: "AES-GCM",
                iv: new Uint8Array(encrypted.iv)
            },
            key,
            new Uint8Array(encrypted.data)
        );

        imageURL = URL.createObjectURL(
            new Blob([decrypted], {
                type: "image/jpeg"
            })
        );

        image = new Image();
        image.src = imageURL;

        await image.decode();

        createFormation();

        password.value = "";

        document.getElementById("lockScreen")
            .style.display = "none";

        startShow();

    } catch (error) {

        message.textContent =
            "Access denied or image unavailable.";

        console.error(error);

    } finally {

        if (imageURL) {
            URL.revokeObjectURL(imageURL);
        }

        unlock.disabled = false;
    }
}

unlock.addEventListener("click", unlockPhoto);

password.addEventListener("keydown", e => {
    if (e.key === "Enter" && !unlock.disabled) {
        unlockPhoto();
    }
});

// ADAPTIVE PARTICLE GENERATION

function createFormation() {

    drones = [];
    connections = [];

    const ratio = image.width / image.height;

    let w = W * 0.94;
    let h = w / ratio;

    if (h > H * 0.88) {
        h = H * 0.88;
        w = h * ratio;
    }

    portrait = {
        x: (W - w) / 2,
        y: (H - h) / 2,
        w,
        h
    };

    const sw = 500;
    const sh = Math.max(1, Math.round(sw / ratio));

    portraitLayer = document.createElement("canvas");

    portraitLayer.width = sw;
    portraitLayer.height = sh;

    const pc = portraitLayer.getContext("2d");

    pc.filter =
        `grayscale(100%) ` +
        `contrast(${CONFIG.contrast}%) ` +
        `brightness(${CONFIG.brightness}%)`;

    pc.drawImage(image, 0, 0, sw, sh);

    const pixels = pc.getImageData(
        0, 0, sw, sh
    ).data;

    function brightnessAt(x, y) {

        x = Math.max(0, Math.min(sw - 1, x));
        y = Math.max(0, Math.min(sh - 1, y));

        const i = (y * sw + x) * 4;

        return (
            pixels[i] * 0.299 +
            pixels[i + 1] * 0.587 +
            pixels[i + 2] * 0.114
        ) / 255;
    }

    const count = Math.min(
        CONFIG.maxDrones,
        Math.floor(w * h / 12)
    );

    let attempts = 0;
    const occupied = new Set();
const minSpacing = 2;

    // Random positions instead of rectangular grid

    while (
        drones.length < count &&
        attempts < count * 25
    ) {

        attempts++;

        const u = Math.random();
        const v = Math.random();

        const x = Math.floor(u * sw);
        const y = Math.floor(v * sh);

        const b = brightnessAt(x, y);

        const gx =
            brightnessAt(x + 1, y) -
            brightnessAt(x - 1, y);

        const gy =
            brightnessAt(x, y + 1) -
            brightnessAt(x, y - 1);

        const edge = Math.min(
            1, Math.hypot(gx, gy)
        );

        const density = Math.min(
            1,
            Math.pow(b, 1.5) + edge * 0.65
        );

        if (Math.random() > density) continue;

        const intensity = Math.min(
            1,
            Math.pow(b, CONFIG.gamma) +
            edge * CONFIG.edgeBoost
        );

        if (intensity < 0.025) continue;
const px = Math.floor(u * w / minSpacing);
const py = Math.floor(v * h / minSpacing);

let overlap = false;

for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
        if (occupied.has(`${px + dx},${py + dy}`)) {
            overlap = true;
        }
    }
}

if (overlap) continue;

occupied.add(`${px},${py}`);

        drones.push({
            sx: Math.random() * W,
            sy: H + Math.random() * 40,

            tx: portrait.x + u * w,
            ty: portrait.y + v * h,

            x: 0,
            y: 0,

            intensity,

            radius:
                CONFIG.particleSize *
                (0.45 + intensity * 0.55),

             delay: Math.random() * 0.08,
            phase: Math.random() * Math.PI * 2
        });
    }

    createConnections();
}

// SELECTIVE NEAREST-NEIGHBOUR CONNECTIONS

function createConnections() {

    const range = Math.max(
        3, portrait.w / 90
    );

    const grid = new Map();

    drones.forEach((d, i) => {

        const gx = Math.floor(d.tx / range);
        const gy = Math.floor(d.ty / range);

        const key = `${gx},${gy}`;

        if (!grid.has(key)) {
            grid.set(key, []);
        }

        grid.get(key).push(i);
    });

    const used = new Set();
    const degree = new Uint8Array(drones.length);

    drones.forEach((d, i) => {

        if (d.intensity < 0.18) return;

        const gx = Math.floor(d.tx / range);
        const gy = Math.floor(d.ty / range);

        const candidates = [];

        for (let a = -1; a <= 1; a++) {
            for (let b = -1; b <= 1; b++) {

                const nearby = grid.get(
                    `${gx + a},${gy + b}`
                ) || [];

                for (const j of nearby) {

                    if (i === j) continue;

                    const n = drones[j];

                    if (n.intensity < 0.18) continue;

                    const distance = Math.hypot(
                        d.tx - n.tx,
                        d.ty - n.ty
                    );

                    const difference = Math.abs(
                        d.intensity - n.intensity
                    );

                    if (
                        distance > range * 0.3 &&
                        distance < range &&
                        difference < 0.25
                    ) {
                        candidates.push({
                            j,
                            distance
                        });
                    }
                }
            }
        }

        candidates.sort(
            (a, b) => a.distance - b.distance
        );

        for (const candidate of candidates) {

            if (degree[i] >= 2) break;

            const j = candidate.j;

            if (degree[j] >= 2) continue;

            const key =
                `${Math.min(i, j)},${Math.max(i, j)}`;

            if (used.has(key)) continue;

            used.add(key);

            connections.push([i, j]);

            degree[i]++;
            degree[j]++;
        }
    });
}

// SMOOTH ANIMATION

function ease(t) {
    return 1 - Math.pow(1 - t, 2);
}

function animate(time) {

    if (startTime === null) {
        startTime = time;
    }

    const elapsed = time - startTime;

    const progress = Math.min(
        1, elapsed / CONFIG.formationTime
    );

    ctx.globalAlpha = 1;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, H);

    // Subtle portrait layer for facial details

   const fade = Math.max(
    0, (progress - 0.65) / 0.35
    );

    ctx.globalAlpha = CONFIG.photoOpacity * fade;

    ctx.drawImage(
        portraitLayer,
        portrait.x,
        portrait.y,
        portrait.w,
        portrait.h
    );

    ctx.globalAlpha = 1;

    // Calculate drone positions

    for (const d of drones) {

        const local = Math.max(
            0,
            Math.min(
                1,
                (progress - d.delay) /
                (1 - d.delay)
            )
        );

        const p = ease(local);

        const drift =
            Math.sin(p * Math.PI) * 15;

        d.x =
            d.sx + (d.tx - d.sx) * p +
            Math.sin(d.phase + p * 6) * drift;

        d.y =
            d.sy + (d.ty - d.sy) * p;
    }

    // Connect nearby drones

    const lineFade = Math.max(
        0, (progress - 0.35) / 0.65
    );

    if (lineFade > 0) {

        ctx.strokeStyle = "#c8e5ff";
        ctx.lineWidth = CONFIG.lineWidth;

        for (const [i, j] of connections) {

            const a = drones[i];
            const b = drones[j];

            const pulse =
                0.85 +
                Math.sin(time * 0.002 + a.phase)
                * 0.15;

            ctx.globalAlpha =
                CONFIG.lineOpacity *
                Math.min(a.intensity, b.intensity) *
                lineFade *
                pulse;

            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
        }
    }

    // Draw sharp individual drone lights

    ctx.fillStyle = "#e1efff";

    for (const d of drones) {

        const twinkle =
            0.94 +
            Math.sin(time * 0.003 + d.phase)
            * 0.06;

        ctx.globalAlpha = Math.min(0.65, d.intensity * twinkle);

        ctx.beginPath();

        ctx.arc(
            d.x,
            d.y,
            d.radius,
            0,
            Math.PI * 2
        );

        ctx.fill();
    }

    ctx.globalAlpha = 1;

    if (progress < 0.35) {
        status.textContent = "DRONES TAKING OFF...";
    } else if (progress < 0.75) {
        status.textContent = "FORMING PORTRAIT...";
    } else if (progress < 1) {
        status.textContent = "CONNECTING DRONES...";
    } else {
        status.textContent = "";
        replay.hidden = false;
    }

    animationID = requestAnimationFrame(animate);
}

// START AND REPLAY

function startShow() {

    cancelAnimationFrame(animationID);

    replay.hidden = true;
    startTime = null;

    animationID = requestAnimationFrame(animate);
}

replay.addEventListener("click", () => {
    createFormation();
    startShow();
});
