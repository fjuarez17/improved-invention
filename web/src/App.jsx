import { useCallback, useEffect, useMemo, useState } from "react";
import { BrowserProvider, Contract, JsonRpcProvider, formatEther, formatUnits, parseUnits } from "ethers";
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

function detectClientPii(text) {
  const alerts = [];
  if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(text)) {
    alerts.push("posible correo electrónico");
  }
  if (/\b(?:\+?54\s?9?\s?)?(?:11|\d{3,4})[\s-]?\d{3,4}[\s-]?\d{4}\b/.test(text)) {
    alerts.push("posible teléfono");
  }
  if (/\b\d{2}\.?\d{3}\.?\d{3}\b/.test(text)) {
    alerts.push("posible DNI");
  }
  return alerts;
}

const SAMPLE_SIGNALS = [
  {
    cid: "bafkreihumansignal01arcontext",
    verdictLabel: "Dato con fuente oficial",
    verifiers: 3,
    nullifierPreview: "epc_9f2a7c84b10e (seudónimo semanal)",
    title: "Estado real de tarifas y subsidios residenciales en AMBA",
    body: "Contraste aportado por operadores humanos únicos sobre la publicación oficial del cuadro tarifario N1/N2 frente a resúmenes automatizados que mezclaban categorías.",
    sourceLabel: "Boletín Oficial AR",
    sourceUrl: "https://www.boletinoficial.gob.ar/",
  },
  {
    cid: "bafkreihumansignal02corridor",
    verdictLabel: "Observación directa",
    verifiers: 2,
    nullifierPreview: "epc_4b7e12d93a6f (seudónimo semanal)",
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
  const [walletBalances, setWalletBalances] = useState(null);
  const [walletNote, setWalletNote] = useState(null);
  const [fundingBusy, setFundingBusy] = useState(false);
  const [celoVault, setCeloVault] = useState(null);
  const [dividends, setDividends] = useState(null);
  const [showX402, setShowX402] = useState(false);

  const [agentId, setAgentId] = useState("");
  const [humanNullifier, setHumanNullifier] = useState("");
  const [signalType, setSignalType] = useState("source_contrast");
  const [topic, setTopic] = useState("tarifas");
  const [claimSummary, setClaimSummary] = useState("");
  const [claimUrl, setClaimUrl] = useState("");
  const [primarySourceUrl, setPrimarySourceUrl] = useState("");
  const [omissionOrContrast, setOmissionOrContrast] = useState("");
  const [allowConsultation, setAllowConsultation] = useState(true);
  const [allowTraining, setAllowTraining] = useState(false);
  const [allowRedistribution, setAllowRedistribution] = useState(false);
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [narrativeResult, setNarrativeResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const clientPiiAlerts = useMemo(
    () => detectClientPii(`${claimSummary} ${omissionOrContrast}`),
    [claimSummary, omissionOrContrast]
  );

  const loadVault = useCallback(async () => {
    if (!distributor) {
      setCeloVault(null);
      return;
    }
    try {
      const [available, distributed] = await Promise.all([
        distributor.unallocatedBalance(),
        distributor.totalClaimed(),
      ]);
      setCeloVault({ available, distributed });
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

  const loadWalletBalances = useCallback(async (addr) => {
    if (!addr) {
      setWalletBalances(null);
      return;
    }
    try {
      const celoProvider = new JsonRpcProvider(NETWORKS.celo.rpcUrls[0]);
      const erc20Abi = ["function balanceOf(address) view returns (uint256)"];
      const usdtContract = new Contract(CELO_CORRIDOR.usdt, erc20Abi, celoProvider);
      const warsContract = new Contract(CELO_CORRIDOR.wARS, erc20Abi, celoProvider);
      const [celoBal, usdtBal, warsBal] = await Promise.all([
        celoProvider.getBalance(addr),
        usdtContract.balanceOf(addr),
        warsContract.balanceOf(addr),
      ]);
      setWalletBalances({
        celo: Number(formatEther(celoBal)).toFixed(4),
        usdt: Number(formatUnits(usdtBal, 6)).toFixed(2),
        wars: Number(formatEther(warsBal)).toFixed(2),
      });
    } catch {
      setWalletBalances(null);
    }
  }, []);

  useEffect(() => {
    if (account) loadWalletBalances(account);
  }, [account, loadWalletBalances]);

  async function addTokenToMetaMask(symbol, address, decimals) {
    if (!window.ethereum) {
      setError("Necesitás MetaMask o una wallet EVM instalada para agregar el token.");
      return;
    }
    setError(null);
    setWalletNote(null);
    try {
      await switchWalletChain(NETWORKS.celo);
      await window.ethereum.request({
        method: "wallet_watchAsset",
        params: {
          type: "ERC20",
          options: { address, symbol, decimals },
        },
      });
      setWalletNote(`Token ${symbol} agregado en MetaMask (Celo Mainnet).`);
    } catch (e) {
      setError(`No se pudo agregar ${symbol}: ${e.message}`);
    }
  }

  async function copyText(label, value) {
    try {
      await navigator.clipboard.writeText(value);
      setWalletNote(`${label} copiado: ${value}`);
    } catch {
      setWalletNote(`${label}: ${value}`);
    }
  }

  async function sendUsdtToAgent(amountStr = "1.50") {
    if (!window.ethereum) {
      setError("Necesitás MetaMask para enviar USD₮ en Celo Mainnet.");
      return;
    }
    setFundingBusy(true);
    setError(null);
    setWalletNote(null);
    try {
      await switchWalletChain(NETWORKS.celo);
      const provider = new BrowserProvider(window.ethereum);
      const signer = await provider.getSigner();
      const addr = await signer.getAddress();
      setAccount(addr);
      const usdt = new Contract(
        CELO_CORRIDOR.usdt,
        ["function transfer(address to, uint256 value) returns (bool)"],
        signer
      );
      const tx = await usdt.transfer(CELO_CORRIDOR.agentWallet, parseUnits(amountStr, 6));
      setWalletNote(`Transferencia de ${amountStr} USD₮ enviada (${short(tx.hash)}). Esperando confirmación…`);
      await tx.wait();
      setWalletNote(`Confirmado: ${amountStr} USD₮ acreditados en la wallet del agente (${short(tx.hash)}).`);
      loadWalletBalances(addr);
    } catch (e) {
      setError(`No se pudo enviar ${amountStr} USD₮: ${e.shortMessage || e.message}`);
    } finally {
      setFundingBusy(false);
    }
  }

  const metamaskDeepLink =
    typeof window !== "undefined"
      ? `https://link.metamask.io/dapp/${window.location.host}${window.location.pathname}${window.location.search}`
      : "https://link.metamask.io/dapp/calchai-cogn-celo.vercel.app/?network=celo";
  const hasInjectedWallet = typeof window !== "undefined" && Boolean(window.ethereum);

  async function connect() {
    if (!window.ethereum) {
      setError(
        "En celular, tocá «Abrir en MetaMask Mobile» para abrir esta página dentro del navegador de MetaMask y conectar tu wallet."
      );
      return;
    }
    setError(null);
    setWalletNote(null);
    try {
      await switchWalletChain(net);
      const [addr] = await window.ethereum.request({ method: "eth_requestAccounts" });
      setAccount(addr);
      loadWalletBalances(addr);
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
      const res = await fetch(`${ORACLE_API}/celo/signals/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          user: account,
          agentId: Number(agentId) || 0,
          humanNullifier: humanNullifier.trim(),
          consentConfirmed,
          signalType,
          topic,
          region: "AR",
          claimSummary,
          claimUrl,
          primarySourceUrl,
          omissionOrContrast,
          permissions: {
            consultation: allowConsultation,
            training: allowTraining,
            redistribution: allowRedistribution,
          },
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
          <span className="kpi-label">Tesorería on-chain (Pull-Claim)</span>
          <span className="kpi-value">
            {celoVault ? `${fmt(celoVault.available, 2)} ${net.payoutSymbol}` : "Lista para deploy"}
          </span>
          <span className="kpi-sub">HumanSignalEscrow.sol (wARS 18 dec)</span>
        </div>
      </section>

      <section className="wallet-card" aria-label="Conexión MetaMask y fondeo USD₮ en Celo Mainnet">
        <div className="wallet-card-head">
          <div>
            <div className="wallet-kicker">METAMASK · CELO MAINNET (42220)</div>
            <h2 className="wallet-title">Conectar tu wallet y conseguir el USD₮ de prueba</h2>
          </div>
          <div className="wallet-btn-row">
            {hasInjectedWallet ? (
              <button type="button" className="primary" onClick={connect}>
                {account ? `Conectada: ${short(account)}` : "Conectar MetaMask a Celo"}
              </button>
            ) : (
              <a className="primary link-primary" href={metamaskDeepLink}>
                Abrir en MetaMask Mobile ↗
              </a>
            )}
          </div>
        </div>

        <div className="wallet-grid">
          <div className="wallet-step">
            <div className="wallet-step-num">1. Red y tokens en MetaMask</div>
            <p className="wallet-step-desc">
              {account && walletBalances
                ? `Saldo en Celo Mainnet: ${walletBalances.celo} CELO · ${walletBalances.usdt} USD₮ · ${walletBalances.wars} wARS`
                : "Conectá MetaMask para configurar Celo Mainnet automáticamente y ver tus saldos."}
            </p>
            <div className="wallet-btn-row">
              <button
                type="button"
                className="secondary-btn"
                onClick={() => addTokenToMetaMask("USD₮", CELO_CORRIDOR.usdt, 6)}
              >
                + Agregar USD₮
              </button>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => addTokenToMetaMask("wARS", CELO_CORRIDOR.wARS, 18)}
              >
                + Agregar wARS
              </button>
            </div>
          </div>

          <div className="wallet-step">
            <div className="wallet-step-num">2. Conseguir el dólar (USD₮) en Celo</div>
            <p className="wallet-step-desc">
              Usá el faucet oficial del hackatón o cargá en pesos por Ripio. Textile FX requiere mínimo{" "}
              <strong>1,00 USD₮</strong> (ideal <strong>1,50 USD₮</strong>).
            </p>
            <div className="wallet-btn-row">
              <a
                className="link-btn"
                href="https://app.faucetdrops.io/faucet/celo-agentic-hackathons-usdt-c654"
                target="_blank"
                rel="noreferrer"
              >
                Faucet USD₮ (código QXO4ND) ↗
              </a>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => copyText("Código faucet USD₮", "QXO4ND")}
              >
                Copiar QXO4ND
              </button>
              <a
                className="link-btn"
                href="https://app.faucetdrops.io/faucet/celo-agentic-hackathons-celo-3585"
                target="_blank"
                rel="noreferrer"
              >
                Faucet CELO (PM2M4C) ↗
              </a>
              <a className="link-btn" href={CELO_CORRIDOR.ripioRampUrl} target="_blank" rel="noreferrer">
                Ripio On-Ramp AR ↗
              </a>
            </div>
          </div>

          <div className="wallet-step">
            <div className="wallet-step-num">3. Fondear la wallet del agente para probar</div>
            <p className="wallet-step-desc">
              Destino: <span className="mono">{CELO_CORRIDOR.agentWallet}</span>
            </p>
            <div className="wallet-btn-row">
              <button
                type="button"
                className="primary"
                disabled={fundingBusy}
                onClick={() => sendUsdtToAgent("1.50")}
              >
                {fundingBusy ? "Enviando…" : "Enviar 1,50 USD₮ al agente"}
              </button>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => copyText("Wallet del agente", CELO_CORRIDOR.agentWallet)}
              >
                Copiar dirección
              </button>
            </div>
          </div>
        </div>

        {walletNote && <div className="wallet-note">{walletNote}</div>}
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
              <span className="x402-code">GET /celo/signals/query?topic=tarifas · HTTP 402 (Pay-on-Query x402 + Self)</span>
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
          <h2>Aportar señal humana estructurada (privacidad protegida)</h2>
          <p className="panel-sub">
            Elegí qué tipo de aporte hacés. Tu identidad real y tu <strong>humanNullifier</strong> nunca se suben al
            texto público en IPFS (se usa un seudónimo semanal). Cobrás en <strong>wARS</strong> solo cuando un agente
            consulta tu aporte vía x402.
          </p>
          <div className="form-grid">
            <select value={signalType} onChange={(e) => setSignalType(e.target.value)}>
              <option value="direct_observation">Observación directa (lo constaté en persona)</option>
              <option value="source_contrast">Dato con fuente oficial / contraste documental</option>
              <option value="interpretive_criterion">Criterio interpretativo (regla o lectura experta)</option>
              <option value="hypothesis">Análisis / opinión (marcado como no fáctico)</option>
            </select>
            <input
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Tema (ej. tarifas, comercios, transporte)"
            />
            <input
              value={agentId}
              onChange={(e) => setAgentId(e.target.value)}
              placeholder="Self Agent ID (ERC-8004, ej. 101)"
            />
            <input
              value={humanNullifier}
              onChange={(e) => setHumanNullifier(e.target.value)}
              placeholder="Self humanNullifier (privado, no va a IPFS)"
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
          {clientPiiAlerts.length > 0 && (
            <div className="error">
              Alerta de privacidad local: tu texto contiene {clientPiiAlerts.join(", ")}. Borrá esos datos personales
              antes de publicar en IPFS.
            </div>
          )}
          <div className="form-grid">
            <label className="consent-box">
              <input
                type="checkbox"
                checked={allowConsultation}
                onChange={(e) => setAllowConsultation(e.target.checked)}
              />
              <span>Permitir consulta paga por agentes (x402)</span>
            </label>
            <label className="consent-box">
              <input
                type="checkbox"
                checked={allowTraining}
                onChange={(e) => setAllowTraining(e.target.checked)}
              />
              <span>Permitir uso para entrenamiento de IA</span>
            </label>
            <label className="consent-box">
              <input
                type="checkbox"
                checked={allowRedistribution}
                onChange={(e) => setAllowRedistribution(e.target.checked)}
              />
              <span>Permitir redistribución</span>
            </label>
          </div>
          <label className="consent-box">
            <input
              type="checkbox"
              checked={consentConfirmed}
              onChange={(e) => setConsentConfirmed(e.target.checked)}
            />
            <span>
              Convalido de forma transparente esta ejecución humana: acepto publicar la traza con seudónimo semanal (sin
              datos personales ni nullifier en IPFS) y acumular regalías en wARS cuando agentes consulten mi aporte vía
              x402.
            </span>
          </label>
          <button className="primary" onClick={submitSignal} disabled={busy}>
            {busy ? "Registrando señal…" : "Convalidar y publicar señal humana"}
          </button>
          {narrativeResult && (
            <div className="result-ok">
              <strong>Señal registrada · estado: {narrativeResult.status}</strong>
              <span className="mono">CID: {narrativeResult.cid}</span>
              <span className="mono">Seudónimo IPFS: {narrativeResult.authorCommitment}</span>
              <span>
                Nace en PENDING (cuesta $0). Al ser corroborada por otro humano único pasa a ELIGIBLE y cobra en wARS
                cada vez que sea consultada vía x402.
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
