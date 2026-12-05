# Planificación de herramientas de comunicación visual, publicidad y video (paleta Celo)

**Fecha:** 5 de diciembre de 2026  
**Objetivo:** definir el sistema visual con los colores de **Celo**, el mapa de herramientas actuales del mercado para video/publicidad/voz y la estrategia por canal para explicar la **soberanía cognitiva** con un ejemplo de la vida cotidiana.

---

## 1. Sistema visual (paleta Celo + jerarquía publicitaria)

| Rol | Color | Hex | Uso |
|---|---|---|---|
| **Acento principal (Celo Yellow)** | Amarillo Celo | `#FCFF52` | Foco visual, titular clave, badges de permiso activo, trayectoria del pago |
| **Fondo oscuro (editorial tech)** | Carbón profundo | `#0E1111` | Escenas de contraste, bloques 3D, terminal x402 / HTTP 403 |
| **Fondo claro (cotidiano)** | Papel tibio | `#F7F7F2` | Escenas del mundo real (barrio, parada, nota humana), legibilidad alta |
| **Confirmación / Celo Green** | Verde Celo | `#35D07F` | Verificación Self / ERC-8004, `consultation: true`, liquidación wARS |
| **Bloqueo soberano** | Rojo señal | `#FF4D4F` | Rechazo **HTTP 403** cuando un agente intenta `usage=training` |
| **Texto secundario** | Gris pizarra | `#8C9696` | Metadatos, etiquetas de simulación, disclaimers |

**Regla de oro visual:** ninguna escena muestra humo futurista ni avatares genéricos. El lenguaje es **diseño publicitario de producto**: tipografía geométrica grande, tarjetas con perspectiva 3D real (profundidad, rotación suave, sombra y paralaje), micro-interacciones legibles en celular y desktop, y una sola idea por plano.

---

## 2. Mapa de herramientas del mercado (2026) y similitudes visuales

| Capa | Herramientas líderes del mercado | Para qué sirve en este proyecto | Qué usamos hoy en esta máquina (sin costo extra) |
|---|---|---|---|
| **Video generativo / B-roll cinemático** | Runway Gen-4, Sora 2, Veo 3, Kling, Luma Dream Machine | Planos reales de ciudad, colectivos, manos anotando, atmósfera cotidiana | Composiciones 3D procedurales + render 1920×1080 con Python/Pillow/NumPy + FFmpeg 9.1 |
| **Motion graphics y 3D interactivo** | Blender, Spline 3D, Rive, Remotion (React-to-video), After Effects | Tarjetas 3D de la HKU, switches de permisos (`consultation`/`training`), flujo de pago en perspectiva | Motor 3D por proyección perspectiva (`camera + Z-depth + shading`) en Python + FFmpeg 9.1 |
| **Voz publicitaria / locución** | ElevenLabs (voces rioplatenses/neutras), Cartesia, OpenAI TTS, Edge Neural TTS | Voz cálida, ritmo de spot publicitario, pausas dramáticas antes del dato clave | Edge Neural TTS (`es-AR-TomasNeural` / `es-AR-ElenaNeural`) con prosodia ajustada y mezcla con cama sonora |
| **Diseño publicitario y sistema de marca** | Figma, Framer, Canva Pro, Midjourney v7 / Flux | Placas de campaña, carruseles de X/LinkedIn, identidad de marca nueva | Placas vectoriales/rasterizadas limpias con grilla editorial |
| **Prototipado interactivo web** | Framer, Three.js / React Three Fiber, Rive | Que el usuario pruebe el toggle `training: false` y vea el 403 en vivo | Demo web actual en Vercel (`?network=celo`) + futuros controles interactivos |

**Similitudes visuales de referencia en publicidad tech:**
- **Stripe / Linear / Vercel launches:** fondo oscuro + tarjetas 3D limpias que giran en perspectiva para mostrar el producto funcionando (no stock footage vacío).
- **Apple / Nubank / Mercado Pago spots cotidianos:** abren con una escena mínima de la vida diaria (esperar un colectivo, leer un cartel) y recién después revelan la tecnología que la resuelve.
- **Celo brand identity:** bloques sólidos de **amarillo `#FCFF52`** combinados con negro puro `#0E1111` y tipografía sans-serif de alto contraste.

---

## 3. Estrategia por canal comunicacional

| Canal | Formato | Duración | Objetivo | Versión de video recomendada |
|---|---|---|---|---|
| **Loops House / Jurado Celo** | 16:9 Full HD (1920×1080) | 1:30–2:30 | Mostrar problema, permiso 403, simulación 1,50 USD₮ → wARS y ERC-8004 | **Versión 3 (Corte Final HD)** |
| **X / Twitter (hilo con `@Celo` y `@selfxyz`)** | 16:9 o 1:1 con subtítulos quemados | 0:45–1:15 | Enganche rápido en los primeros 3 segundos sin sonido | **Versión 1 (Cotidiano y Directo)** |
| **Reunión con socios / delfOS / B2B** | 16:9 Full HD (1920×1080) | 1:30–2:00 | Explicar contraste delfOS + HKU + modelo 80/20 | **Versión 2 (Soberanía + delfOS)** |
| **Reels / YouTube Shorts / WhatsApp** | 9:16 vertical (derivado) | 0:45–1:00 | Difusión móvil rápida con ejemplo cotidiano | Recorte vertical de V1 o V3 |

---

## 4. Traslado a la vida cotidiana (puente con lo hablado con Tomás)

- **Escena cotidiana:** son las 10 de la noche en Av. Rivadavia y Medrano. Una obra municipal movió la parada del 142 dos cuadras y el ramal nocturno solo frena si le hacés seña antes del semáforo.
- **Falla de la IA generalista:** repite el recorrido oficial publicado en Internet. Quien confía en esa respuesta pierde el colectivo.
- **Soberanía cognitiva en acción (HKU):** una vecina que lo vio anota el criterio con su fuente, lo verifica otra persona y marca **dos permisos claros**:
  - `consultation: true` (los agentes pueden pagar por consultarlo),
  - `training: false` (ninguna IA puede absorberlo gratis para entrenarse).
- **Prueba visible:** cuando un agente pide entrenar, el sistema devuelve **HTTP 403**. Cuando pide consultar con permiso, paga **0,25 USD₮** por consulta (en nuestra simulación de 6 consultas = **1,50 USD₮** → **2.629,79 wARS** a cotización real en vivo de Textile FX), y el crédito vuelve a quien aportó y a quien revisó.
- **Conexión propuesta con delfOS:** delfOS detecta qué narrativas generan confusión a escala; la unidad HKU aporta el criterio humano situado que corrige la lectura.
