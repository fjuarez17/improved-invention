# Guion ejecutable y auditoría de las 3 versiones HD (1920×1080)

**Fecha:** 5 de diciembre de 2026  
**Producción:** Full HD 1920×1080 · 24 fps · H.264 + AAC 48 kHz · Proyección 3D perspectiva · Paleta Celo (`#FCFF52`, `#0E1111`, `#35D07F`, `#F7F7F2`) · Subtítulos quemados  
**Script generador reproducible:** `/home/ubuntu/repos/humansignal-film/celo-hd/build_all.py`

---

## 1. Comparación y auditoría iterativa de las 3 versiones

| Versión | Archivo | Duración / Peso | Voz y ritmo | Qué entrega | Qué detectó la auditoría y qué se mejoró en la siguiente |
|---|---|---|---|---|---|
| **V1 — Cotidiano y Directo** | `celo_v1_cotidiano_hd.mp4` | ~51 s · ~11 MB · 1920×1080 | 1 voz (`es-AR-ElenaNeural`, tono publicitario cercano) | Abre con la parada del 142 en Rivadavia y Medrano (22:00 hs), muestra la falla de la IA generalista, la HKU con permisos (`consultation: true`, `training: false`), el rechazo **HTTP 403** y la simulación de **1,50 USD₮ → 2.629,79 wARS**. | **Mejorable:** no mostraba todavía la conexión propuesta con **delfOS**, ni la revocación de permisos (v2), ni la diferencia entre el reparto 100% de demo y el modelo sustentable **80/20**. |
| **V2 — Soberanía Cognitiva + delfOS** | `celo_v2_soberania_delfos_hd.mp4` | ~55 s · ~12 MB · 1920×1080 | 1 voz (`es-AR-TomasNeural`, tono editorial estratégico) | Incorpora lo trabajado con Tomás: unidad HKU versionada con revocación hacia adelante, **ERC-8004 agentId 10233** en Celo Mainnet, puente propuesto con **delfOS** (contrastación triple) y comparación económica **80% titulares / 20% operación**. | **Mejorable:** al abrir directo en lo conceptual con un solo locutor pierde el gancho inmediato de la vida cotidiana; conviene combinar ambas fuerzas (gancho cotidiano + rigor técnico + transparencia explícita de mainnet vs. simulación). |
| **V3 — Corte Final Publicitario HD (Recomendada)** | `celo_v3_corte_final_hd.mp4` | ~79 s · ~17 MB · 1920×1080 | **2 voces** (`Elena` abre con la calle y cierra con el lema; `Tomás` conduce la demo técnica) | Reúne lo mejor de V1 y V2: enganche cotidiano (*"La IA sabe el mapa. Vos sabés la calle"*), tarjeta 3D de permisos HKU, rechazo **HTTP 403** vs. **HTTP 200 x402**, puente propuesto con **delfOS**, estado verificado en mainnet (**ERC-8004 #10233** + **ERC-8021**) vs. simulación con tasa real de Textile FX (**1,50 USD₮ → 2.629,79 wARS**), y cierre publicitario en amarillo Celo `#FCFF52`. | **Auditoría visual aplicada en los 3 cortes:** se verificaron fotogramas de control 1920×1080 y se ajustaron anchos dinámicos de badges (`pill_badge`) para eliminar todo solapamiento en las tarjetas 3D (`HTTP 403 FORBIDDEN`, `AV. RIVADAVIA Y MEDRANO` y `SIMULACIÓN 1,50 USD₮`). |

---

## 2. Guion del Corte Final Recomendado (V3)

1. **Escena 1 — Cotidiano (Elena · fondo claro + pin amarillo Celo):**  
   *"La inteligencia artificial conoce el mapa oficial. Pero a las diez de la noche, en Rivadavia y Medrano, la obra movió la parada del ciento cuarenta y dos. Ese dato lo sabe quien estuvo ahí."*
2. **Escena 2 — Unidad HKU y permisos (Tomás · tarjeta 3D oscura):**  
   *"Convertimos ese aporte en una Unidad de Conocimiento Humano: con fuente primaria, revisión independiente, seudónimo semanal y permisos explícitos. Consulta paga, sí. Entrenamiento gratuito, no."*
3. **Escena 3 — HTTP 403 vs. x402 (Tomás · terminal 3D):**  
   *"Cuando un agente intenta entrenar sin autorización, el sistema responde error cuatrocientos tres. Cuando consulta con permiso mediante x cuatro cero dos, el aporte se cita y acumula regalías."*
4. **Escena 4 — Propuesta con delfOS (Elena · arquitectura 3D):**  
   *"Combinado a futuro con delfOS, el motor detecta narrativas a escala y convoca criterio humano donde la inteligencia artificial sola no alcanza. Una conexión propuesta, lista para piloto."*
5. **Escena 5 — Mainnet + Simulación 1,50 USD₮ (Tomás · gráfico 3D 80/20):**  
   *"El agente ya está verificado en Celo Mainnet con ERC ocho mil cuatro, número diez mil doscientos treinta y tres. En nuestra simulación con tasa real de Textile FX, un dólar con cincuenta equivale a dos mil seiscientos veintinueve wARS repartidos con transparencia."*
6. **Escena 6 — Cierre publicitario (Elena · fondo amarillo Celo `#FCFF52`):**  
   *"La inteligencia artificial puede amplificar lo que sabemos. Con Celo, vos decidís bajo qué permisos y a quién vuelve el valor. Que tu criterio viaje. Que el valor vuelva a vos."*

---

## 3. Cuál usar según el público

- **Para el jurado de Celo / Loops House y presentación general:** usar **V3 (`celo_v3_corte_final_hd.mp4`)**. Es la versión más completa, fluida y honesta (separa mainnet verificado, simulación con tasa real y propuesta delfOS).
- **Para redes (X / WhatsApp / Reels):** usar **V1 (`celo_v1_cotidiano_hd.mp4`)**, más breve (51 s) y directa.
- **Para socios técnicos / reunión con UNIVERSO (delfOS):** usar **V2 (`celo_v2_soberania_delfos_hd.mp4`)**, enfocada en soberanía cognitiva, contrastación triple y economía 80/20.
