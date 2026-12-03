# De HumanSignal a soberanía cognitiva

Este documento lleva el guion *Soberanía cognitiva* (3/12/2026) al proyecto que ya existe en este repo. Contrasta cada parte con el código y con lo verificado en Celo Mainnet.

## 1. El giro conceptual

| | Antes | Ahora |
|---|---|---|
| Qué se protege | Una observación con contexto | El criterio de una persona: lo que vio, cómo lo razonó y bajo qué condiciones se puede usar |
| Qué compra el agente | Una señal citada | Un aporte autorizado que cambia su respuesta |
| Rol humano | Autor y revisor | Titular de derechos sobre su aporte |
| Primer producto | Mercado de señales | **Una transacción cognitiva**: el agente consulta un aporte, lo cita y paga a quien lo hizo |

La soberanía cognitiva es la filosofía. HumanSignal funciona hoy como su primer módulo. No conviene presentar la visión de largo plazo (preservación cultural, interfaces neuronales) en la hackatón: el jurado evalúa el ciclo que corre en mainnet.

## 2. El nombre ya existe

**HumanSignal** es una empresa establecida: la creadora de **Label Studio**, con el lema *"Scale Human Judgment. Build Better AI"* ([humansignal.com](https://humansignal.com/)). Ofrece criterio humano para entrenar y evaluar IA, el mismo mercado de este proyecto. El riesgo de confusión es alto.

**Recomendación:**
- Usar "HumanSignal" solo como nombre interno del módulo y del repo.
- Elegir otro nombre comercial antes de la entrega del 7/12, o como muy tarde antes del primer piloto con un cliente.

Candidatos para que el equipo evalúe. Ninguno está verificado como marca disponible:

| Nombre | Idea | Lectura rápida de dominio (3/12) |
|---|---|---|
| **Situado** | Conocimiento situado: quién, dónde y desde qué lugar | `situado.ai` y `situado.xyz` no respondieron |
| **Procedencia** | Lo que viaja con el aporte | `procedencia.ai` no respondió |
| **Huella Cognitiva** | La marca que deja quien pensó | `huellacognitiva.com` no respondió |
| Fuente Humana / Soberana | — | Ya hay sitios activos en `fuentehumana.com` y `soberana.ai` (descartar) |

Que un dominio no responda no significa que esté libre. Antes de decidir:
- consultar un registrador de dominios;
- buscar en el INPI (clases 9, 35 y 42);
- buscar en USPTO o EUIPO si apuntan afuera.

## 3. La HKU ya existe a medias en el código

La *Human Knowledge Unit* del guion se corresponde casi uno a uno con `SignalSubmission` de `oracle/app/narrative_celo.py`.

| Campo HKU | Hoy en el código | Falta |
|---|---|---|
| `type` | `signalType`: `direct_observation`, `source_contrast`, `hypothesis` | Agregar `interpretive_criterion` |
| `author_id` | Seudónimo semanal derivado de `humanNullifier` (el nullifier no se publica) | — |
| `question` / `claim` | `topic`, `claimSummary`, `claimUrl` | Separar pregunta y afirmación |
| `rationale` | `omissionOrContrast`, `verdictType` | Razonamiento libre con límite de longitud |
| `evidence_refs` | `primarySourceUrl` (una sola fuente) | Lista de fuentes |
| `reviews` | `/endorse` y `/challenge` con otro humano verificado | — |
| `confidence` | — | Campo nuevo |
| `permissions` | `consentConfirmed` (un solo sí o no) | `consultation` / `training` / `redistribution` por separado |
| `version`, revocación | — | Versionar el aporte y revocar permisos para consultas futuras |
| `payment_policy_id` | Reparto fijo entre aporte y revisión | Política explícita por aporte |
| `content_hash` | CID de IPFS al fijar el aporte | — |

El cambio más chico con más valor para la demo es separar `permissions`. Así se puede mostrar que el agente puede **consultar** un aporte pero no **entrenar** con él. Ahí la soberanía deja de ser un discurso.

## 4. Estado real (reemplaza la sección 14 del guion)

| Componente | Estado |
|---|---|
| Registro ERC-8004 | **Hecho en mainnet**: agentId `10233`, tx etiquetadas con `celo_22457cbb8899` y verificadas por Loops |
| Verificación de Self Agent ID (`ownerOf`, `hasHumanProof`, `isProofFresh`) | Programada en el oráculo y en `HumanSignalEscrow.sol`; falta registrar un Self Agent ID con pasaporte |
| Cobro x402 (0,25 USD₮) y reparto solo a lo citado | Programado y probado en local; sin pago real |
| Conversión Textile FX USD₮→wARS | Programada (`/v2/rfq/request` + `send_tagged`); sin ejecutar |
| Pago a un participante externo | Pendiente |
| Contratos en mainnet | Sin desplegar |
| Integración con delfOS | Propuesta; no implementada |
| Código visible para el jurado | **En la rama `devin/1795787688-celo-opening`. El evaluador lee `main` y no lo encuentra** |

## 5. Puntos ciegos del guion

1. **Self prueba que hay una persona, no que esa persona pensó el aporte.** Alguien verificado puede pegar texto de una IA. Se puede garantizar responsabilidad y procedencia, no autoría intelectual.
2. **El guion ya muestra que 0,25 USD₮ no alcanza.** Con su propio ejemplo, hacen falta cinco consultas para pagar seis minutos de dos evaluadores. Hasta que haya reutilización, el ingreso tiene que venir del **encargo pagado** de la consulta especializada.
3. **La contrastación triple con delfOS depende de datos sintéticos.** La página pública de delfOS dice que todavía no está probado con datos reales. El experimento de cuatro condiciones es buena metodología, pero no entra antes del 7.
4. **Revocar no borra.** Se pueden revocar permisos para consultas futuras. Lo que ya se entregó o quedó en cadena no se recupera. Hay que decirlo así en el consentimiento.
5. **Self Agent ID no es un bounty aparte.** Según el evaluador de Loops, los tres premios son Stablecoin Corridors 1.º, 2.º y 3.º. Self es evidencia dentro de ese bounty.

## 6. Qué construir antes del 7/12

En el orden del evaluador de Loops, adaptado al guion:

1. Pasar el código de Celo a `main`.
2. Agregar `permissions` a la señal y rechazar `training` cuando no esté autorizado. Es la prueba visible de soberanía.
3. Ejecutar un pago x402 real de 0,25 USD₮ desde un agente con Self Agent ID.
4. Convertir USD₮→wARS con Textile FX y pagar a un participante externo, ambas tx etiquetadas.
5. Dejar los hashes en el README y grabar la demo de 3 minutos siguiendo la sección 13 del guion.

**Decisión rectora del guion, que se mantiene:** primero una transacción cognitiva útil, trazable y remunerada. El resto crece sobre ese ciclo.
