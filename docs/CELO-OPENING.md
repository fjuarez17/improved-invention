# Apertura de CalchAI ($COGN) a Celo — Agents Open for Business

Este documento describe la arquitectura **separada para Celo**, diseñada sin modificar los contratos, despliegues ni flujos existentes de Monad Testnet.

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

2. **Track Stablecoin Corridors (Textile FX / Ripio wARS / USDT):**
   - `CeloCognitiveDistributor` distribuye desde una tesorería ERC-20 prefondeada (`fund()`), haciendo imposible la insolvencia.
   - Acepta cualquier ERC-20 como `PAYOUT_TOKEN_ADDRESS`: en Celo Mainnet apunta por defecto a **USDT nativo (`0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e`)** y puede apuntar a **wARS (Ripio)**, **cUSD** o al propio **$COGN en Celo**.

## 3. Cómo desplegar en Celo

```bash
# 1. Testnet (Celo Sepolia, chainId 11142220)
PRIVATE_KEY=0x... npm run deploy:celo:sepolia

# 2. Mainnet (Celo, chainId 42220) con stablecoin (ej. USDT o wARS)
PRIVATE_KEY=0x... PAYOUT_TOKEN_ADDRESS=0x... npm run deploy:celo
```

Luego copiar `oracle/celo.env.example` a `oracle/oracle.env`, completar las direcciones de `deployments/celo.json`, activar `PINATA_JWT` y levantar el oráculo dedicado para Celo.

## 4. Checklist para submitir antes del 7/12

- [ ] Registrar el agente de CalchAI en **ERC-8004 / Self Agent ID** en Celo Mainnet.
- [ ] Desplegar `CeloCognitiveDistributor` en Celo Mainnet (`npm run deploy:celo`) y fondear tesorería con USDT o wARS.
- [ ] Configurar `PINATA_JWT` en el oráculo de Celo para que `cidPinned: true` sea verificable en IPFS.
- [ ] Ejecutar transacciones reales etiquetadas on-chain en Celo Mainnet y cargar la submission en `loops.house/agents-open-for-business`.
