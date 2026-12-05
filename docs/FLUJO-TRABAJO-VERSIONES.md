# Flujo de trabajo en 3 versiones + devolución crítica

**Fecha:** 5 de diciembre de 2026  
**Equipo / coordinación:** Federico Juárez (`fjuarezucasal@gmail.com`) · Tomás Dazzi (`@MagoVioleta13` · UNIVERSO / delfOS)  
**Base técnica auditada:** rama `main` de `fjuarez17/improved-invention` + simulación auditada `docs/simulacion-150-usdt.json`

---

## 1. Síntesis de la fusión: lo construido + lo hablado con Tomás

Lo que ya existía (el módulo de señales en Celo) resolvía **el riel técnico**: identidad, pago por consulta x402, sufijo ERC-8021 y escrow en wARS. Lo que sumó la conversación con Tomás (*Soberanía Cognitiva*) resolvió **el porqué y el control de derechos**:

- El objeto ya no es solo "una observación": es una **Unidad de Conocimiento Humano (HKU)** con tipo (`interpretive_criterion`, `direct_observation`, `source_contrast`, `hypothesis`), nivel de confianza, fuentes, versión y **permisos granulares** (`consultation`, `training`, `redistribution`).
- La soberanía ya no es discurso: en `oracle/app/narrative_celo.py` hoy está programado y testeado que un agente que pide `usage=training` sobre un aporte con `training: false` recibe **HTTP 403** sin consumir pago, y que solo el titular puede revocar permisos hacia consultas futuras (`POST /celo/signals/{cid}/permissions`).
- **Alerta vigente:** el nombre *HumanSignal* choca con la empresa de Label Studio (`humansignal.com`). En las 3 versiones siguientes se usa como nombre interno de módulo hasta definir marca definitiva.

---

## 2. Las 3 versiones del flujo de trabajo

### Versión 1 — MVP Hackatón Celo (entrega 7/12/2026, 09:00 GMT)
**Objetivo:** demostrar una transacción cognitiva completa, auditable y sin humo ante los jueces de Loops House (*Stablecoin Corridors* + evidencia de *Self Agent ID*).

| Paso | Qué ocurre | Estado al 5/12 |
|---|---|---|
| 1. Aporte HKU | Un experto carga un criterio cotidiano con fuente, `consultation: true`, `training: false` | Programado y testeado (`27/27 pytest`, `25/25 Hardhat`) |
| 2. Revisión cruzada | Otro humano verificado valida el aporte (`ELIGIBLE`); auto-validación y anillos recíprocos bloqueados (`409`) | Programado y testeado |
| 3. Rechazo soberano | Un agente intenta consultar con `usage=training` → **HTTP 403** | Programado y testeado |
| 4. Consulta paga x402 | Un agente con Self Agent ID consulta con `usage=consultation` (0,25 USD₮) | `/verify` validado en vivo; `/settle` requiere `X402_API_KEY` |
| 5. Corredor Textile FX | 1,50 USD₮ → **2.629,79 wARS** (cotización real en vivo `/v2/rfq/preview` del 5/12) | Simulado con tasa real; ejecución real requiere `>= 1,00 USD₮` en wallet agente |
| 6. Atribución y entrega | ERC-8004 `agentId 10233` + sufijo ERC-8021 `celo_22457cbb8899` en mainnet | **Verificado en Celo Mainnet y Loops House** |

**Criterio de éxito de V1:** que un juez pueda clonar `main`, correr `pytest` + `hardhat test` + `scripts/simulate150Flow.py`, ver el video de 2–3 minutos y, si llegan la `X402_API_KEY` y el 1,50 USD₮ antes del lunes 7, ver también los hashes de mainnet en el README.

---

### Versión 2 — Piloto B2B con delfOS y contrastación triple (enero–marzo 2027)
**Objetivo:** probar si un comprador real paga **dos veces** por criterio humano situado cuando delfOS detecta una narrativa ambigua.

| Bloque | Rol de delfOS (UNIVERSO) | Rol del módulo de soberanía cognitiva |
|---|---|---|
| Detección | Agrupa miles de comentarios en narrativas y marca casos ambiguos (ironía, jerga local, desinformación) | Recibe la pregunta concreta como encargo pago |
| Contrastación triple | Genera lectura inicial de la IA (oculta hasta cerrar evaluación humana) | Dos humanos independientes (A y B) aportan criterio HKU con fuentes y confianza |
| Reutilización | Cita la HKU en reportes del Journal o consultas de clientes | Cobra por consulta autorizada, respeta `training: false` y liquida wARS / USD₮ |
| Medición | Compara 4 condiciones: IA sola, IA + HKU registrada, IA + humano nuevo, IA + otra IA | Mide costo total, tasa de error y si el cliente renueva |

**Economía corregida en V2:** en la simulación de `1,50 USD₮` (`6 × 0,25 USD₮`), el reparto actual 100% a contribuyentes (`0,75 USD₮` / `1.314,89 wARS` cada uno) deja **0 margen operativo**. En V2 el encargo inicial se cobra como servicio B2B (abono o auditoría) y las consultas reutilizables reparten **80% titulares (40% autor + 40% revisor) / 20% operación**.

---

### Versión 3 — Producto comercial y campaña visual (Q2 2027 en adelante)
**Objetivo:** salir del lenguaje cripto/hackatón hacia un producto con marca propia (sin conflicto con HumanSignal/Label Studio) que venda **"criterio humano con permiso y recibo"** a redacciones, consultoras, equipos de producto y operaciones en LatAm.

- **Marca nueva** (candidatos a registrar: *Situado*, *Procedencia*, *Huella Cognitiva*).
- **Experiencia invisible de Celo:** el comprador paga con factura o stablecoin; el experto cobra en pesos digitales (wARS) o rampa local (Ripio/Lemon Web3) sin configurar RPC ni gas.
- **Portabilidad y soberanía:** exportación de HKU en JSON abierto, revocación hacia adelante y licencia explícita por unidad.

---

## 3. Devolución crítica (auditoría honesta)

| Qué está fuerte | Qué sigue flojo o riesgoso | Qué corregir ya |
|---|---|---|
| **La tesis mejoró mucho** al pasar de "observación humana" a "soberanía cognitiva con permisos ejecutables". | **No confundir simulación con mainnet:** el evaluador de Loops fue tajante; sin tx real de x402 + Textile FX + destinatario externo, *Stablecoin Corridors* pierde puntos frente a proyectos con fondos movidos. | Etiquetar siempre la simulación de 1,50 USD₮ como simulación con cotización real, y ejecutar en mainnet apenas entren la `X402_API_KEY` y los 1,50 USD₮. |
| **AskBots dio 8.1/10** y ya resolvimos los 3 puntos que pidió (0 vulnerabilidades `npm audit`, alcance desde el 20/11 en README, mención a Celo y *Agents Open for Business*) y subimos todo a `main`. | **Falta el nombre comercial y los datos definitivos en Loops House** (wallet `0x...` de Celo, Telegram, X y follow a `@Celo` y `@CeloDevs`). | Reemplazar los 4 campos provisorios en Loops antes del lunes 7 a las 06:00 AR. |
| **La mecánica HKU + 403 a `training` es un diferencial real** frente a otros proyectos de la hackatón que solo envuelven un LLM con pagos. | **La integración técnica con delfOS sigue siendo propuesta** y delfOS todavía trabaja sobre datos sintéticos según su web pública. | Presentar delfOS siempre como primer laboratorio propuesto, nunca como integración en producción. |
| **El ejemplo cotidiano baja la abstracción:** una parada movida o un cartel local explica en 15 segundos por qué una IA generalista falla y por qué vale pagar por criterio situado. | **0,25 USD₮ no paga producir criterio desde cero** (se necesitan varias consultas para cubrir minutos de trabajo experto). | Sostener la narrativa de negocio en dos pisos: primero encargo pago, después regalía por reutilización autorizada. |
