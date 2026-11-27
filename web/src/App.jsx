import { useCallback, useEffect, useMemo, useState } from "react";
import { BrowserProvider, Contract, JsonRpcProvider, formatEther } from "ethers";
import {
  CELO_DISTRIBUTOR_ABI,
  NETWORKS,
  ORACLE_API,
  TOKEN_ABI,
  VESTING_ABI,
  resolveInitialNetwork,
} from "./config";
import "./App.css";

const LOG_CHUNK = 100;
const LOG_LOOKBACK = 2000;

async function sequential(calls) {
  const out = [];
  for (const call of calls) out.push(await call());
  return out;
}
const fmt = (v, digits = 2) =>
  Number(formatEther(v)).toLocaleString("en-US", { maximumFractionDigits: digits });
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;

const SAMPLE = `Para calcular la derivada de f(x) = x^2 * ln(x):
1. Identifico un producto de dos funciones, u = x^2 y v = ln(x).
2. Aplico la regla del producto: f' = u'v + uv'.
3. Derivo cada parte: u' = 2x y v' = 1/x.
4. Sustituyo: f' = 2x*ln(x) + x^2*(1/x).
5. Simplifico el segundo termino: x^2/x = x.
Por lo tanto f'(x) = 2x*ln(x) + x, y el dominio sigue siendo x > 0.`;

function Stat({ label, value, sub }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <strong className="stat-value">{value}</strong>
      {sub && <span className="stat-sub">{sub}</span>}
    </div>
  );
}

export default function App() {
  const [networkKey, setNetworkKey] = useState(resolveInitialNetwork);
  const net = NETWORKS[networkKey];
  const explorer = net.blockExplorerUrls[0];

  const [account, setAccount] = useState(null);
  const [stats, setStats] = useState(null);
  const [celoVault, setCeloVault] = useState(null);
  const [balance, setBalance] = useState(null);
  const [schedules, setSchedules] = useState([]);
  const [rewards, setRewards] = useState([]);
  const [reasoning, setReasoning] = useState(SAMPLE);
  const [problems, setProblems] = useState([]);
  const [problemId, setProblemId] = useState("");
  const [answer, setAnswer] = useState("");
  const [agentId, setAgentId] = useState("");
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [pendingOwner, setPendingOwner] = useState(null);

  const readProvider = useMemo(
    () =>
      new JsonRpcProvider(net.rpcUrls[0], net.chainId, {
        batchMaxCount: 1,
        staticNetwork: true,
      }),
    [net],
  );

  const token = useMemo(
    () => (net.tokenAddress ? new Contract(net.tokenAddress, TOKEN_ABI, readProvider) : null),
    [net.tokenAddress, readProvider],
  );
  const vesting = useMemo(
    () => (net.vestingAddress ? new Contract(net.vestingAddress, VESTING_ABI, readProvider) : null),
    [net.vestingAddress, readProvider],
  );
  const distributor = useMemo(
    () =>
      net.distributorAddress
        ? new Contract(net.distributorAddress, CELO_DISTRIBUTOR_ABI, readProvider)
        : null,
    [net.distributorAddress, readProvider],
  );

  const loadStats = useCallback(async () => {
    if (!token || !vesting) {
      setStats(null);
      setSchedules([]);
      setPendingOwner(null);
      setCeloVault(null);
      return;
    }

    const [maxSupply, totalSupply, mining, mined, oracle, maxReward] = await sequential([
      () => token.MAX_SUPPLY(),
      () => token.totalSupply(),
      () => token.MINING_ALLOCATION(),
      () => token.totalMined(),
      () => token.oracleAddress(),
      () => token.maxRewardPerMint(),
    ]);
    setStats({ maxSupply, totalSupply, mining, mined, oracle, maxReward });
    setPendingOwner(await token.pendingOwner());

    const count = Number(await vesting.scheduleCount());
    const list = [];
    for (let id = 0; id < count; id++) {
      const [s, vested, releasable] = await sequential([
        () => vesting.getSchedule(id),
        () => vesting.vestedAmount(id),
        () => vesting.releasableAmount(id),
      ]);
      list.push({ id, s, vested, releasable });
    }
    setSchedules(list);

    if (distributor) {
      const [available, distributed, requireSelf] = await sequential([
        () => distributor.availableBalance(),
        () => distributor.totalDistributed(),
        () => distributor.requireSelfProof(),
      ]);
      setCeloVault({ available, distributed, requireSelf });
    } else {
      setCeloVault(null);
    }
  }, [token, vesting, distributor]);

  const loadRewards = useCallback(async () => {
    if (!token) {
      setRewards([]);
      return;
    }
    const latest = await readProvider.getBlockNumber();
    const filter = token.filters.CognitiveRewardMinted();
    const found = [];
    for (let to = latest; to > latest - LOG_LOOKBACK && found.length < 8; to -= LOG_CHUNK) {
      const from = Math.max(0, to - LOG_CHUNK + 1);
      try {
        found.push(...(await token.queryFilter(filter, from, to)).reverse());
      } catch {
        break;
      }
    }
    setRewards(found.slice(0, 8));
  }, [readProvider, token]);

  useEffect(() => {
    fetch(`${ORACLE_API}/problems`)
      .then((r) => r.json())
      .then((d) => setProblems(d.problems ?? []))
      .catch(() => setProblems([]));
  }, []);

  useEffect(() => {
    setError(null);
    setResult(null);
    loadStats().catch((e) => setError(e.message));
    loadRewards().catch(() => {});
    const timer = setInterval(() => loadStats().catch(() => {}), 15000);
    return () => clearInterval(timer);
  }, [loadStats, loadRewards]);

  const loadBalance = useCallback(
    async (address) => {
      if (!token) {
        setBalance(null);
        return;
      }
      setBalance(await token.balanceOf(address));
    },
    [token],
  );

  useEffect(() => {
    if (account) loadBalance(account).catch(() => setBalance(null));
  }, [account, loadBalance]);

  async function switchNetwork(targetKey) {
    setNetworkKey(targetKey);
    const target = NETWORKS[targetKey];
    if (window.ethereum && account) {
      const provider = new BrowserProvider(window.ethereum);
      try {
        await provider.send("wallet_switchEthereumChain", [{ chainId: target.chainIdHex }]);
      } catch {
        try {
          await provider.send("wallet_addEthereumChain", [
            {
              chainId: target.chainIdHex,
              chainName: target.chainName,
              nativeCurrency: target.nativeCurrency,
              rpcUrls: target.rpcUrls,
              blockExplorerUrls: target.blockExplorerUrls,
            },
          ]);
        } catch {
          // User can switch manually in wallet
        }
      }
    }
  }

  async function connect() {
    setError(null);
    if (!window.ethereum) {
      setError("Instala MetaMask (o Valora / MiniPay en Celo) para conectar tu wallet.");
      return;
    }
    const provider = new BrowserProvider(window.ethereum);
    const [address] = await provider.send("eth_requestAccounts", []);
    try {
      await provider.send("wallet_switchEthereumChain", [{ chainId: net.chainIdHex }]);
    } catch {
      await provider.send("wallet_addEthereumChain", [
        {
          chainId: net.chainIdHex,
          chainName: net.chainName,
          nativeCurrency: net.nativeCurrency,
          rpcUrls: net.rpcUrls,
          blockExplorerUrls: net.blockExplorerUrls,
        },
      ]);
    }
    setAccount(address);
    loadBalance(address);
  }

  async function submitReasoning() {
    if (!account) return connect();
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const claim = await (
        await fetch(`${ORACLE_API}/claim-payload`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            user: account,
            reasoning,
            problemId: problemId || null,
            answer: problemId ? answer : null,
          }),
        })
      ).json();
      const { domain, types, message } = claim.typedData;
      const signer = await new BrowserProvider(window.ethereum).getSigner();
      const signature = await signer.signTypedData(domain, types, message);

      const res = await fetch(`${ORACLE_API}/evaluate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          user: account,
          reasoning,
          nonce: claim.nonce,
          signature,
          problemId: problemId || null,
          answer: problemId ? answer : null,
          agentId: net.isCelo && agentId.trim() !== "" ? Number(agentId) : null,
        }),
      });
      const data = await res.json();
      if (res.status === 409 && data.cid) {
        setResult({
          ...data,
          reason:
            "Esta traza ya fue recompensada on-chain (CID duplicado): edita el razonamiento para generar uno nuevo.",
        });
        return;
      }
      if (!res.ok) {
        setError(`Oráculo: ${data.reason || data.error || `HTTP ${res.status}`}`);
        return;
      }
      setResult(data);
      await loadStats();
      await loadBalance(account);
      await loadRewards();
    } catch (e) {
      setError(`Oráculo: ${e.message}. ¿Está corriendo \`npm run oracle\`?`);
    } finally {
      setBusy(false);
    }
  }

  async function acceptOwnership() {
    if (!net.tokenAddress || !net.vestingAddress) return;
    setError(null);
    try {
      const signer = await new BrowserProvider(window.ethereum).getSigner();
      await (await new Contract(net.tokenAddress, TOKEN_ABI, signer).acceptOwnership()).wait();
      await (await new Contract(net.vestingAddress, VESTING_ABI, signer).acceptOwnership()).wait();
      await loadStats();
    } catch (e) {
      setError(`No se pudo aceptar el ownership: ${e.shortMessage || e.message}`);
    }
  }

  async function claim(id) {
    if (!net.vestingAddress) return;
    const provider = new BrowserProvider(window.ethereum);
    const contract = new Contract(net.vestingAddress, VESTING_ABI, await provider.getSigner());
    await (await contract.release(id)).wait();
    await loadStats();
  }

  const minedPct = stats ? Number((stats.mined * 10000n) / stats.mining) / 100 : 0;

  return (
    <div className="app">
      <header>
        <div>
          <h1>
            CalchAI <span>$COGN</span>
          </h1>
          <p className="tagline">
            Proof of Reasoning · {net.label}
            {net.isCelo ? " · Self Agent ID (ERC-8004) + Stablecoin Corridors" : " · Monad MVP"}
          </p>
        </div>
        <div className="header-actions">
          <div className="net-switch" role="group" aria-label="Selector de red">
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

      {net.isCelo && (
        <section className="panel celo-panel">
          <h2>Apertura a Celo · Agents Open for Business</h2>
          <p className="hint">
            Despliegue separado de Monad. Combina <strong>Self Agent ID (ERC-8004 + Proof-of-Human ZK)</strong> para
            frenar granjas Sybil por humano único y <strong>CeloCognitiveDistributor</strong> para liquidar en{" "}
            <strong>{net.payoutSymbol}</strong> desde tesorería prefondeada (sin insolvencia).
          </p>
          <div className="celo-meta">
            <span>
              Chain ID: <strong>{net.chainId}</strong>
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
            <span>
              Estado:{" "}
              <strong>
                {net.tokenAddress
                  ? "Desplegado en Celo"
                  : "Listo para deploy (npm run deploy:celo:sepolia / deploy:celo)"}
              </strong>
            </span>
          </div>
          {celoVault && (
            <div className="celo-meta" style={{ marginTop: 8 }}>
              <span>Tesorería disponible: {fmt(celoVault.available, 2)}</span>
              <span>Distribuido: {fmt(celoVault.distributed, 2)}</span>
              <span>Self ZK obligatorio: {celoVault.requireSelf ? "Sí" : "No"}</span>
            </div>
          )}
        </section>
      )}

      {account && pendingOwner && account.toLowerCase() === pendingOwner.toLowerCase() && (
        <div className="result warn">
          <strong>Tienes el ownership pendiente de aceptar</strong>
          <div>Ownable2Step: confirma para tomar el control del token y del vault de vesting.</div>
          <button className="primary" onClick={acceptOwnership}>
            Aceptar ownership
          </button>
        </div>
      )}

      <section className="grid">
        <Stat
          label="Hard cap"
          value={stats ? `${fmt(stats.maxSupply, 0)} COGN` : net.tokenAddress ? "…" : "1,000,000,000 COGN"}
          sub="inmutable en el contrato"
        />
        <Stat
          label="Supply actual"
          value={stats ? `${fmt(stats.totalSupply, 0)} COGN` : net.tokenAddress ? "…" : "Sin desplegar aún"}
          sub={net.isCelo ? "aislado de Monad" : "600M TGE + minado"}
        />
        <Stat
          label="Minería cognitiva"
          value={stats ? `${fmt(stats.mined, 2)} / ${fmt(stats.mining, 0)}` : net.tokenAddress ? "…" : "0 / 400,000,000"}
          sub={net.isCelo ? "validado con Self ZK + CID" : "sólo se emite con razonamiento validado"}
        />
        <Stat
          label="Tu balance"
          value={
            balance !== null
              ? `${fmt(balance, 4)} COGN`
              : account
                ? net.tokenAddress
                  ? "…"
                  : "—"
                : "conecta tu wallet"
          }
        />
      </section>

      <div className="bar">
        <div className="bar-fill" style={{ width: `${Math.max(minedPct, 0.5)}%` }} />
        <span>{minedPct.toFixed(4)}% de los 400M minados</span>
      </div>

      <section className="panel">
        <h2>1 · Gana recompensas razonando ({net.shortLabel})</h2>
        <p className="hint">
          Firmas la traza con tu wallet (EIP-712, sin gas) y el oráculo sólo recompensa a quien firma.
          {stats?.oracle && (
            <>
              {" "}
              Oráculo on-chain:{" "}
              <a href={`${explorer}/address/${stats.oracle}`} target="_blank" rel="noreferrer">
                {short(stats.oracle)}
              </a>
              .
            </>
          )}{" "}
          Resolver un problema con respuesta verificable paga hasta 10× más que una traza libre.
        </p>
        <div className="problem-row">
          <select value={problemId} onChange={(e) => setProblemId(e.target.value)}>
            <option value="">Traza libre (recompensa simbólica)</option>
            {problems.map((p) => (
              <option key={p.id} value={p.id}>
                {p.statement}
              </option>
            ))}
          </select>
          {problemId && (
            <input
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder="Respuesta final (se verifica)"
            />
          )}
          {net.isCelo && (
            <input
              value={agentId}
              onChange={(e) => setAgentId(e.target.value)}
              placeholder="Self Agent ID (ERC-8004, ej. 9822)"
            />
          )}
        </div>
        <textarea rows={10} value={reasoning} onChange={(e) => setReasoning(e.target.value)} />
        <button className="primary" onClick={submitReasoning} disabled={busy}>
          {busy ? "Evaluando razonamiento…" : `Enviar al oráculo (${net.shortLabel})`}
        </button>

        {result && (
          <div className={result.rewarded ? "result ok" : "result warn"}>
            {result.rewarded ? (
              <>
                <strong>
                  Score {result.score}/100 → {result.amount} {net.isCelo ? net.payoutSymbol : "COGN"}
                </strong>
                <div>
                  {result.answerVerified
                    ? "Respuesta verificada objetivamente"
                    : "Traza libre: sin respuesta verificable, recompensa reducida"}
                </div>
                <div className="mono">
                  CID: {result.cid}{" "}
                  {result.cidPinned ? (
                    <a href={result.cidUrl} target="_blank" rel="noreferrer">
                      (pinneado en IPFS ↗)
                    </a>
                  ) : (
                    "(hash determinista: aún sin pinning IPFS configurado)"
                  )}
                </div>
                <a href={result.explorer} target="_blank" rel="noreferrer">
                  Ver recibo en el explorer ↗
                </a>
              </>
            ) : (
              <>
                <strong>Score {result.score}/100 — sin recompensa</strong>
                <div>{result.reason}</div>
              </>
            )}
          </div>
        )}
      </section>

      <section className="panel">
        <h2>2 · Vesting: nadie puede hacer dump</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Categoría</th>
                <th>Total</th>
                <th>Desbloqueado</th>
                <th>Reclamable</th>
                <th>Cliff</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {schedules.map(({ id, s, vested, releasable }) => {
                const cliffEnd = new Date((Number(s.start) + Number(s.cliff)) * 1000);
                return (
                  <tr key={id}>
                    <td>{s.category}</td>
                    <td>{fmt(s.total, 0)}</td>
                    <td>
                      {fmt(vested, 0)}{" "}
                      <span className="muted">({((Number(vested) / Number(s.total)) * 100).toFixed(1)}%)</span>
                    </td>
                    <td>{fmt(releasable, 0)}</td>
                    <td>{cliffEnd.toLocaleDateString("es-ES")}</td>
                    <td>
                      <button disabled={releasable === 0n || !account} onClick={() => claim(id)}>
                        Reclamar
                      </button>
                    </td>
                  </tr>
                );
              })}
              {schedules.length === 0 && (
                <tr>
                  <td colSpan={6} className="muted">
                    {net.tokenAddress
                      ? "Cargando calendarios on-chain…"
                      : `Calendarios pendientes de despliegue en ${net.label}.`}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <h2>3 · Recibos de razonamiento recientes</h2>
        <ul className="rewards">
          {rewards.map((log) => (
            <li key={log.transactionHash}>
              <span className="mono">{short(log.args[0])}</span>
              <span>{fmt(log.args[1], 2)} COGN</span>
              <span className="mono cid">{log.args[2].slice(0, 22)}…</span>
              <a href={`${explorer}/tx/${log.transactionHash}`} target="_blank" rel="noreferrer">
                tx ↗
              </a>
            </li>
          ))}
          {rewards.length === 0 && (
            <li className="muted">
              {net.tokenAddress
                ? "Todavía no hay recompensas en los últimos bloques."
                : `Desplegá en ${net.label} para registrar recibos on-chain.`}
            </li>
          )}
        </ul>
      </section>

      <footer>
        {net.tokenAddress && (
          <a href={`${explorer}/address/${net.tokenAddress}`} target="_blank" rel="noreferrer">
            Token {short(net.tokenAddress)} ↗
          </a>
        )}
        {net.vestingAddress && (
          <a href={`${explorer}/address/${net.vestingAddress}`} target="_blank" rel="noreferrer">
            Vesting {short(net.vestingAddress)} ↗
          </a>
        )}
        {net.selfRegistryAddress && (
          <a href={`${explorer}/address/${net.selfRegistryAddress}`} target="_blank" rel="noreferrer">
            Self ERC-8004 {short(net.selfRegistryAddress)} ↗
          </a>
        )}
      </footer>
    </div>
  );
}
