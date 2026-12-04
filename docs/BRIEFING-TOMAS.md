# Briefing para Tomás — Proyecto Celo / Soberanía Cognitiva

**Fecha:** 3 de diciembre de 2026  
**Hackatón:** Celo · *Agents Open for Business* (Loops House)  
**Cierre de entrega final:** lunes 7 de diciembre de 2026, 09:00 GMT (06:00 hora argentina)  
**Repo:** `https://github.com/fjuarez17/improved-invention`  
**Rama con todo el trabajo de Celo:** `devin/1795787688-celo-opening`

> **Acceso al repo:** ya te mandamos la invitación de colaborador (`write`) a tu cuenta `@MagoVioleta13`. Aceptala en `https://github.com/fjuarez17/improved-invention/invitations`.

---

## 1. De qué se trata y cuál es el giro conceptual

El proyecto nació auditando lo construido en COGN (Monad) y abriendo una rama nativa en **Celo**. En los últimos días dio un giro de marco:

- **Tesis (soberanía cognitiva):** que una persona o comunidad pueda decidir cómo se representa, consulta, reutiliza y remunera su criterio cuando lo consumen agentes de IA.
- **Primer módulo (hoy llamado internamente *HumanSignal*):** registra un aporte humano con contexto, fuente primaria, contraste o razonamiento, revisión cruzada por otra persona verificada y consentimiento explícito. Cuando un agente de IA paga por consultarlo, conserva la procedencia y parte del pago vuelve a quien aportó y a quien revisó.
- **Lo que NO promete:** no convierte un aporte humano en "verdad absoluta" ni garantiza que un texto no haya pasado por una IA. Lo que sí sostiene es **procedencia, contexto situado, revisión y responsabilidad verificable**.

### Alerta de nombre comercial
**HumanSignal ya existe** (`https://humansignal.com/`): es la empresa creadora de Label Studio, con el lema *"Scale Human Judgment. Build Better AI"*. Compite en el mismo espacio (criterio humano para IA).  
**Recomendación:** usar "HumanSignal" solo como nombre interno del módulo/código y definir otro nombre comercial antes del 7/12 (o antes del primer piloto). Candidatos preliminares sin verificar en registros de marca ni dominios: **Situado**, **Procedencia**, **Huella Cognitiva**.

---

## 2. Estado real al 3 de diciembre (hecho vs. simulado vs. pendiente)

### Verificado en Celo Mainnet (chain ID `42220`)
- **Wallet del agente:** `0x8c4e515b7267BEBBf437DDb2f91892A1e38D0554` (fondeada con 0,25 CELO y 0,1 USD₮ desde los faucets oficiales de la hackatón).
- **Etiqueta de atribución Loops House (sufijo ERC-8021):** `celo_22457cbb8899`.
- **Identidad ERC-8004 registrada:** **agentId `10233`** en el Identity Registry `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`, owner = wallet del agente.
- **Transacciones etiquetadas confirmadas en mainnet** (verificadas por Loops House):
  - `register`: `https://celoscan.io/tx/0x9a291b7933f0a21bf5e04728c81b6d2fa631b7d729d3077a5afd309e08b3f60b`
  - `setAgentURI`: `https://celoscan.io/tx/0xd5fa139b5f6f28066869d955d12d5238d0701228d4e50959fbf58cfd55e3dc79`
- **Proyecto cargado y guardado en Loops House** (`https://www.loops.house/agents-open-for-business`).
- **Video explicativo** (*La segunda campana*, 2:21, español rioplatense, con delfOS como conexión propuesta): `https://drive.google.com/file/d/1Lbr0JQwlfx_mp-uUAx4UuJ7SAZaXKNgg/view`

### Programado y probado en local (NO ejecutado en mainnet todavía)
- **Oráculo Celo** (`oracle/app/narrative_celo.py`):
  - Tipos de señal: `direct_observation`, `source_contrast`, `hypothesis`.
  - Flujo `PENDING` → `ELIGIBLE` (validado por otro humano) / `CHALLENGED` (bloquea pagos).
  - Privacidad: seudónimo semanal derivado de `humanNullifier` (el nullifier crudo no va a IPFS).
  - Cobro x402 (`GET /celo/signals/query` / `/celo/narratives/feed`): devuelve HTTP 402 exigiendo `X-Self-Agent-Id` y `0.25` USD₮ vía facilitador `https://api.x402.celo.org`.
  - Verificación on-chain de Self Agent ID (`ownerOf`, `hasHumanProof`, `isProofFresh`, `getHumanNullifier`).
  - Regalías solo para las señales citadas en la consulta (repostear no paga).
- **Contratos Solidity** (`contracts/celo/HumanSignalEscrow.sol`, `CeloCognitiveDistributor.sol`): escrow wARS con pull-claim, `ReentrancyGuard` y chequeo de Self Agent ID.
- **Pipeline Textile FX** (`POST /v2/rfq/preview` → `POST /v2/rfq/request` → `send_tagged` con sufijo ERC-8021) en el repo, sin ejecutar contra mainnet.
- **Frontend demo:** `https://calchai-cogn-celo.vercel.app/?network=celo`

### Pendiente / bloqueante antes del 7/12
1. **Pasar la rama de Celo a `main`.** Hoy `main` solo tiene el código viejo de Monad.
2. **Conversión real USD₮ → wARS en Textile FX** (USD₮ `0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e` → wARS `0x0DC4F92879B7670e5f4e4e6e3c801D229129D90D`).
3. **Pago etiquetado con fondos reales a un participante externo al equipo** (wallet independiente, no fondeada por nosotros).
4. **Primer settlement x402 real en mainnet** (0,25 USD₮) y hash en el README.
5. **Registro de Self Agent ID con pasaporte real** (ERC-8004 no equivale a Self Agent ID).
6. **Deploy de los contratos de HumanSignal en Celo Mainnet.**
7. **Corregir campos provisorios en Loops House:** wallet de premio en Celo, Telegram y X del equipo, y confirmación de seguir a `@Celo` y `@CeloDevs`.
8. **Usuario / piloto real nombrado** y demo de 3 minutos mostrando una transacción real en Celo.

---

## 3. Qué dijo el Evaluador de IA de Loops House

Ya corrimos 1 de las 3 evaluaciones disponibles en Loops House. Lo más importante que devolvió:

- **Bloqueante principal:** el evaluador lee la rama `main`, donde todavía no está el código de Celo. Por eso reportó que no encontró x402, Self, Textile ni la etiqueta `celo_22457cbb8899`.
- **Dos correcciones de reglas:**
  1. **Self Agent ID no es un bounty aparte.** Estamos inscriptos en *Stablecoin Corridors* (1.º, 2.º y 3.º); Self cuenta como evidencia dentro de ese bounty.
  2. **El registro ERC-8004 no cuenta como pago etiquetado.** Hace falta una transferencia real a destinatarios independientes.
- **Orden que recomendó construir antes del 7/12:**
  1. Subir el código de Celo a `main`.
  2. Ejecutar conversión real USD₮ → wARS en Textile FX (flujo RFQ + `/submit`).
  3. Hacer pagos etiquetados que muevan fondos reales a destinatarios independientes.
  4. Completar el primer settlement x402 (0,25 USD₮) en mainnet y poner el hash en el README.
  5. Llamar el chequeo de Self Agent ID en la ruta de la consulta.
  6. Nombrar un usuario/piloto real y el trabajo concreto que hace el agente.
  7. Dejar un README reproducible y un video que muestre una tx real en Celo.

Quedan **2 evaluaciones** en Loops House para volver a correr cuando el código esté en `main`.

---

## 4. Cómo se combina con delfOS

- **delfOS** (`https://universoconsultora.com.ar/delfos`) agrupa conversaciones a escala en narrativas, muestra cuándo emergen y permite volver a la evidencia. Hoy su página pública aclara que usa datos sintéticos y aún no está probado con datos reales.
- **Estado de la integración:** **no está implementada**, es una propuesta.

| delfOS | Módulo de soberanía cognitiva (HumanSignal) |
|---|---|
| Lee volumen y agrupa patrones narrativos | Aporta el criterio humano situado de quien estuvo ahí o contrastó fuentes |
| Infiere señales y coordinación | Conserva fuente, razonamiento, revisión, permisos y procedencia |
| Una organización paga el seguimiento | La consulta reconoce y remunera al autor y al revisor en Celo |

En el guion de soberanía cognitiva también quedó planteado un **protocolo de contrastación triple** (delfOS + Humano A + Humano B evaluando de forma independiente) y una unidad técnica **HKU (Human Knowledge Unit)**. En el código actual, `SignalSubmission` ya cubre casi toda la HKU; el agregado chico con más impacto para la demo es separar `permissions` (`consultation` / `training` / `redistribution`) para demostrar que un agente puede **consultar** un aporte pero queda rechazado si intenta **entrenar** con él.

---

## 5. Puntos ciegos que hay que cuidar

1. **Self prueba unicidad humana, no autoría intelectual:** un humano verificado puede pegar texto generado por IA. Hay que vender **responsabilidad y procedencia verificable**, no "pureza humana".
2. **0,25 USD₮ no financia producir conocimiento nuevo:** hoy el 100% se reparte entre aporte y revisión (sin margen operativo), y en el propio ejemplo del guion hacen falta 5 consultas para cubrir 6 minutos de dos revisores. El primer ingreso real tiene que ser el **encargo pago** (auditoría/consultoría), y el micropago por reutilización viene después.
3. **Copia después del primer pago:** si el comprador copia la ficha estática y no vuelve, no hay recurrencia. El valor recurrente está en actualizaciones, correcciones y criterio vivo.
4. **Revocación de permisos:** revocar frena consultas futuras, pero no borra copias ya entregadas ni transacciones on-chain. Debe figurar explícitamente en el consentimiento.
5. **Reidentificación:** un seudónimo semanal + hora + lugar puede identificar a alguien en una localidad chica. Conviene prever margen temporal/geográfico opcional.

---

## 6. Dónde mirar primero en el repositorio

En la rama `devin/1795787688-celo-opening`:

- `docs/SOBERANIA-COGNITIVA.md` — cruce completo entre el guion de soberanía cognitiva, la HKU y el código real.
- `docs/CELO-OPENING.md` — arquitectura en Celo, direcciones y checklist con los hashes de ERC-8004.
- `oracle/app/narrative_celo.py` — API de señales, x402 y verificación on-chain de Self Agent ID.
- `contracts/celo/HumanSignalEscrow.sol` — contrato de escrow en wARS.
- `scripts/celoTaggedTx.py` y `scripts/registerErc8004.py` — sufijo ERC-8021 y registro en mainnet.

---

## 7. Decisiones que necesitan coordinar hoy

1. **Mergear `devin/1795787688-celo-opening` a `main`** (15 commits adelante, sin conflictos) para que el evaluador de Loops vea el código de Celo.
2. **Elegir el nombre comercial** para reemplazar "HumanSignal" hacia afuera.
3. **Completar datos reales en Loops House:** wallet de premio en Celo, Telegram, X del proyecto/fundadores y follow a `@Celo` y `@CeloDevs`.
4. **Definir el caso real y el participante externo** (con su propia wallet en Celo) para recibir el pago real en wARS.
5. **Definir si agregamos `permissions` (`consultation` / `training` / `redistribution`)** al oráculo antes de grabar la demo final de 3 minutos.
