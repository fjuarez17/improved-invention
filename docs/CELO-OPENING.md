# HumanSignal en Celo — Señal Humana Trazable (Cero Bots) & Data-UBI (wARS)

Esta rama (`devin/1795787688-celo-opening`) está enfocada **100% en Celo** (*Agents Open for Business*), sin dependencias ni vistas de Monad en la dApp.

## 0. Tesis refinada (post-auditoría)

En lugar de premiar acertijos artificiales o actuar como un árbitro subjetivo de "fake news", **HumanSignal** certifica criptográficamente el **origen humano único (cero bots)** sobre narrativas públicas y contexto local, convirtiendo la demanda de agentes IA en **micro-dividendos en stablecoins locales (wARS)**:

1. **Transparencia total en el uso:** cada operador humano convalida explícitamente su ejecución (`consentConfirmed=true` + Self ZK), sin datos personales en servidores ni on-chain.
2. **Evidencia verificable, cero opiniones:** `POST /celo/narratives/submit` exige URL de la narrativa pública + URL independiente de fuente primaria + contraste objetivo.
3. **Validación cruzada anti-Sybil:** `POST /celo/narratives/{cid}/endorse` exige al menos otro humano único (`humanNullifier` distinto; bloquea auto-validación desde otra wallet).
4. **Demanda real vía x402 + Self Agent ID:** `GET /celo/narratives/feed` responde HTTP `402` exigiendo `X-Self-Agent-Id` y pago en **USD₮** a la wallet del agente (`0x8c4e515b7267BEBBf437DDb2f91892A1e38D0554`) con tag ERC-8021 `celo_22457cbb8899`.
5. **Dividendo progresivo insolvencia-imposible:** `GET /celo/dividends` reparte únicamente lo cobrado (`distributableUsdt / activeVerifiedHumans`) convertido **USD₮ → wARS** en **Textile FX**.

## 1. Separación estricta Monad vs. Celo

| Componente | Monad Testnet (intacto) | Celo (nuevo, separado) |
|---|---|---|
| Contratos | `contracts/CognitionToken.sol`, `CognitionVesting.sol` | `contracts/celo/ISelfAgentRegistry.sol`, `contracts/celo/CeloCognitiveDistributor.sol` + port opcional de `CognitionToken` / `CognitionVesting` |
| Deploy | `scripts/deploy.js` → `deployments/monadTestnet.json` | `scripts/deployCelo.js` → `deployments/celoSepolia.json` / `deployments/celo.json` |
| Oráculo | Default `ORACLE_NETWORK=monadTestnet` (`chainId 10143`) | `oracle/celo.env.example` (`celoSepolia` `11142220` / `celo` `42220`) |
| dApp | Default `Monad Testnet` | Selector de red en header (`?network=celoSepolia` / `?network=celo`) |

## 2. Encaje con la hackathon Celo — Agents Open for Business (cierre 7/12)

1. **Track Self Agent ID (ERC-8004 + Proof-of-Human):**
   - `CeloCognitiveDistributor` consulta el registro oficial de Self Agent ID en Celo:
     - **Celo Mainnet (`42220`):** `0xaC3DF9ABf80d0F5c020C06B04Cced27763355944`
     - **Celo Sepolia (`11142220`):** `0x043DaCac8b0771DD5b444bCC88f2f8BBDBEdd379`
   - Verifica on-chain `ownerOf(agentId) == user`, `hasHumanProof(agentId)` e `isProofFresh(agentId)`.
   - Aplica cooldown y tope acumulado por **`humanNullifier`** (no por wallet): un mismo humano con múltiples wallets no puede farmear recompensas.

2. **Track Stablecoin Corridors (Textile FX / Ripio wARS / USD₮):**
   - `CeloCognitiveDistributor` distribuye desde una tesorería ERC-20 prefondeada (`fund()`), haciendo imposible la insolvencia.
   - Direcciones oficiales en Celo Mainnet (`42220`):
     - **USD₮ (6 dec):** `0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e`
     - **wARS Ripio (18 dec):** `0x0DC4F92879B7670e5f4e4e6e3c801D229129D90D`
     - **Textile LimitOrderReactor:** `0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3`
     - **Ripio On-Ramp AR:** `https://ramp.ripio.com/?country=AR&chain=42220&token=WARS&amount=10000&address=0x...`

## 3. Cómo desplegar en Celo

```bash
# 1. Testnet (Celo Sepolia, chainId 11142220)
PRIVATE_KEY=0x... npm run deploy:celo:sepolia

# 2. Mainnet (Celo, chainId 42220) — por defecto usa wARS (Ripio); sobreescribir con PAYOUT_TOKEN_ADDRESS
PRIVATE_KEY=0x... npm run deploy:celo
```

Luego copiar `oracle/celo.env.example` a `oracle/oracle.env`, completar las direcciones de `deployments/celo.json`, pegar el **`ATTRIBUTION_TAG`** de Loops House (obligatorio antes de la primera tx en mainnet), activar `PINATA_JWT` y levantar el oráculo dedicado para Celo.

## 4. Checklist obligatorio para submitir antes del 7/12 (09:00 GMT)

- [x] **Inscribirse en Loops House** (`loops.house/agents-open-for-business`) — tag asignado: **`celo_22457cbb8899`** (codificado automáticamente como sufijo **ERC-8021** en el oráculo: `0x63656c6f5f323234353763626238383939110080218021802180218021802180218021`).
- [x] **Cargar la wallet del agente en Loops House**: `0x8c4e515b7267BEBBf437DDb2f91892A1e38D0554`.
- [x] **Registrar el agente en ERC-8004** (`scripts/registerErc8004.py`): **agentId `10233`** en el Identity Registry `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`. Ambas tx llevan el sufijo ERC-8021 de `celo_22457cbb8899`:
  - `register`: [0x9a291b79…f60b](https://celoscan.io/tx/0x9a291b7933f0a21bf5e04728c81b6d2fa631b7d729d3077a5afd309e08b3f60b)
  - `setAgentURI`: [0xd5fa139b…dc79](https://celoscan.io/tx/0xd5fa139b5f6f28066869d955d12d5238d0701228d4e50959fbf58cfd55e3dc79)
- [ ] **Registrar el Self Agent ID** con pasaporte real (lo tiene que hacer el fundador).
- [ ] **Desplegar en Celo Mainnet** (`npm run deploy:celo`) — solo Celo Mainnet puntúa.
- [ ] **Track Stablecoin Corridors:** ejecutar al menos **1 conversión etiquetada USD₮ → wARS en Textile FX** dentro del flujo real y pagar **wARS a un usuario independiente fuera del equipo** (wallet no fondeada por vos).
- [ ] **Track Self Agent ID:** exponer el servicio con cobro/acceso gated por **Self Agent ID + x402** y registrar la dirección `PayTo` del vendedor x402 en Loops House.
- [ ] **Caso real con usuario nombrado:** definir 1 usuario o institución concreta (ej. estudiantes/docentes evaluando trazas de razonamiento en Argentina) y llegar al **AskBots review del viernes 4/12** con el repo público listo.
