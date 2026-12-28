/*
  NÓS, EM NÚMEROS
  ---------------------------------------------------------------
  Como funciona:
  1. A foto é desenhada num canvas escondido bem pequeno.
  2. Cada pixel claro o bastante vira uma partícula: a posição
     do pixel é o destino, e o brilho define tamanho/opacidade
     do dígito.
  3. As partículas nascem espalhadas girando e uma "mola" puxa
     cada uma pro destino -> o retrato se forma.
  4. Ao trocar de foto, os mesmos dígitos explodem num giro
     curto e voam pros destinos da foto nova (morph).
  5. Mouse/dedo repele as partículas; quando sai, a mola
     monta tudo de novo.

  Para trocar as fotos da sequência, edite a lista FOTOS abaixo
  (os arquivos ficam em assets/img/fotos/).
*/

const FOTOS = [
    { src: "../assets/img/fotos/casa.jpeg",       legenda: "Esse eu guardo comigo ❤️" },
    { src: "../assets/img/fotos/vinho.jpeg",      legenda: "Nosso primeiro lance ❤️" },
    { src: "../assets/img/fotos/maconha.jpeg",    legenda: "Como tudo começou ❤️" },
    { src: "../assets/img/fotos/adimirando.jpeg", legenda: "Você estava linda" },
    { src: "../assets/img/fotos/especial.jpeg",   legenda: "Aquela madrugada" },
    { src: "../assets/img/fotos/madrugada.jpeg",  legenda: "Nossos jogos" },
    { src: "../assets/img/fotos/shopping.jpeg",   legenda: "Eu só queria te ver" },
    { src: "../assets/img/fotos/mc.jpeg",         legenda: "Stop no guardanapo" },
    { src: "../assets/img/fotos/nos.jpeg",        legenda: "Batatinha e biquinho" },
    { src: "../assets/img/fotos/nuggets.jpeg",    legenda: "O nugget testemunha" },
    { src: "../assets/img/fotos/elevador.jpeg",   legenda: "Selfie no elevador" },
];

const ASCII = " .:-=+*#%@";
const canvas = document.getElementById("palco-canvas");
const ctx = canvas.getContext("2d");
const $ = (id) => document.getElementById(id);
const movimentoReduzido = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

let indice = 0;
let imagemAtual = null;
let particulas = [];
let largura = 0;
let altura = 0;
let comecouEm = performance.now();
let trocaToken = 0;
let autoplayTimer = null;
const ponteiro = { x: -9999, y: -9999 };
const cacheImagens = new Map();

if (movimentoReduzido) $("zoom").checked = false;

/* ---------- carregamento das fotos ---------- */

function carregarFoto(src) {
    if (!cacheImagens.has(src)) {
        cacheImagens.set(src, new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = src;
        }));
    }
    return cacheImagens.get(src);
}

/* ---------- amostragem: foto -> destinos ---------- */

function destinosDaFoto(img) {
    const contraste = Number($("contraste").value) / 100;
    const corte = Number($("corte").value) / 100;
    const margem = 20;

    // Encaixa a foto no palco mantendo a proporção (contain)
    const areaW = largura - margem * 2;
    const areaH = altura - margem * 2;
    const escala = Math.min(areaW / img.naturalWidth, areaH / img.naturalHeight);
    const desenhoW = img.naturalWidth * escala;
    const desenhoH = img.naturalHeight * escala;

    // Densidade com teto de partículas: foto em pé gera linhas demais
    // e travaria o celular, então a grade encolhe pra caber no teto.
    const tetoParticulas = 9000;
    const colunas = Math.max(40, Math.min(
        Number($("densidade").value),
        Math.floor(Math.sqrt(tetoParticulas * desenhoW / desenhoH)),
    ));
    const linhas = Math.max(10, Math.round(colunas * desenhoH / desenhoW));
    const passoX = desenhoW / colunas;
    const passoY = desenhoH / linhas;
    const inicioX = (largura - desenhoW) / 2;
    const inicioY = (altura - desenhoH) / 2;

    const amostra = document.createElement("canvas");
    amostra.width = colunas;
    amostra.height = linhas;
    const actx = amostra.getContext("2d", { willReadFrequently: true });
    actx.drawImage(img, 0, 0, colunas, linhas);
    const px = actx.getImageData(0, 0, colunas, linhas).data;

    const destinos = [];
    for (let y = 0; y < linhas; y++) {
        for (let x = 0; x < colunas; x++) {
            const i = (y * colunas + x) * 4;
            const r = px[i], g = px[i + 1], b = px[i + 2];
            let brilho = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
            brilho = Math.min(1, Math.max(0, (brilho - 0.5) * contraste + 0.5));
            brilho = Math.pow(brilho, 0.85);
            if (brilho < corte) continue;
            destinos.push({
                tx: inicioX + (x + 0.5) * passoX,
                ty: inicioY + (y + 0.5) * passoY,
                brilho, r, g, b,
                passo: Math.min(passoX, passoY),
            });
        }
    }
    // Ordena por brilho: ao reaproveitar partículas no morph,
    // dígito claro vai pra destino claro (transição mais suave)
    destinos.sort((a, b) => b.brilho - a.brilho);
    return destinos;
}

/* ---------- construção / morph ---------- */

// modo: "entrada" (nasce girando) | "morph" (voa da foto atual)
//       "replay"  (espalha e remonta) | "resize" (só reposiciona)
function construir(modo) {
    if (!imagemAtual || !largura) return;
    const destinos = destinosDaFoto(imagemAtual);
    const antigas = particulas
        .filter((p) => p.vidaAlvo > 0)
        .sort((a, b) => b.brilho - a.brilho);
    const novas = [];
    const giro = movimentoReduzido ? 0.25 : 1;

    destinos.forEach((destino, n) => {
        const antiga = modo === "entrada" ? null : antigas[n];
        let p;
        if (antiga) {
            p = antiga;
        } else {
            // Partícula nova: nasce num anel ao redor do centro
            const angulo = Math.random() * Math.PI * 2;
            const raio = Math.max(largura, altura) * (0.25 + Math.random() * 0.45);
            p = {
                x: largura / 2 + Math.cos(angulo) * raio,
                y: altura / 2 + Math.sin(angulo) * raio,
                vx: 0, vy: 0,
                brilho: destino.brilho,
                r: destino.r, g: destino.g, b: destino.b,
                digito: String(Math.floor(Math.random() * 10)),
                vida: 0,
            };
        }

        if (modo === "replay") {
            const angulo = Math.random() * Math.PI * 2;
            const raio = Math.max(largura, altura) * (0.3 + Math.random() * 0.4);
            p.x = largura / 2 + Math.cos(angulo) * raio;
            p.y = altura / 2 + Math.sin(angulo) * raio;
            p.vx = 0; p.vy = 0;
        } else if (modo === "morph" && antiga) {
            // Explosão curta: giro tangencial + empurrão pra fora
            const dx = p.x - largura / 2;
            const dy = p.y - altura / 2;
            const dist = Math.hypot(dx, dy) || 1;
            const forca = (1.2 + Math.random() * 2.2) * giro;
            p.vx += (-dy / dist) * forca + (dx / dist) * forca * 0.45;
            p.vy += (dx / dist) * forca + (dy / dist) * forca * 0.45;
        }

        Object.assign(p, destino, { vidaAlvo: 1 });
        novas.push(p);
    });

    // Partículas que sobraram desvanecem voando pra fora
    if (modo === "morph" || modo === "resize") {
        antigas.slice(destinos.length).forEach((p) => {
            p.vidaAlvo = 0;
            p.tx = p.x + (p.x - largura / 2) * 0.6;
            p.ty = p.y + (p.y - altura / 2) * 0.6;
            novas.push(p);
        });
    }

    particulas = novas;
    comecouEm = performance.now();
}

/* ---------- desenho ---------- */

function desenhar(agora) {
    const t = (agora - comecouEm) / 1000;
    ctx.clearRect(0, 0, largura, altura);

    // Zoom lento depois que o retrato se forma
    let zoom = 1;
    if ($("zoom").checked && !movimentoReduzido) {
        const p = Math.min(1, Math.max(0, (t - 2.8) / 6));
        zoom = 1 + 0.18 * (p * p * (3 - 2 * p)); // smoothstep
    }
    ctx.save();
    ctx.translate(largura / 2, altura / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-largura / 2, -altura / 2);

    const modo = $("modo").value;
    const corOriginal = $("cor-original").checked;
    const redemoinho = Math.exp(-t / 1.5) * 0.5 * (movimentoReduzido ? 0.25 : 1);
    const mx = largura / 2 + (ponteiro.x - largura / 2) / zoom;
    const my = altura / 2 + (ponteiro.y - altura / 2) / zoom;

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    particulas = particulas.filter((p) => p.vida > 0.01 || p.vidaAlvo > 0);

    for (const p of particulas) {
        // Mola pro destino + redemoinho no começo
        p.vx += (p.tx - p.x) * 0.045;
        p.vy += (p.ty - p.y) * 0.045;
        const dx = p.x - largura / 2;
        const dy = p.y - altura / 2;
        const dist = Math.hypot(dx, dy) || 1;
        p.vx += (-dy / dist) * redemoinho;
        p.vy += (dx / dist) * redemoinho;

        // Repulsão do mouse/dedo
        const pdx = p.x - mx;
        const pdy = p.y - my;
        const pd = Math.hypot(pdx, pdy);
        if (pd < 90 && pd > 0.01) {
            const forca = ((90 - pd) / 90) * 2.4;
            p.vx += (pdx / pd) * forca;
            p.vy += (pdy / pd) * forca;
        }

        p.vx *= 0.86;
        p.vy *= 0.86;
        p.x += p.vx;
        p.y += p.vy;
        p.vida += (p.vidaAlvo - p.vida) * 0.08;

        if (modo === "numeros" && Math.random() < 0.004) {
            p.digito = String(Math.floor(Math.random() * 10));
        }

        const alfa = (0.16 + p.brilho * 0.84) * p.vida;
        if (corOriginal) {
            ctx.fillStyle = `rgba(${p.r},${p.g},${p.b},${alfa})`;
        } else {
            // Do lilás (escuro) ao branco rosado (claro), na paleta do site
            const r = Math.round(207 + (255 - 207) * p.brilho);
            const g = Math.round(160 + (240 - 160) * p.brilho);
            const b = Math.round(247 + (246 - 247) * p.brilho);
            ctx.fillStyle = `rgba(${r},${g},${b},${alfa})`;
        }

        if (modo === "pontos") {
            ctx.beginPath();
            ctx.arc(p.x, p.y, Math.max(0.6, p.passo * (0.14 + p.brilho * 0.34)), 0, Math.PI * 2);
            ctx.fill();
        } else {
            const glifo = modo === "ascii"
                ? ASCII[Math.min(ASCII.length - 1, Math.floor(p.brilho * ASCII.length))]
                : p.digito;
            ctx.font = `600 ${Math.max(5, p.passo * (0.75 + p.brilho * 0.85))}px ui-monospace, Menlo, Consolas, monospace`;
            ctx.fillText(glifo, p.x, p.y);
        }
    }

    ctx.restore();
    requestAnimationFrame(desenhar);
}

/* ---------- navegação entre fotos ---------- */

function atualizarInterface() {
    $("legenda").textContent = FOTOS[indice].legenda;
    $("contador").textContent = `Foto ${indice + 1} de ${FOTOS.length}`;
    [...$("pontos").children].forEach((ponto, n) => {
        ponto.setAttribute("aria-selected", String(n === indice));
    });
}

async function irPara(novoIndice, modo = "morph") {
    indice = (novoIndice + FOTOS.length) % FOTOS.length;
    const token = ++trocaToken;
    atualizarInterface();
    try {
        const img = await carregarFoto(FOTOS[indice].src);
        if (token !== trocaToken) return; // outra troca chegou antes
        imagemAtual = img;
        construir(modo);
        // Pré-carrega a próxima pra troca ser instantânea
        carregarFoto(FOTOS[(indice + 1) % FOTOS.length].src).catch(() => {});
    } catch {
        $("legenda").textContent = "Não consegui carregar essa foto 😢";
    }
}

function reiniciarAutoplay() {
    clearInterval(autoplayTimer);
    autoplayTimer = null;
    if ($("autoplay").checked) {
        autoplayTimer = setInterval(() => {
            if (!document.hidden) irPara(indice + 1);
        }, 5500);
    }
}

FOTOS.forEach((foto, n) => {
    const ponto = document.createElement("button");
    ponto.type = "button";
    ponto.setAttribute("role", "tab");
    ponto.setAttribute("aria-label", `Foto ${n + 1}: ${foto.legenda}`);
    ponto.addEventListener("click", () => { irPara(n); reiniciarAutoplay(); });
    $("pontos").appendChild(ponto);
});

$("proxima").addEventListener("click", () => { irPara(indice + 1); reiniciarAutoplay(); });
$("anterior").addEventListener("click", () => { irPara(indice - 1); reiniciarAutoplay(); });
$("replay").addEventListener("click", () => construir("replay"));
$("autoplay").addEventListener("change", reiniciarAutoplay);

document.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight") { irPara(indice + 1); reiniciarAutoplay(); }
    if (e.key === "ArrowLeft") { irPara(indice - 1); reiniciarAutoplay(); }
});

/* ---------- ponteiro: repulsão + swipe ---------- */

let toqueInicio = null;

function posicaoNoCanvas(e) {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
}

canvas.addEventListener("pointermove", (e) => {
    const pos = posicaoNoCanvas(e);
    ponteiro.x = pos.x;
    ponteiro.y = pos.y;
});
canvas.addEventListener("pointerdown", (e) => {
    toqueInicio = { x: e.clientX, y: e.clientY };
    const pos = posicaoNoCanvas(e);
    ponteiro.x = pos.x;
    ponteiro.y = pos.y;
});
canvas.addEventListener("pointerup", (e) => {
    ponteiro.x = ponteiro.y = -9999;
    if (!toqueInicio) return;
    const dx = e.clientX - toqueInicio.x;
    const dy = e.clientY - toqueInicio.y;
    toqueInicio = null;
    if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        irPara(indice + (dx < 0 ? 1 : -1));
        reiniciarAutoplay();
    }
});
canvas.addEventListener("pointerleave", () => { ponteiro.x = ponteiro.y = -9999; });
canvas.addEventListener("pointercancel", () => {
    ponteiro.x = ponteiro.y = -9999;
    toqueInicio = null;
});

/* ---------- ajustes e tamanho ---------- */

let ajusteTimer = null;
["densidade", "contraste", "corte"].forEach((id) => {
    $(id).addEventListener("input", () => {
        clearTimeout(ajusteTimer);
        ajusteTimer = setTimeout(() => construir("resize"), 140);
    });
});

function redimensionar() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    largura = canvas.clientWidth;
    altura = canvas.clientHeight;
    canvas.width = Math.round(largura * dpr);
    canvas.height = Math.round(altura * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (imagemAtual) construir("resize");
}

let resizeTimer = null;
window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(redimensionar, 140);
});

/* ---------- início ---------- */

redimensionar();
atualizarInterface();
irPara(0, "entrada");
requestAnimationFrame(desenhar);
