# HumanSignal on Celo — Agents Open for Business Hackathon

> **Hackathon:** [Celo — Agents Open for Business](https://www.loops.house/agents-open-for-business) (Loops House · build window: 20 Nov – 7 Dec 2026)  
> **Live demo (Celo mode):** https://calchai-cogn-celo.vercel.app/?network=celo  
> **Tracks:** Stablecoin Corridors (Textile FX USD₮ → wARS) · Self Agent ID (ERC-8004 + x402)

HumanSignal preserves human observations with their primary source, structured contrast, cross-review, and contributor pseudonym so AI agents can pay to query situated context on **Celo** via **x402** (`0.25` USD₮) and attribute royalties to cited authors and reviewers in **wARS**.

## What was built during the hackathon (since 20 Nov 2026)

All Celo-native contracts, oracle endpoints, scripts, tests, and frontend Celo mode were written during the **Agents Open for Business** hackathon (on branch `devin/1795787688-celo-opening`):

- **Celo smart contracts & tests:** `contracts/celo/HumanSignalEscrow.sol`, `contracts/celo/CeloCognitiveDistributor.sol`, `contracts/celo/ISelfAgentRegistry.sol`, `contracts/celo/mocks/MockSelfAgentRegistry.sol`, `test/HumanSignalEscrow.test.js`, `test/CeloCognitiveDistributor.test.js`.
- **Celo oracle (x402 + Self Agent ID):** `oracle/app/narrative_celo.py`, `oracle/app/celo_store.py`, `oracle/migrations/001_humansignal_celo.sql`, `oracle/tests/test_celo_narrative.py` — HTTP 402 payment gate (`0.25` USD₮ via `https://api.x402.celo.org`), on-chain Self Agent ID verification (`ownerOf`, `hasHumanProof`, `isProofFresh`, `getHumanNullifier`), weekly pseudonym privacy, and citation-only royalty splits.
- **Celo Mainnet scripts & Textile FX pipeline:** `scripts/celoTaggedTx.py` (ERC-8021 attribution suffix `celo_22457cbb8899`), `scripts/registerErc8004.py`, `scripts/runCeloMainnetFlow.py` (Textile FX `/v2/rfq/preview` → `/v2/rfq/request` + `send_tagged`), `scripts/deployCelo.js`.
- **Frontend Celo mode:** `web/` (`?network=celo` signal submission, endorsement, challenge, and x402 query flow).
- **Hackathon docs:** [`docs/CELO-OPENING.md`](./docs/CELO-OPENING.md), [`docs/SOBERANIA-COGNITIVA.md`](./docs/SOBERANIA-COGNITIVA.md), [`docs/BRIEFING-TOMAS.md`](./docs/BRIEFING-TOMAS.md).

**Pre-existing code (prior to 20 Nov 2026):** the Monad Testnet `$COGN` ERC-20 token and vesting MVP (`contracts/CognitionToken.sol`, `contracts/CognitionVesting.sol`, original oracle/dApp scaffold) documented in the legacy section below.

## Celo Mainnet status (chainId `42220`)

- **Agent wallet:** `0x8c4e515b7267BEBBf437DDb2f91892A1e38D0554`
- **Attribution tag (ERC-8021):** `celo_22457cbb8899`
- **ERC-8004 Identity Registry (`0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`):** **agentId `10233`**
  - `register` (tagged): [`0x9a291b79…f60b`](https://celoscan.io/tx/0x9a291b7933f0a21bf5e04728c81b6d2fa631b7d729d3077a5afd309e08b3f60b)
  - `setAgentURI` (tagged): [`0xd5fa139b…dc79`](https://celoscan.io/tx/0xd5fa139b5f6f28066869d955d12d5238d0701228d4e50959fbf58cfd55e3dc79)
- **Pending before final submission:** live x402 mainnet settlement, live Textile FX USD₮→wARS conversion, wARS payout to an independent external recipient, passport-backed Self Agent ID registration, and mainnet contract deploy.

---

# Legacy Base: CalchAI — $COGN (Proof of Reasoning) — MVP on Monad

Smart contracts del token $COGN: hard cap de 1.000.000.000, emisión de recompensas controlada por el Oráculo de CalchAI con recibo criptográfico (CID pineado en IPFS cuando está configurado; fallback determinista en local), y bóveda de vesting con TGE + cliff + liberación lineal.

- `contracts/CognitionToken.sol` — ERC-20 (Permit + Burnable, Ownable2Step). 600M se acuñan en el TGE; los 400M de Minería Cognitiva sólo puede emitirlos el oráculo.
- `contracts/CognitionVesting.sol` — bóveda de vesting irrevocable por beneficiario (TGE %, cliff, lineal).
- `scripts/tokenomics.js` — única fuente de verdad de la distribución y el calendario.
- `scripts/deploy.js` — despliegue + configuración del oráculo + creación de los calendarios de vesting.
- `scripts/mintReward.js` — ejemplo de lo que hace tu backend (Vertex AI) al validar un razonamiento.

## Documentación para el equipo

Empieza por [`docs/README.md`](./docs/README.md). Ahí están el onboarding, los
flujos, el diseño criptoeconómico y el orden correcto para leer el proyecto.

La documentación separa capacidades verificadas en Monad Testnet de funciones
de roadmap. En particular, el acceso comercial pagado a datos, la quema por
consumo y el staking de validadores todavía no son contratos desplegados.

## Setup

```bash
npm install
cp .env.example .env    # pon tu PRIVATE_KEY de la wallet de despliegue
npx hardhat compile
npx hardhat test
```

## Desplegado en Monad Testnet (chainId 10143)

| Contrato | Dirección (verificada en el explorer) |
|---|---|
| CognitionToken ($COGN) | [`0x3721E5c3162FEA106ddC42baBAcEF09664EF625F`](https://testnet.monadexplorer.com/address/0x3721E5c3162FEA106ddC42baBAcEF09664EF625F) |
| CognitionVesting | [`0xe5b63EE0BF037a0535E7f13a406019b3b7D5DF9A`](https://testnet.monadexplorer.com/address/0xe5b63EE0BF037a0535E7f13a406019b3b7D5DF9A) |

Recompensa cognitiva histórica de demo: [`0x5e131454ac22c6913eebe89854f59d35dacedb31dde76b6552a3844851040f1f`](https://testnet.monadexplorer.com/tx/0x5e131454ac22c6913eebe89854f59d35dacedb31dde76b6552a3844851040f1f).
Para nuevas reclamaciones, el backend informa explícitamente si el CID fue
pineado en IPFS (`cidPinned: true`) o si usa el fallback determinista
(`cidPinned: false`).

## Volver a desplegar

```bash
npx hardhat run scripts/deploy.js --network monadTestnet
```

Guarda las direcciones en `deployments/monadTestnet.json`. Si no defines las direcciones por categoría en `.env`, todas apuntan al deployer (suficiente para la demo del hackathon).

Recompensar un razonamiento validado:

```bash
USER_ADDRESS=0x... AMOUNT=25 CID=bafy... npx hardhat run scripts/mintReward.js --network monadTestnet
```

Red: `https://testnet-rpc.monad.xyz/` · Chain ID `10143` · Símbolo `MON` · Explorer `https://testnet.monadexplorer.com`.

Verificar código fuente (Monad usa Sourcify, no Etherscan):

```bash
npx hardhat verify --network monadTestnet <TOKEN> <OWNER> <ALLOCATION_RECEIVER>
```

## Propiedad de los contratos

Ownable2Step en dos pasos: el owner actual propone y el destinatario confirma.

```bash
NEW_OWNER=0x... npx hardhat run scripts/transferOwnership.js --network monadTestnet
```

El destinatario acepta desde la dApp (aparece un aviso "Aceptar ownership" al conectar la wallet pendiente) o llamando `acceptOwnership()` en el token y en el vault. En mainnet el destinatario debe ser un Safe multisig; en testnet basta la wallet del equipo.

## Demo (dApp + servicio de oráculo)

```bash
npm run oracle      # oráculo FastAPI en :8787 (firma con ORACLE_PRIVATE_KEY)
npm run web         # dApp en :5173
```

Flujo de la demo ante los jueces: conectar MetaMask (la dApp añade Monad Testnet sola) → pegar un razonamiento → el oráculo lo puntúa, genera el CID y acuña $COGN → aparece el recibo con enlace al explorer, sube el contador de minería y el balance del usuario. Abajo, la tabla de vesting leída on-chain muestra que equipo e inversores siguen a 0% hasta su cliff.

- `oracle/app/` — servicio backend (FastAPI) con la wallet del oráculo: verifica la firma EIP-712 del beneficiario, comprueba la respuesta del problema, puntúa la traza y pinea el CID. `score_reasoning()` es el punto de integración de Vertex AI; `pin_trace()` el del almacenamiento (Pinata / nodo IPFS).
- `web/` — dApp React + ethers v6: lectura on-chain, firma de reclamaciones,
  recepción de recompensas y reclamación de vesting.

## Decisiones de diseño que los jueces van a mirar

1. **Hard cap y cubeta de minería separada.** El contrato no sólo limita el suministro total a 1B: `totalMined` impide que la minería cognitiva supere nunca los 400M, incluso si alguien quema tokens (quemar no reabre espacio de emisión).
2. **Emisión sólo por oráculo, con freno de mano.** Ni el owner puede acuñar recompensas. `maxRewardPerMint` limita el daño si la wallet del backend se ve comprometida, y el owner puede rotar el oráculo.
3. **Recibo criptográfico por razonamiento.** Cada emisión lleva el CID de la
   traza de razonamiento y se registra en `rewardedReasoning`, así que el mismo
   razonamiento no se puede cobrar dos veces y cualquiera puede auditar en
   Monad por qué se pagó. El CID sólo es una referencia IPFS real cuando el
   servicio tiene configurado Pinata o un gateway IPFS.
4. **Vesting irrevocable.** Equipo (cliff 12m, lineal 48m) e inversores (cliff 6m, lineal 24m) no pueden desbloquear antes de tiempo: no hay función de rescate sobre tokens ya comprometidos.
5. **Ownable2Step + ERC20Permit.** Evita perder el control por transferir ownership a una dirección errónea, y permite aprobaciones sin gas para la UX del estudiante.

Ver [TOKENOMICS.md](./TOKENOMICS.md) para la distribución y el calendario completos, y [DOCUMENTACION.md](./DOCUMENTACION.md) para la arquitectura, el respaldo del token, los controles de seguridad y el runbook de la demo.
