import { useCallback, useEffect, useMemo, useState } from "react";
import { Contract, JsonRpcProvider, formatEther } from "ethers";
import {
  CELO_CORRIDOR,
  CELO_DISTRIBUTOR_ABI,
  NETWORKS,
  ORACLE_API,
  resolveInitialNetwork,
} from "./config";
import "./App.css";

const fmt = (wei, digits = 2) =>
  Number(formatEther(wei ?? 0n)).toLocaleString("es-AR", {
    maximumFractionDigits: digits,
  });

const short = (addr) => (addr ? `${addr.slice(0, 6)}…${addr.slice(-4)}` : "—");

export default function App() {
  const [networkKey, setNetworkKey] = useState(resolveInitialNetwork);
  const net = NETWORKS[networkKey] || NETWORKS.celo;
  const explorer = net.blockExplorerUrls[0];

  const readProvider = useMemo(() => new JsonRpcProvider(net.rpcUrls[0]), [net]);
  const distributor = useMemo(
    () =>
      net.distributorAddress
        ? new Contract(net.distributorAddress, CELO_DISTRIBUTOR_ABI, readProvider)
        : null,
    [net, readProvider]
  );

  const [account, setAccount] = useState(null);
  const [celoVault, setCeloVault] = useState(null);
  const [agentId, setAgentId] = useState("");
  const [humanNullifier, setHumanNullifier] = useState("");
  const [claimSummary, setClaimSummary] = useState("");
  const [claimUrl, setClaimUrl] = useState("");
  const [primarySourceUrl, setPrimarySourceUrl] = useState("");
  const [omissionOrContrast, setOmissionOrContrast] = useState("");
  const [verdictType, setVerdictType] = useState("contradiction");
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [narrativeResult, setNarrativeResult] = useState(null);
  const [dividends, setDividends] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const loadVault = useCallback(async () => {
    if (!distributor) {
      setCeloVault(null);
      return;
    }
    try {
      const [available, distributed, requireSelf] = await Promise.all([
        distributor.availableBalance(),
        distributor.totalDistributed(),
        distributor.requireSelfProof(),
      ]);
      setCeloVault({ available, distributed, requireSelf });
    } catch {
      setCeloVault(null);
    }
  }, [distributor]);

  const loadDividends = useCallback(async () => {
    try {
      const res = await fetch(`${ORACLE_API}/celo/dividends`);
      if (res.ok) setDividends(await res.json());
    } catch {
      setDividends(null);
    }
  }, []);

  useEffect(() => {
    loadVault();
    loadDividends();
  }, [loadVault, loadDividends]);

  async function switchWalletChain(targetNet) {
    if (!window.ethereum) return;
    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: targetNet.chainIdHex }],
      });
    } catch (e) {
      if (e.code === 4902) {
        await window.ethereum.request({
          method: "wallet_addEthereumChain",
          params: [
            {
              chainId: targetNet.chainIdHex,
              chainName: targetNet.chainName,
              nativeCurrency: targetNet.nativeCurrency,
              rpcUrls: targetNet.rpcUrls,
              blockExplorerUrls: targetNet.blockExplorerUrls,
            },
          ],
        });
      }
    }
  }

  async function switchNetwork(nextKey) {
    if (nextKey === networkKey || !NETWORKS[nextKey]) return;
    setNetworkKey(nextKey);
    setError(null);
    setNarrativeResult(null);
    const url = new URL(window.location.href);
    url.searchParams.set("network", nextKey);
    window.history.replaceState({}, "", url.toString());
    if (account) {
      try {
        await switchWalletChain(NETWORKS[nextKey]);
      } catch {
        // user rejected chain switch
      }
    }
  }

  async function connect() {
    if (!window.ethereum) {
      setError("Necesitás MetaMask, Rabby o una wallet EVM compatible con Celo.");
      return;
    }
    setError(null);
    try {
      await switchWalletChain(net);
      const [addr] = await window.ethereum.request({ method: "eth_requestAccounts" });
      setAccount(addr);
    } catch (e) {
      setError(`No se pudo conectar la wallet: ${e.message}`);
    }
  }

  async function submitNarrativeAudit() {
    if (!account) return connect();
    if (!consentConfirmed) {
      setError("Debés marcar la convalidación transparente del operador antes de enviar.");
      return;
    }
    setBusy(true);
    setError(null);
    setNarrativeResult(null);
    try {
      const res = await fetch(`${ORACLE_API}/celo/narratives/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          user: account,
          agentId: Number(agentId) || 0,
          humanNullifier: humanNullifier.trim(),
          consentConfirmed,
          claimSummary,
          claimUrl,
          primarySourceUrl,
          omissionOrContrast,
          verdictType,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(`Motor Narrativo Celo: ${data.error || `HTTP ${res.status}`}`);
        return;
      }
      setNarrativeResult(data);
      loadDividends();
    } catch (e) {
      setError(
        `Oráculo Celo (${ORACLE_API}): ${e.message}. Conectá una instancia del oráculo con ?oracle=https://...`
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app">
      <header>
        <div>
          <h1>
            CalchAI <span>Celo Data-UBI</span>
          </h1>
          <p className="tagline">
            Motor de Verificación Narrativa Humana · {net.label} · Self ZK (ERC-8004) + x402 USD₮ + Textile FX wARS
          </p>
        </div>
        <div className="header-actions">
          <div className="net-switch" role="group" aria-label="Selector de red Celo">
            {Object.values(NETWORKS).map((n) => (
              <button
                key={n.key}
                type="button"
                className={n.key === networkKey ? "net-btn active" : "net-btn"}
                onClick={() => switchNetwork(n.key)}
              >
                {n.shortLabel}
              </button>
            ))}
          </div>
          <button className="primary" onClick={connect}>
            {account ? short(account) : "Conectar wallet"}
          </button>
        </div>
      </header>

      {error && <div className="error">{error}</div>}

      <section className="panel celo-panel">
        <h2>Trazabilidad de Ejecución Humana → Micro-dividendos en wARS</h2>
        <p className="hint">
          Humanos únicos verificados con <strong>Self ZK (ERC-8004)</strong> auditan narrativas públicas y omisiones con{" "}
          <strong>fuente primaria verificable</strong> y convalidación transparente del operador. Agentes compradores
          pagan en <strong>USD₮ vía x402</strong> y el agente tesorero convierte <strong>USD₮ → wARS (Textile FX)</strong>{" "}
          para repartir micro-dividendos progresivos (insolvencia imposible).
        </p>
        <div className="celo-meta">
          <span>
            Chain ID: <strong>{net.chainId}</strong>
          </span>
          <span>
            Tag ERC-8021: <strong className="mono">{CELO_CORRIDOR.attributionTag}</strong>
          </span>
          <span>
            Agent Wallet:{" "}
            <a
              href={`${explorer}/address/${CELO_CORRIDOR.agentWallet}`}
              target="_blank"
              rel="noreferrer"
              className="mono"
            >
              {short(CELO_CORRIDOR.agentWallet)} ↗
            </a>
          </span>
          <span>
            Self Registry:{" "}
            <a
              href={`${explorer}/address/${net.selfRegistryAddress}`}
              target="_blank"
              rel="noreferrer"
              className="mono"
            >
              {short(net.selfRegistryAddress)} ↗
            </a>
          </span>
        </div>
        {celoVault && (
          <div className="celo-meta" style={{ marginTop: 8 }}>
            <span>Tesorería on-chain: {fmt(celoVault.available, 2)} {net.payoutSymbol}</span>
            <span>Distribuido: {fmt(celoVault.distributed, 2)} {net.payoutSymbol}</span>
            <span>Self ZK obligatorio: {celoVault.requireSelf ? "Sí" : "No"}</span>
          </div>
        )}
      </section>

      <section className="grid">
        <div className="card">
          <span className="label">Corredor FX (Celo Mainnet)</span>
          <strong>USD₮ → wARS</strong>
          <small>Textile LimitOrderReactor ({short(CELO_CORRIDOR.textileReactor)})</small>
        </div>
        <div className="card">
          <span className="label">Humanos verificados activos</span>
          <strong>{dividends ? dividends.activeVerifiedHumans : "0"}</strong>
          <small>Unificados por Self humanNullifier (anti-Sybil)</small>
        </div>
        <div className="card">
          <span className="label">Fondo distribuible x402</span>
          <strong>{dividends ? `${dividends.distributableUsdt} USD₮` : "0 USD₮"}</strong>
          <small>Fórmula: recaudado / humanosActivos</small>
        </div>
        <div className="card">
          <span className="label">Dividendo por humano</span>
          <strong>{dividends ? `${dividends.perHumanDividendUsdt} USD₮` : "0 USD₮"}</strong>
          <small>Liquidado en wARS (Ripio Argentina)</small>
        </div>
      </section>

      <section className="panel">
        <h2>Auditar narrativa pública (evidencia con fuente primaria)</h2>
        <p className="hint">
          Cero opiniones subjetivas: solo se aceptan auditorías con URL pública + fuente primaria independiente +
          validación cruzada de otro humano único (Self ZK) antes de habilitar el feed pago x402 y el dividendo en wARS.
        </p>
        <div className="problem-row">
          <select value={verdictType} onChange={(e) => setVerdictType(e.target.value)}>
            <option value="contradiction">Contradicción (fake news vs. fuente oficial)</option>
            <option value="omission">Omisión verificable (dato oficial no citado)</option>
            <option value="corroborated">Corroborado con fuente primaria</option>
          </select>
          <input
            value={agentId}
            onChange={(e) => setAgentId(e.target.value)}
            placeholder="Self Agent ID (ERC-8004, ej. 101)"
          />
          <input
            value={humanNullifier}
            onChange={(e) => setHumanNullifier(e.target.value)}
            placeholder="Self humanNullifier (ZK, sin DNI)"
          />
        </div>
        <div className="problem-row">
          <input
            value={claimUrl}
            onChange={(e) => setClaimUrl(e.target.value)}
            placeholder="URL de la narrativa pública / post viral (https://...)"
          />
          <input
            value={primarySourceUrl}
            onChange={(e) => setPrimarySourceUrl(e.target.value)}
            placeholder="URL de la fuente primaria verificable (Boletín Oficial, dato público...)"
          />
        </div>
        <div className="problem-row">
          <input
            value={claimSummary}
            onChange={(e) => setClaimSummary(e.target.value)}
            placeholder="Resumen concreto de lo que afirma la narrativa pública"
          />
        </div>
        <textarea
          rows={4}
          value={omissionOrContrast}
          onChange={(e) => setOmissionOrContrast(e.target.value)}
          placeholder="Contraste objetivo: qué dice la narrativa viral vs. qué demuestra exactamente la fuente primaria (mín. 40 caracteres)."
        />
        <label className="consent-box">
          <input
            type="checkbox"
            checked={consentConfirmed}
            onChange={(e) => setConsentConfirmed(e.target.checked)}
          />
          <span>
            Convalido de forma transparente esta ejecución humana: acepto publicar la traza anonimizada (sin datos
            personales) para verificación cruzada y recibir micro-dividendos en wARS cuando agentes compren el feed vía
            x402.
          </span>
        </label>
        <button className="primary" onClick={submitNarrativeAudit} disabled={busy}>
          {busy ? "Registrando auditoría…" : "Convalidar y enviar auditoría narrativa"}
        </button>
        {narrativeResult && (
          <div className="result ok">
            <strong>Auditoría registrada · estado: {narrativeResult.status}</strong>
            <div className="mono">CID: {narrativeResult.cid}</div>
            <div>
              Requiere {narrativeResult.endorsementsNeeded} validación cruzada de otro humano único (Self ZK) para entrar
              al feed pago x402 (USD₮ → wARS).
            </div>
          </div>
        )}
      </section>

      <section className="panel">
        <h2>Contratos y rieles oficiales en Celo Mainnet</h2>
        <div className="celo-meta">
          <span>
            USD₮:{" "}
            <a href={`${explorer}/address/${CELO_CORRIDOR.usdt}`} target="_blank" rel="noreferrer" className="mono">
              {short(CELO_CORRIDOR.usdt)} ↗
            </a>
          </span>
          <span>
            Ripio wARS:{" "}
            <a href={`${explorer}/address/${CELO_CORRIDOR.wARS}`} target="_blank" rel="noreferrer" className="mono">
              {short(CELO_CORRIDOR.wARS)} ↗
            </a>
          </span>
          <span>
            Textile FX:{" "}
            <a
              href={`${explorer}/address/${CELO_CORRIDOR.textileReactor}`}
              target="_blank"
              rel="noreferrer"
              className="mono"
            >
              {short(CELO_CORRIDOR.textileReactor)} ↗
            </a>
          </span>
          <span>
            <a href={CELO_CORRIDOR.ripioRampUrl} target="_blank" rel="noreferrer">
              Cargar wARS vía Ripio AR ↗
            </a>
          </span>
        </div>
      </section>

      <footer>
        <a href={`${explorer}/address/${CELO_CORRIDOR.agentWallet}`} target="_blank" rel="noreferrer">
          Agent Wallet ({short(CELO_CORRIDOR.agentWallet)})
        </a>
        <span>·</span>
        <a href={`${explorer}/address/${net.selfRegistryAddress}`} target="_blank" rel="noreferrer">
          Self ERC-8004 ({short(net.selfRegistryAddress)})
        </a>
        <span>·</span>
        <span>Celo · Agents Open for Business</span>
      </footer>
    </div>
  );
}
