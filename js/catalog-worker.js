/**
 * CATALOG WEB WORKER - VECTEC
 * Procesa la carga de particiones JSON, búsquedas semánticas con scoring,
 * filtros de departamento, presupuesto y ordenamiento FUERA DEL HILO PRINCIPAL.
 * 
 * Resuelve rutas absolutas automáticamente según self.location para soportar
 * subcarpetas en GitHub Pages (ej. /VECTEC/).
 */

let manifest = null;
const departmentCache = new Map(); // deptId -> Array of products
let allLoadedProducts = [];
let isAllLoaded = false;
let isLoadingAll = false;
let defaultBaseUrl = '';

// OBTENER RUTA BASE ABSOLUTA DESDE self.location
function getWorkerBaseUrl() {
    try {
        if (typeof self !== 'undefined' && self.location && self.location.href) {
            const href = self.location.href;
            const jsIdx = href.lastIndexOf('/js/');
            if (jsIdx !== -1) {
                return href.substring(0, jsIdx);
            }
            return href.substring(0, href.lastIndexOf('/'));
        }
    } catch(e) {}
    return '';
}

const WORKER_BASE_URL = getWorkerBaseUrl();

function resolveAssetUrl(relPath, explicitBaseUrl = '') {
    const base = (explicitBaseUrl || WORKER_BASE_URL || '').replace(/\/+$/, '');
    const cleanRel = String(relPath || '').replace(/^\/+/, '');
    return base ? `${base}/${cleanRel}` : cleanRel;
}

// DICCIONARIO DE SINÓNIMOS Y HERRAMIENTAS DE TEXTO
const SYNONYM_DICTIONARY = {
    "ram": ["ram", "ddr5", "ddr4", "ddr3", "dimm", "sodimm", "udimm", "memorias_ram_pc", "memorias_ram_laptop", "memorias_ram_servidor"],
    "memoria": ["memoria", "memorias", "ram", "usb", "microsd", "sd", "dimm", "sodimm"],
    "memorias": ["memoria", "memorias", "ram", "usb", "microsd", "sd", "dimm", "sodimm"],
    "usb": ["usb", "memorias_usb_pendrives", "pendrive", "flash", "tipo c"],
    "pendrive": ["pendrive", "usb", "memorias_usb_pendrives", "flash"],
    "disco": ["disco duro", "disco", "ssd", "nvme", "disco solido", "hdd", "discos_duros"],
    "discos": ["disco duro", "disco", "ssd", "nvme", "disco solido", "hdd", "discos_duros"],
    "solido": ["ssd", "nvme", "disco solido", "m.2", "ssds_m2_nvme"],
    "ssd": ["ssd", "nvme", "disco solido", "m.2", "ssds_m2_nvme"],
    "fuente": ["fuente de poder", "fuente", "power supply", "fuente atx", "psu", "fuentes_energia"],
    "fuentes": ["fuente de poder", "fuente", "power supply", "fuente atx", "psu", "fuentes_energia"],
    "poder": ["poder", "fuentes_energia", "fuente de poder", "psu", "watts", "80 plus"],
    "gabinete": ["gabinete", "chasis", "case gamer", "media torre", "mini torre", "pecera", "aquarium", "gabinetes"],
    "gabinetes": ["gabinete", "chasis", "case gamer", "gabinetes"],
    "pecera": ["pecera", "aquarium", "cristal templado", "panoramico", "panorámico", "dual chamber"],
    "procesador": ["procesador", "cpu", "ryzen", "core i", "core ultra", "intel core", "amd ryzen", "procesadores"],
    "procesadores": ["procesador", "cpu", "ryzen", "core i", "core ultra", "procesadores"],
    "cpu": ["procesador", "cpu", "ryzen", "core i", "core ultra", "procesadores"],
    "grafica": ["tarjeta de video", "tarjeta grafica", "gpu", "geforce rtx", "radeon rx", "tarjetas_video"],
    "gpu": ["tarjeta de video", "gpu", "rtx", "gtx", "radeon rx", "tarjetas_video"],
    "tarjeta": ["tarjeta", "tarjetas", "motherboard", "madre", "video", "gpu", "microsd"],
    "tarjetas": ["tarjeta", "tarjetas", "motherboard", "madre", "video", "gpu", "microsd"],
    "madre": ["tarjeta madre", "madre", "motherboard", "placa madre", "tarjetas_madre"],
    "madres": ["tarjeta madre", "madre", "motherboard", "placa madre", "tarjetas_madre"],
    "motherboard": ["tarjeta madre", "motherboard", "placa madre", "tarjetas_madre"],
    "cable": ["cable", "cables", "cables_adaptadores", "hdmi", "displayport", "utp", "patch cord", "corriente", "adaptador"],
    "cables": ["cable", "cables", "cables_adaptadores", "hdmi", "displayport", "utp", "patch cord", "corriente", "adaptador"],
    "servidor": ["servidor", "servidores", "servidores_enterprise", "rack", "torre", "xeon", "poweredge", "proliant"],
    "servidores": ["servidor", "servidores", "servidores_enterprise", "rack", "torre", "xeon", "poweredge", "proliant"],
    "teclado": ["teclado", "keyboard", "teclados"],
    "teclados": ["teclado", "keyboard", "teclados"],
    "mouse": ["mouse", "raton", "ratón", "ratones_mouse"],
    "raton": ["mouse", "raton", "ratón", "ratones_mouse"],
    "monitor": ["monitor", "pantalla", "pantalla gamer", "display", "monitores_pantallas"],
    "monitores": ["monitor", "pantalla", "pantalla gamer", "display", "monitores_pantallas"],
    "laptop": ["laptop", "notebook", "macbook", "portatil", "portátil", "laptops_portatiles"],
    "laptops": ["laptop", "notebook", "macbook", "portatil", "portátil", "laptops_portatiles"],
    "toner": ["toner", "tóner", "cartucho de toner", "drum", "toners_laser"],
    "toners": ["toner", "tóner", "cartucho de toner", "toners_laser"],
    "impresora": ["impresora", "multifuncional", "copiadora", "ecotank", "laserjet", "impresoras_multifuncionales"],
    "impresoras": ["impresora", "multifuncional", "copiadora", "impresoras_multifuncionales"],
    "ups": ["ups", "no_breaks_ups", "nobreak", "no-break", "respaldo"],
    "nobreak": ["ups", "no_breaks_ups", "nobreak", "no-break", "respaldo"],
    "regulador": ["regulador", "reguladores_voltaje", "supresor"],
    "camara": ["camara", "camaras", "cctv", "domo", "bala", "webcam", "camaras_seguridad_cctv", "webcams_videoconferencia"],
    "camaras": ["camara", "camaras", "cctv", "domo", "bala", "webcam", "camaras_seguridad_cctv", "webcams_videoconferencia"],
    "switch": ["switch", "switches", "switches_red", "ethernet", "poe"],
    "switches": ["switch", "switches", "switches_red", "ethernet", "poe"],
    "router": ["router", "routers", "wifi", "access point", "routers_access_points"],
    "bocina": ["bocina", "bocinas", "altavoz", "soundbar", "bocinas_sonido"],
    "audifono": ["audifono", "audifonos", "diadema", "headset", "diademas_headsets"],
    "diadema": ["diadema", "diademas", "audifono", "audifonos", "headset", "diademas_headsets"],
    "tablet": ["tablet", "tableta", "ipad", "galaxy tab", "tablets_ipads"],
    "tablets": ["tablet", "tableta", "ipad", "galaxy tab", "tablets_ipads"],
    "celular": ["celular", "smartphone", "telefono celular", "smartphones_celulares"],
    "celulares": ["celular", "smartphone", "telefono celular", "smartphones_celulares"]
};

function expandTokenVariants(t) {
    const out = new Set(SYNONYM_DICTIONARY[t] || []);
    out.add(t);
    if (t.endsWith('es') && t.length > 4) {
        const stemEs = t.slice(0, -2);
        out.add(stemEs);
        (SYNONYM_DICTIONARY[stemEs] || []).forEach(v => out.add(v));
    }
    if (t.endsWith('s') && t.length > 3) {
        const stemS = t.slice(0, -1);
        out.add(stemS);
        (SYNONYM_DICTIONARY[stemS] || []).forEach(v => out.add(v));
    }
    return Array.from(out);
}

const STOP_WORDS_SET = new Set([
    "el", "la", "los", "las", "un", "una", "unos", "unas",
    "de", "del", "al", "a", "en", "con", "para", "por",
    "que", "se", "es", "y", "e", "o", "u", "su", "sus"
]);

function stripAccents(text) {
    if (!text) return "";
    return String(text)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

function cleanSearchTokens(query) {
    const qClean = stripAccents(query).replace(/[^a-z0-9\s]/g, ' ');
    const rawWords = qClean.split(' ').filter(w => w.length > 0);
    const filtered = rawWords.filter(w => !STOP_WORDS_SET.has(w));
    return filtered.length > 0 ? filtered : rawWords;
}

function normalizeProduct(p) {
    if (!p) return null;
    const priceMxn = p.precio_mxn || p.p || p.precio || 0;
    const priceUsd = p.precio_usd || p.u || (priceMxn / 19.50);
    const orig = priceMxn;
    const may = priceMxn;
    const mayUsd = p.precio_mayoreo_usd || (may / 19.50);
    const sku = p.sku || p.s || p.clave || '';
    const cat = p.categoria_clasificada || p.c || 'accesorios_perifericos';
    const name = p.nombre || p.n || p.descripcion_completa || '';
    const desc = p.descripcion_completa || (typeof p.d === 'string' ? p.d : '') || p.d_desc || name;
    const marca = p.marca || p.m || 'VECTEC';
    const isAgotado = (p.agotado === true || p.a === 1 || p.d === 0 || p.disponible === false || parseInt(p.stk !== undefined ? p.stk : 1) <= 0 || p.est_com === 'bajo_pedido');
    const hasImg = (p.has_verified_image === true || p.i === 1 || Boolean(p.img));
    const subLabel = p.subgrupo_label || '';
    const cleanRawSku = String(sku).replace(/^[AB]-/, '');
    const imgs = (Array.isArray(p.k) && p.k.length > 0) 
        ? p.k 
        : (Array.isArray(p.imgs) && p.imgs.length > 0) 
            ? p.imgs 
            : (p.img ? [p.img] : [`assets/img/${cleanRawSku}.webp`]);
    const isVolumetric = (p.is_volumetric === true || p.v === 1);

    return {
        sku,
        cat,
        name,
        desc,
        marca,
        priceMxn,
        priceUsd,
        orig,
        may,
        mayUsd,
        isAgotado,
        hasImg,
        subLabel,
        imgs,
        isVolumetric
    };
}

// 1. CARGA DEL MANIFIESTO
async function loadManifest(baseUrl = '') {
    if (manifest) return manifest;
    try {
        const url = resolveAssetUrl('data/departments_manifest.json', baseUrl) + `?v=${Date.now()}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status} al solicitar ${url}`);
        manifest = await res.json();
        return manifest;
    } catch(e) {
        console.error("Worker loadManifest error:", e);
        return null;
    }
}

// 2. CARGA DE UN DEPARTAMENTO ESPECÍFICO
async function loadDepartment(deptId, baseUrl = '') {
    if (departmentCache.has(deptId)) {
        return departmentCache.get(deptId);
    }

    if (!manifest) await loadManifest(baseUrl);
    if (!manifest || !manifest.departments[deptId]) {
        // Fallback: intentar cargar directamente data/departments/{deptId}.json
        try {
            const fallbackUrl = resolveAssetUrl(`data/departments/${deptId}.json`, baseUrl) + '?v=20260904_chunk';
            const res = await fetch(fallbackUrl);
            if (res.ok) {
                const data = await res.json();
                if (Array.isArray(data)) {
                    departmentCache.set(deptId, data);
                    return data;
                }
            }
        } catch(e) {}
        return [];
    }

    const deptInfo = manifest.departments[deptId];
    if (!deptInfo) return [];
    const deptFiles = (Array.isArray(deptInfo.files) && deptInfo.files.length > 0)
        ? deptInfo.files
        : (Array.isArray(deptInfo.parts)
            ? deptInfo.parts.map(p => (typeof p === 'string' && p.includes('/')) ? p : `data/departments/${p}`)
            : []);
    const deptProducts = [];

    try {
        for (const relPath of deptFiles) {
            const url = resolveAssetUrl(relPath, baseUrl) + '?v=20261229_fix';
            const res = await fetch(url);
            if (!res.ok) {
                console.error(`[Worker] Error HTTP ${res.status} al descargar partición: ${url}`);
                continue;
            }
            const chunkData = await res.json();
            if (Array.isArray(chunkData)) {
                deptProducts.push(...chunkData);
            }
        }
    } catch(e) {
        console.error(`Worker loadDepartment error for ${deptId}:`, e);
    }

    departmentCache.set(deptId, deptProducts);
    return deptProducts;
}

// 3. CARGA GLOBAL PROGRESIVA EN HILO SECUNDARIO
let masterSearchPool = [];
let masterSearchPromise = null;

async function loadMasterSearchPool(baseUrl = '') {
    if (masterSearchPool.length > 0) return masterSearchPool;
    if (masterSearchPromise) return masterSearchPromise;
    masterSearchPromise = (async () => {
        try {
            const url = resolveAssetUrl('data/inventario_maestro_buscador.json', baseUrl) + '?v=20261229_fix3';
            const res = await fetch(url);
            if (res.ok) {
                const data = await res.json();
                if (Array.isArray(data)) masterSearchPool = data;
            }
        } catch (e) {
            console.warn("Worker loadMasterSearchPool error:", e);
        }
        return masterSearchPool;
    })();
    return masterSearchPromise;
}

async function loadAllDepartments(baseUrl = '') {
    if (isAllLoaded) return allLoadedProducts;
    if (isLoadingAll) {
        while (isLoadingAll) await new Promise(r => setTimeout(r, 40));
        return allLoadedProducts;
    }
    isLoadingAll = true;

    if (!manifest) await loadManifest(baseUrl);
    if (!manifest) {
        isLoadingAll = false;
        return [];
    }

    const deptIds = Object.keys(manifest.departments);
    const accumulated = [];
    const BATCH = 12;
    for (let i = 0; i < deptIds.length; i += BATCH) {
        const chunk = deptIds.slice(i, i + BATCH);
        const results = await Promise.all(chunk.map(dId => loadDepartment(dId, baseUrl)));
        for (const prods of results) accumulated.push(...prods);
    }

    allLoadedProducts = accumulated;
    isAllLoaded = true;
    isLoadingAll = false;

    // Notificar al hilo principal que el inventario global está 100% en memoria del Worker
    self.postMessage({
        action: 'ALL_LOADED',
        totalProducts: allLoadedProducts.length,
        departmentsCount: deptIds.length
    });

    return allLoadedProducts;
}

// 4. ALGORITMO DE BÚSQUEDA Y SCORING OFF-MAIN-THREAD
function executeScoredSearch(query, pool) {
    const rawQuery = (query || '').trim();
    if (!rawQuery) return pool;

    const tokens = cleanSearchTokens(rawQuery);
    if (!tokens || tokens.length === 0) return pool;

    const scoredResults = [];

    for (let i = 0; i < pool.length; i++) {
        const p = pool[i];
        const item = normalizeProduct(p);
        const skuNorm = stripAccents(item.sku);
        const nameNorm = stripAccents(item.name);
        const catNorm = stripAccents(item.cat);
        const brandNorm = stripAccents(item.marca);
        const descNorm = stripAccents(item.desc);

        let matchAll = true;
        let score = 0;

        for (let j = 0; j < tokens.length; j++) {
            const t = tokens[j];
            const syns = expandTokenVariants(t);
            let tokenFound = false;

            for (let k = 0; k < syns.length; k++) {
                const s = syns[k];
                if (s === skuNorm) {
                    score += 2500;
                    tokenFound = true;
                    break;
                } else if (skuNorm.startsWith(s)) {
                    score += 1000;
                    tokenFound = true;
                    break;
                } else if (nameNorm.startsWith(s)) {
                    score += 1200;
                    tokenFound = true;
                    break;
                } else if (nameNorm.includes(' ' + s + ' ') || nameNorm.startsWith(s + ' ') || nameNorm.endsWith(' ' + s)) {
                    score += 700;
                    tokenFound = true;
                    break;
                } else if (nameNorm.includes(s)) {
                    score += 350;
                    tokenFound = true;
                    break;
                } else if (catNorm.includes(s)) {
                    score += 250;
                    tokenFound = true;
                    break;
                } else if (brandNorm.includes(s)) {
                    score += 180;
                    tokenFound = true;
                    break;
                } else if (descNorm.includes(s)) {
                    score += 60;
                    tokenFound = true;
                    break;
                }
            }

            if (!tokenFound) {
                matchAll = false;
                break;
            }
        }

        if (matchAll) {
            if (/(servidor|rack|1u|2u|3u|4u|42 u|42u|gabinete de piso|industrial)/.test(nameNorm + ' ' + descNorm)) {
                score -= 8000;
            }

            if (!item.isAgotado) score += 2000;
            if (item.hasImg) score += 1500;

            if (tokens.some(t => ['gabinete', 'pecera', 'aquarium'].includes(t))) {
                if (catNorm === 'gabinetes') score += 10000;
                if (nameNorm.includes('pecera') || nameNorm.includes('panorak') || nameNorm.includes('aquarium')) score += 12000;
                if (nameNorm.includes('cristal') || nameNorm.includes('panoramico')) score += 6000;
            }

            if (tokens.some(t => ['toner', 'tóner', 'toners'].includes(t))) {
                if (catNorm === 'toners_laser') score += 12000;
                if (catNorm === 'impresoras_multifuncionales') score -= 5000;
            }

            if (tokens.some(t => ['impresora', 'impresoras', 'multifuncional'].includes(t))) {
                if (catNorm === 'impresoras_multifuncionales') score += 12000;
                if (catNorm === 'toners_laser') score -= 8000;
            }

            if (tokens.some(t => ['laptop', 'laptops', 'notebook'].includes(t))) {
                if (catNorm === 'laptops_portatiles') score += 15000;
            }

            if (tokens.some(t => ['mini pc', 'minipc', 'nuc'].includes(t))) {
                if (catNorm === 'mini_pcs_nuc') score += 15000;
            }

            scoredResults.push({ score, product: p });
        }
    }

    scoredResults.sort((a, b) => b.score - a.score);
    return scoredResults.map(r => r.product);
}

// 5. MANEJADOR PRINCIPAL DE MENSAJES (IPC WORKER <-> MAIN THREAD)
self.onmessage = async function(e) {
    const { id, action, payload = {} } = e.data || {};
    const baseUrl = payload.baseUrl || '';

    try {
        switch(action) {
            case 'INIT': {
                if (baseUrl) defaultBaseUrl = baseUrl;
                await loadManifest(baseUrl);
                // El manifiesto está listo en memoria. Las 67 particiones se cargan bajo demanda (on-demand)
                // para no sobrecargar el móvil ni agotar el ancho de banda en segundo plano.
                self.postMessage({
                    id,
                    action,
                    success: true,
                    data: { manifestReady: !!manifest, totalDepts: manifest ? manifest.departmentsCount : 0 }
                });
                break;
            }

            case 'PREDICTIVE_SEARCH': {
                const { query, limit = 6 } = payload;
                const effectiveBaseUrl = payload.baseUrl || defaultBaseUrl || baseUrl || '';
                let pool = allLoadedProducts;
                if (pool.length === 0) {
                    for (const cached of departmentCache.values()) {
                        pool.push(...cached);
                    }
                }
                if (pool.length === 0) {
                    if (!manifest) await loadManifest(effectiveBaseUrl);
                    const cleanTokens = cleanSearchTokens(query);
                    const deptCandidates = new Set();
                    const DEPT_KEYWORD_MAP = {
                        "ryzen": "procesadores",
                        "intel": "procesadores",
                        "core": "procesadores",
                        "cpu": "procesadores",
                        "procesador": "procesadores",
                        "procesadores": "procesadores",
                        "7700": "procesadores",
                        "rtx": "tarjetas_video",
                        "gtx": "tarjetas_video",
                        "radeon": "tarjetas_video",
                        "gpu": "tarjetas_video",
                        "grafica": "tarjetas_video",
                        "madre": "tarjetas_madre",
                        "motherboard": "tarjetas_madre",
                        "ram": "memorias_ram_pc",
                        "dimm": "memorias_ram_pc",
                        "ddr4": "memorias_ram_pc",
                        "ddr5": "memorias_ram_pc",
                        "gabinete": "gabinetes",
                        "chasis": "gabinetes",
                        "fuente": "fuentes_energia",
                        "fuentes": "fuentes_energia",
                        "laptop": "laptops_portatiles",
                        "laptops": "laptops_portatiles",
                        "monitor": "monitores_pantallas",
                        "monitores": "monitores_pantallas",
                        "mouse": "ratones_mouse",
                        "raton": "ratones_mouse",
                        "teclado": "teclados",
                        "teclados": "teclados",
                        "ssd": "ssds_m2_nvme",
                        "m2": "ssds_m2_nvme",
                        "nvme": "ssds_m2_nvme",
                        "disco": "discos_duros_hdd_internos",
                        "enfriamiento": "enfriamiento",
                        "disipador": "enfriamiento"
                    };

                    for (const tok of cleanTokens) {
                        if (DEPT_KEYWORD_MAP[tok]) deptCandidates.add(DEPT_KEYWORD_MAP[tok]);
                        if (manifest && manifest.departments) {
                            for (const deptId of Object.keys(manifest.departments)) {
                                if (deptId.includes(tok) || stripAccents(manifest.departments[deptId].name).includes(tok)) {
                                    deptCandidates.add(deptId);
                                }
                            }
                        }
                    }
                    if (deptCandidates.size === 0) {
                        ['procesadores', 'tarjetas_video', 'gabinetes', 'memorias_ram_pc', 'tarjetas_madre'].forEach(d => deptCandidates.add(d));
                    }
                    for (const deptId of deptCandidates) {
                        const depts = await loadDepartment(deptId, effectiveBaseUrl);
                        pool.push(...depts);
                    }
                }
                const matches = executeScoredSearch(query, pool);
                const topSlice = matches.slice(0, limit).map(p => normalizeProduct(p));
                self.postMessage({
                    id,
                    action,
                    success: true,
                    data: { matches: topSlice, totalMatches: matches.length, query }
                });
                break;
            }

            case 'FILTER_DEPT':
            case 'QUERY_CATALOG': {
                const {
                    query = '',
                    category = payload.deptId || 'Todas',
                    deptId,
                    chip = 'Todos',
                    minPrice = 0,
                    maxPrice = Infinity,
                    sort = 'destacados',
                    page = 1,
                    pageSize = 24
                } = payload;

                const targetDept = deptId || category || 'Todas';
                const effectiveBaseUrl = baseUrl || defaultBaseUrl || '';
                let pool = [];

                if (targetDept !== 'Todas') {
                    pool = await loadDepartment(targetDept, effectiveBaseUrl);
                } else {
                    if (isAllLoaded && allLoadedProducts.length > 0) {
                        pool = allLoadedProducts;
                    } else {
                        if (!manifest) await loadManifest(effectiveBaseUrl);
                        if (query && query.trim() !== '') {
                            const tokens = cleanSearchTokens(query);
                            const matchedDepts = new Set();
                            if (manifest && manifest.departments) {
                                for (const tok of tokens) {
                                    for (const variant of expandTokenVariants(tok)) {
                                        for (const dId of Object.keys(manifest.departments)) {
                                            const dName = stripAccents(manifest.departments[dId].name || '');
                                            if (dId.includes(variant) || variant === dId || dName.includes(variant)) {
                                                matchedDepts.add(dId);
                                            }
                                        }
                                    }
                                }
                            }
                            if (matchedDepts.size > 0 && matchedDepts.size <= 4) {
                                const deptBatches = await Promise.all(Array.from(matchedDepts).map(dId => loadDepartment(dId, effectiveBaseUrl)));
                                for (const arr of deptBatches) pool.push(...arr);
                            }
                        }
                        if (pool.length === 0) {
                            pool = await loadMasterSearchPool(effectiveBaseUrl);
                        }
                        if (pool.length === 0) {
                            pool = await loadAllDepartments(effectiveBaseUrl);
                        }
                    }
                }

                // 1. Filtro de búsqueda
                let filtered = query ? executeScoredSearch(query, pool) : [...pool];

                // 2. Filtro de Subchip
                if (chip && chip !== 'Todos') {
                    filtered = filtered.filter(p => {
                        const sub = (p.subgrupo_label || '');
                        const marca = (p.marca || p.m || '');
                        return sub.toLowerCase() === chip.toLowerCase() || marca.toLowerCase() === chip.toLowerCase();
                    });
                }

                // 3. Filtro de Presupuesto
                if (minPrice > 0 || maxPrice < Infinity) {
                    filtered = filtered.filter(p => {
                        const price = p.precio_mxn || p.p || p.precio || 0;
                        return price >= minPrice && price <= maxPrice;
                    });
                }

                // 4. Ordenamiento
                if (sort === 'precio_asc') {
                    filtered.sort((a, b) => (a.precio_mxn || a.p || 0) - (b.precio_mxn || b.p || 0));
                } else if (sort === 'precio_desc') {
                    filtered.sort((a, b) => (b.precio_mxn || b.p || 0) - (a.precio_mxn || a.p || 0));
                } else if (sort === 'alfabetico') {
                    filtered.sort((a, b) => (a.nombre || a.n || '').localeCompare(b.nombre || b.n || ''));
                }

                // 5. Paginación
                const totalCount = filtered.length;
                const totalPages = Math.ceil(totalCount / pageSize) || 1;
                const safePage = Math.max(1, Math.min(page, totalPages));
                const startIdx = (safePage - 1) * pageSize;
                const pageItems = filtered.slice(startIdx, startIdx + pageSize).map(p => normalizeProduct(p));

                // Extraer subchips y subcategorías disponibles para el departamento con conteos
                let subcategories = [];
                let availableSubs = [];
                if (targetDept !== 'Todas') {
                    const subCountMap = new Map();
                    for (let i = 0; i < pool.length; i++) {
                        const p = pool[i];
                        const subName = (p.subgrupo_label || p.subcategoria || '').trim();
                        if (subName) {
                            subCountMap.set(subName, (subCountMap.get(subName) || 0) + 1);
                        }
                    }
                    subcategories = Array.from(subCountMap.entries())
                        .map(([name, count]) => ({ name, count }))
                        .sort((a, b) => b.count - a.count);
                    availableSubs = subcategories.map(s => s.name);
                }

                self.postMessage({
                    id,
                    action,
                    success: true,
                    data: {
                        items: pageItems,
                        totalCount,
                        totalPages,
                        currentPage: safePage,
                        availableSubs,
                        subcategories,
                        category: targetDept,
                        deptId: targetDept,
                        query
                    }
                });
                break;
            }

            default:
                self.postMessage({ id, action, success: false, error: 'Acción no reconocida' });
        }
    } catch(err) {
        console.error("Worker onmessage error:", err);
        self.postMessage({ id, action, success: false, error: err.message });
    }
};
