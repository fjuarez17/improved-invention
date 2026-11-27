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

const SAMPLE_SIGNALS = [
  {
    cid: "bafkreihumansignal01arcontext",
    verdictLabel: "Contexto verificado",
    verifiers: 3,
    nullifierPreview: "zk-nullifier:0x9f2a…41c",
    title: "Estado real de tarifas y subsidios residenciales en AMBA",
    body: "Contraste aportado por operadores humanos únicos sobre la publicación oficial del cuadro tarifario N1/N2 frente a resúmenes automatizados que mezclaban categorías.",
    sourceLabel: "Boletín Oficial AR",
    sourceUrl: "https://www.boletinoficial.gob.ar/",
  },
  {
    cid: "bafkreihumansignal02corridor",
    verdictLabel: "Señal de terreno",
    verifiers: 2,
    nullifierPreview: "zk-nullifier:0x4b7e…88d",
    title: "Disponibilidad operativa y tiempos reales de cobro en comercios locales",
    body: "Registro trazable de usuarios reales verificados con Self ZK sobre fricción en pagos digitales y demanda de liquidación instantánea en wARS.",
    sourceLabel: "Fuente pública verificable",
    sourceUrl: "https://celoscan.io",
  },
];

export default function App() {
  const [networkKey, setNetworkKey] = useState(resolveInitialNetwork);
  const [activeTab, setActiveTab] = useState("feed");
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
  const [dividends, setDividends] = useState(null);
  const [showX402, setShowX402] = useState(false);

  const [agentId, setAgentId] = useState("");
  const [humanNullifier, setHumanNullifier] = useState("");
  const [claimSummary, setClaimSummary] = useState("");
  const [claimUrl, setClaimUrl] = useState("");
  const [primarySourceUrl, setPrimarySourceUrl] = useState("");
  const [omissionOrContrast, setOmissionOrContrast] = useState("");
  const [verdictType, setVerdictType] = useState("omission");
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [narrativeResult, setNarrativeResult] = useState(null);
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
    const url = new URL(window.location.href);
    url.searchParams.set("network", nextKey);
    window.history.replaceState({}, "", url.toString());
    if (account) {
      try {
        await switchWalletChain(NETWORKS[nextKey]);
      } catch {
        // user rejected switch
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

  async function submitSignal() {
    if (!account) return connect();
    if (!consentConfirmed) {
      setError("Marcá la convalidación transparente del operador antes de enviar.");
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
        setError(data.error || `HTTP ${res.status}`);
        return;
      }
      setNarrativeResult(data);
      loadDividends();
    } catch (e) {
      setError(
        `Oráculo (${ORACLE_API}) no alcanzable desde el navegador: ${e.message}. Conectá una instancia pública con ?oracle=https://...`
      );
    } finally {
      setBusy(false);
    }
  }

  const x402Preview = JSON.stringify(
    {
      status: "402 Payment Required",
      scheme: "x402-exact",
      network: "celo",
      chainId: 42220,
      asset: CELO_CORRIDOR.usdt,
      priceUsdt: "0.25",
      payTo: CELO_CORRIDOR.agentWallet,
      selfAgentIdRequired: true,
      attributionTag: CELO_CORRIDOR.attributionTag,
      settlementCorridor: "USDt -> Textile FX -> wARS (Ripio)",
    },
    null,
    2
  );

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">HS</div>
          <div>
            <div className="brand-title">HumanSignal</div>
            <div className="brand-sub">Señal Humana Trazable · Cero Bots · Celo</div>
          </div>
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

      <section className="hero">
        <div className="hero-kicker">Celo · Agents Open for Business · Self Agent ID + Stablecoin Corridors</div>
        <h1>
          Señal humana trazable. <mark>Cero bots.</mark>
        </h1>
        <p className="hero-lead">
          Infraestructura abierta en Celo para separar información y narrativas aportadas por{" "}
          <strong>humanos únicos verificados con Self ZK (ERC-8004)</strong> del ruido sintético. Agentes de IA pagan
          vía <strong>x402 en USD₮</strong> por señal humana limpia y lo recaudado se convierte en{" "}
          <strong>wARS (Textile FX)</strong> como micro-dividendo progresivo para quienes aportan contexto.
        </p>
        <div className="pill-row">
          <span className="meta-pill">
            Red: <strong>{net.label} ({net.chainId})</strong>
          </span>
          <span className="meta-pill">
            Tag ERC-8021: <strong className="mono">{CELO_CORRIDOR.attributionTag}</strong>
          </span>
          <span className="meta-pill">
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
          <span className="meta-pill">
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
      </section>

      <section className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">Corredor FX</span>
          <span className="kpi-value">USD₮ → wARS</span>
          <span className="kpi-sub">Textile FX · Ripio Argentina</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Humanos únicos activos</span>
          <span className="kpi-value">{dividends ? dividends.activeVerifiedHumans : "2 (demo)"}</span>
          <span className="kpi-sub">1 humano = 1 humanNullifier (Self ZK)</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Fondo distribuible x402</span>
          <span className="kpi-value">{dividends ? `${dividends.distributableUsdt} USD₮` : "0.25 USD₮ / req"}</span>
          <span className="kpi-sub">Insolvencia imposible: solo lo cobrado</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Tesorería on-chain</span>
          <span className="kpi-value">
            {celoVault ? `${fmt(celoVault.available, 2)} ${net.payoutSymbol}` : "Lista para deploy"}
          </span>
          <span className="kpi-sub">CeloCognitiveDistributor.sol</span>
        </div>
      </section>

      <nav className="tabs" aria-label="Secciones de HumanSignal">
        <button
          type="button"
          className={activeTab === "feed" ? "tab-btn active" : "tab-btn"}
          onClick={() => setActiveTab("feed")}
        >
          1. Feed Humano &amp; x402
        </button>
        <button
          type="button"
          className={activeTab === "submit" ? "tab-btn active" : "tab-btn"}
          onClick={() => setActiveTab("submit")}
        >
          2. Aportar Señal (Self ZK)
        </button>
        <button
          type="button"
          className={activeTab === "corridor" ? "tab-btn active" : "tab-btn"}
          onClick={() => setActiveTab("corridor")}
        >
          3. Corredor wARS &amp; Contratos
        </button>
      </nav>

      {activeTab === "feed" && (
        <section className="panel">
          <h2>Feed de narrativas humanas verificadas (anti-bot)</h2>
          <p className="panel-sub">
            No pretendemos ser un árbitro subjetivo de verdad: certificamos criptográficamente el{" "}
            <strong>origen humano único</strong> y la fuente pública de cada aporte para que los agentes de IA consuman
            señal limpia libre de bots.
          </p>
          <div className="signal-list">
            {SAMPLE_SIGNALS.map((sig) => (
              <article key={sig.cid} className="signal-card">
                <div className="signal-top">
                  <span className="badge-verified">✓ {sig.verifiers} humanos únicos (Self ZK)</span>
                  <span className="badge-tag">{sig.verdictLabel}</span>
                </div>
                <h3 className="signal-title">{sig.title}</h3>
                <p className="signal-body">{sig.body}</p>
                <div className="signal-foot">
                  <span className="mono">{sig.nullifierPreview}</span>
                  <span className="mono">CID: {sig.cid.slice(0, 18)}…</span>
                  <a href={sig.sourceUrl} target="_blank" rel="noreferrer">
                    {sig.sourceLabel} ↗
                  </a>
                </div>
              </article>
            ))}
          </div>

          <div className="x402-box">
            <div className="x402-head">
              <span className="x402-code">GET /celo/narratives/feed · HTTP 402 (x402 + Self Agent ID)</span>
              <button
                type="button"
                className="secondary"
                onClick={() => setShowX402((v) => !v)}
              >
                {showX402 ? "Ocultar payload x402" : "Ver requerimiento x402"}
              </button>
            </div>
            {showX402 && <pre style={{ margin: 0 }}>{x402Preview}</pre>}
          </div>
        </section>
      )}

      {activeTab === "submit" && (
        <section className="panel">
          <h2>Aportar señal humana trazable (opt-in transparente)</h2>
          <p className="panel-sub">
            El propio operador convalida su ejecución con <strong>Self ZK</strong> sin exponer DNI ni datos personales.
            Cuando otro humano único corrobora el aporte, pasa al feed pago x402 y participa del dividendo en{" "}
            <strong>wARS</strong>.
          </p>
          <div className="form-grid">
            <select value={verdictType} onChange={(e) => setVerdictType(e.target.value)}>
              <option value="omission">Contexto / dato público omitido</option>
              <option value="corroborated">Corroboración humana con fuente</option>
              <option value="contradiction">Contraste directo con fuente oficial</option>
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
          <div className="form-grid">
            <input
              value={claimUrl}
              onChange={(e) => setClaimUrl(e.target.value)}
              placeholder="URL de la conversación / narrativa pública (https://...)"
            />
            <input
              value={primarySourceUrl}
              onChange={(e) => setPrimarySourceUrl(e.target.value)}
              placeholder="URL de fuente pública verificable (https://...)"
            />
          </div>
          <div className="form-grid">
            <input
              value={claimSummary}
              onChange={(e) => setClaimSummary(e.target.value)}
              placeholder="Resumen concreto de la narrativa o tema analizado"
            />
          </div>
          <textarea
            rows={4}
            value={omissionOrContrast}
            onChange={(e) => setOmissionOrContrast(e.target.value)}
            placeholder="Aporte humano trazable: qué contexto real o fuente aporta tu verificación (mín. 40 caracteres)."
          />
          <label className="consent-box">
            <input
              type="checkbox"
              checked={consentConfirmed}
              onChange={(e) => setConsentConfirmed(e.target.checked)}
            />
            <span>
              Convalido de forma transparente esta ejecución humana: acepto publicar la traza anonimizada (sin datos
              personales) para verificación cruzada anti-bot y recibir micro-dividendos en wARS por consultas x402.
            </span>
          </label>
          <button className="primary" onClick={submitSignal} disabled={busy}>
            {busy ? "Registrando señal…" : "Convalidar y publicar señal humana"}
          </button>
          {narrativeResult && (
            <div className="result-ok">
              <strong>Señal registrada · estado: {narrativeResult.status}</strong>
              <span className="mono">CID: {narrativeResult.cid}</span>
              <span>
                Requiere {narrativeResult.endorsementsNeeded} validación cruzada de otro humano único (Self ZK) para
                habilitar el cobro x402.
              </span>
            </div>
          )}
        </section>
      )}

      {activeTab === "corridor" && (
        <section className="panel">
          <h2>Corredor Stablecoin Celo Mainnet (USD₮ → Textile FX → wARS)</h2>
          <p className="panel-sub">
            Fórmula insolvencia-imposible: <strong>dividendo = USD₮ recaudado por x402 / humanos activos</strong>,
            convertido a <strong>wARS</strong> de Ripio con sufijo de atribución ERC-8021{" "}
            <span className="mono">{CELO_CORRIDOR.attributionTag}</span>.
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Componente</th>
                  <th>Dirección Celo Mainnet</th>
                  <th>Rol en el flujo</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Agent Wallet (Loops House)</td>
                  <td>
                    <a
                      href={`${explorer}/address/${CELO_CORRIDOR.agentWallet}`}
                      target="_blank"
                      rel="noreferrer"
                      className="mono"
                    >
                      {CELO_CORRIDOR.agentWallet} ↗
                    </a>
                  </td>
                  <td>Receptor x402 (PayTo) y operador ERC-8004</td>
                </tr>
                <tr>
                  <td>Self Agent Registry (ERC-8004)</td>
                  <td>
                    <a
                      href={`${explorer}/address/${net.selfRegistryAddress}`}
                      target="_blank"
                      rel="noreferrer"
                      className="mono"
                    >
                      {net.selfRegistryAddress} ↗
                    </a>
                  </td>
                  <td>Proof-of-Human ZK y anti-Sybil por nullifier</td>
                </tr>
                <tr>
                  <td>USD₮ (Celo Mainnet)</td>
                  <td>
                    <a
                      href={`${explorer}/address/${CELO_CORRIDOR.usdt}`}
                      target="_blank"
                      rel="noreferrer"
                      className="mono"
                    >
                      {CELO_CORRIDOR.usdt} ↗
                    </a>
                  </td>
                  <td>Cobro a agentes compradores vía x402</td>
                </tr>
                <tr>
                  <td>Textile LimitOrderReactor</td>
                  <td>
                    <a
                      href={`${explorer}/address/${CELO_CORRIDOR.textileReactor}`}
                      target="_blank"
                      rel="noreferrer"
                      className="mono"
                    >
                      {CELO_CORRIDOR.textileReactor} ↗
                    </a>
                  </td>
                  <td>Conversión on-chain USD₮ → wARS</td>
                </tr>
                <tr>
                  <td>Ripio wARS (18 dec)</td>
                  <td>
                    <a
                      href={`${explorer}/address/${CELO_CORRIDOR.wARS}`}
                      target="_blank"
                      rel="noreferrer"
                      className="mono"
                    >
                      {CELO_CORRIDOR.wARS} ↗
                    </a>
                  </td>
                  <td>Pago de micro-dividendos locales en Argentina</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div style={{ marginTop: 16 }}>
            <a href={CELO_CORRIDOR.ripioRampUrl} target="_blank" rel="noreferrer">
              <button type="button" className="primary">
                Abrir Ripio Ramp Argentina (wARS) ↗
              </button>
            </a>
          </div>
        </section>
      )}

      <footer>
        <span>HumanSignal · Celo Agents Open for Business</span>
        <div>
          <a href={`${explorer}/address/${CELO_CORRIDOR.agentWallet}`} target="_blank" rel="noreferrer">
            Agent Wallet ({short(CELO_CORRIDOR.agentWallet)})
          </a>
          {" · "}
          <a href="https://github.com/fjuarez17/improved-invention/tree/devin/1795787688-celo-opening" target="_blank" rel="noreferrer">
            GitHub ↗
          </a>
        </div>
      </footer>
    </div>
  );
}
