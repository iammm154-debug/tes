import React, { useState, useEffect, useRef, useReducer, useMemo } from "react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { Check, Clock, Users, Shield, ChevronLeft, Download, RefreshCw, Search, Settings, Play, ArrowRight, Gauge, Target, Activity, TrendingUp, TrendingDown, Minus } from "lucide-react";
import { supabase } from "./supabaseClient";

const DEFAULT_CONFIG = { rows: 36, cols: 20, colSeconds: 25, testName: "Tes Kraepelin" };
const HRD_PIN = "1234"; // ganti sesuai kebutuhan timmu

function generateGrid(rows, cols) {
  const grid = [];
  for (let c = 0; c < cols; c++) {
    const col = [];
    for (let r = 0; r < rows; r++) col.push(Math.floor(Math.random() * 9) + 1);
    grid.push(col);
  }
  return grid;
}

function computeAnswers(grid) {
  return grid.map((col) => col.slice(0, -1).map((d, i) => (d + col[i + 1]) % 10));
}

function computeMetrics(colStats, rows, cols) {
  const totalAttempted = colStats.reduce((a, c) => a + c.attempted, 0);
  const totalCorrect = colStats.reduce((a, c) => a + c.correct, 0);
  const accuracy = totalAttempted ? (totalCorrect / totalAttempted) * 100 : 0;
  const avgPerCol = totalAttempted / (cols || 1);
  const maxPerCol = rows - 1;
  const speedScore = Math.min(100, (avgPerCol / maxPerCol) * 100);
  const attemptedArr = colStats.map((c) => c.attempted);
  const mean = avgPerCol;
  const variance = attemptedArr.reduce((a, v) => a + (v - mean) ** 2, 0) / (attemptedArr.length || 1);
  const stdev = Math.sqrt(variance);
  const cv = mean ? (stdev / mean) * 100 : 0;
  const consistencyScore = Math.max(0, Math.min(100, 100 - cv * 1.8));
  const third = Math.max(1, Math.floor(colStats.length / 3));
  const firstAvg = attemptedArr.slice(0, third).reduce((a, v) => a + v, 0) / third;
  const lastAvg = attemptedArr.slice(-third).reduce((a, v) => a + v, 0) / third;
  const diff = lastAvg - firstAvg;
  let trend = "Stabil";
  if (mean > 0 && diff > mean * 0.15) trend = "Meningkat";
  else if (mean > 0 && diff < -mean * 0.15) trend = "Menurun";
  const compositeScore = Math.round(accuracy * 0.4 + speedScore * 0.3 + consistencyScore * 0.3);
  return { totalAttempted, totalCorrect, accuracy, avgPerCol, speedScore, stdev, cv, consistencyScore, trend, compositeScore };
}

function fmtDate(ts) {
  try {
    return new Date(ts).toLocaleString("id-ID", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch {
    return "-";
  }
}

function TrendIcon({ trend, size = 14 }) {
  if (trend === "Meningkat") return <TrendingUp size={size} />;
  if (trend === "Menurun") return <TrendingDown size={size} />;
  return <Minus size={size} />;
}

// Ubah baris database (snake_case) jadi bentuk yang dipakai UI (camelCase)
function rowToResult(row) {
  return {
    id: row.id,
    name: row.name,
    position: row.position,
    contact: row.contact,
    timestamp: new Date(row.created_at).getTime(),
    config: row.config,
    colStats: row.col_stats,
    totalAttempted: row.total_attempted,
    totalCorrect: row.total_correct,
    accuracy: Number(row.accuracy),
    avgPerCol: Number(row.avg_per_col),
    speedScore: Number(row.speed_score),
    stdev: Number(row.stdev),
    cv: Number(row.cv),
    consistencyScore: Number(row.consistency_score),
    trend: row.trend,
    compositeScore: row.composite_score,
  };
}

export default function App() {
  const [view, setView] = useState("home");
  const [config, setConfig] = useState(DEFAULT_CONFIG);
  const [candidateInfo, setCandidateInfo] = useState({ name: "", position: "", contact: "" });
  const [finished, setFinished] = useState(false);
  const [, forceRender] = useReducer((x) => x + 1, 0);
  const [saveState, setSaveState] = useState("idle");
  const [lastResult, setLastResult] = useState(null);

  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState(false);

  const [results, setResults] = useState([]);
  const [loadingResults, setLoadingResults] = useState(false);
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState("date");
  const [detailId, setDetailId] = useState(null);
  const [showSettings, setShowSettings] = useState(false);
  const [draftConfig, setDraftConfig] = useState(DEFAULT_CONFIG);

  const gridRef = useRef([]);
  const answersRef = useRef([]);
  const simRef = useRef({ colIndex: 0, pos: 0, correctInCol: 0, log: [], colStats: [], timeLeft: DEFAULT_CONFIG.colSeconds });

  useEffect(() => {
    (async () => {
      try {
        const { data, error } = await supabase.from("kraepelin_config").select("*").eq("id", 1).maybeSingle();
        if (data && !error) {
          setConfig({ rows: data.rows, cols: data.cols, colSeconds: data.col_seconds, testName: data.test_name });
        }
      } catch (e) {
        // pakai default kalau gagal
      }
    })();
  }, []);

  useEffect(() => {
    setDraftConfig(config);
  }, [config]);

  const [tickerDigits, setTickerDigits] = useState(() =>
    Array.from({ length: 6 }, () => Array.from({ length: 9 }, () => Math.floor(Math.random() * 9) + 1))
  );
  useEffect(() => {
    if (view !== "home") return;
    const id = setInterval(() => {
      setTickerDigits((prev) => prev.map((col) => col.map(() => Math.floor(Math.random() * 9) + 1)));
    }, 260);
    return () => clearInterval(id);
  }, [view]);

  useEffect(() => {
    if (view !== "candidate-test" || finished) return;
    const id = setInterval(() => {
      const s = simRef.current;
      s.timeLeft -= 1;
      if (s.timeLeft <= 0) advanceColumn();
      forceRender();
    }, 1000);
    return () => clearInterval(id);
  }, [view, finished]);

  useEffect(() => {
    if (view !== "candidate-test") return;
    const onKey = (e) => {
      if (/^[0-9]$/.test(e.key)) handleDigit(e.key);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, finished]);

  function advanceColumn() {
    const s = simRef.current;
    s.colStats.push({ attempted: s.pos, correct: s.correctInCol });
    const totalColumns = gridRef.current.length;
    if (s.colIndex + 1 >= totalColumns) {
      setFinished(true);
      saveResult(s.colStats);
    } else {
      s.colIndex += 1;
      s.pos = 0;
      s.correctInCol = 0;
      s.log = [];
      s.timeLeft = config.colSeconds;
    }
  }

  function handleDigit(d) {
    const s = simRef.current;
    if (finished) return;
    const rows = config.rows;
    if (s.pos >= rows - 1) return;
    const expected = answersRef.current[s.colIndex][s.pos];
    const correct = Number(d) === expected;
    s.log.push(correct);
    if (correct) s.correctInCol += 1;
    s.pos += 1;
    if (s.pos >= rows - 1) advanceColumn();
    else forceRender();
  }

  async function saveResult(colStats) {
    setSaveState("saving");
    const metrics = computeMetrics(colStats, config.rows, config.cols);
    const payload = {
      name: candidateInfo.name || "Tanpa Nama",
      position: candidateInfo.position || "-",
      contact: candidateInfo.contact || "-",
      config: { rows: config.rows, cols: config.cols, colSeconds: config.colSeconds },
      col_stats: colStats,
      total_attempted: metrics.totalAttempted,
      total_correct: metrics.totalCorrect,
      accuracy: metrics.accuracy,
      avg_per_col: metrics.avgPerCol,
      speed_score: metrics.speedScore,
      stdev: metrics.stdev,
      cv: metrics.cv,
      consistency_score: metrics.consistencyScore,
      trend: metrics.trend,
      composite_score: metrics.compositeScore,
    };
    try {
      const { data, error } = await supabase.from("kraepelin_results").insert(payload).select().single();
      if (error) throw error;
      setLastResult(rowToResult(data));
      setSaveState("saved");
    } catch (e) {
      setSaveState("error");
      setLastResult({
        name: payload.name,
        config: payload.config,
        totalAttempted: metrics.totalAttempted,
      });
    }
    setView("candidate-result");
  }

  function startTest() {
    const g = generateGrid(config.rows, config.cols);
    gridRef.current = g;
    answersRef.current = computeAnswers(g);
    simRef.current = { colIndex: 0, pos: 0, correctInCol: 0, log: [], colStats: [], timeLeft: config.colSeconds };
    setFinished(false);
    setSaveState("idle");
    setView("candidate-test");
  }

  async function loadResults() {
    setLoadingResults(true);
    try {
      const { data, error } = await supabase.from("kraepelin_results").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      setResults((data || []).map(rowToResult));
    } catch (e) {
      // biarkan kosong kalau gagal
    }
    setLoadingResults(false);
  }

  useEffect(() => {
    if (view === "hrd-dashboard") loadResults();
  }, [view]);

  async function saveConfig() {
    const c = {
      rows: Math.max(10, Math.min(60, Number(draftConfig.rows) || DEFAULT_CONFIG.rows)),
      cols: Math.max(5, Math.min(60, Number(draftConfig.cols) || DEFAULT_CONFIG.cols)),
      colSeconds: Math.max(10, Math.min(90, Number(draftConfig.colSeconds) || DEFAULT_CONFIG.colSeconds)),
      testName: draftConfig.testName || DEFAULT_CONFIG.testName,
    };
    setConfig(c);
    try {
      await supabase.from("kraepelin_config").upsert({ id: 1, rows: c.rows, cols: c.cols, col_seconds: c.colSeconds, test_name: c.testName });
    } catch (e) {}
    setShowSettings(false);
  }

  function exportCSV() {
    const headers = ["Nama", "Posisi", "Tanggal", "Total Dikerjakan", "Total Benar", "Ketelitian(%)", "Kecepatan(%)", "Keajegan(%)", "Tren", "Skor Komposit"];
    const rows = filteredResults.map((r) => [
      r.name, r.position, fmtDate(r.timestamp), r.totalAttempted, r.totalCorrect,
      r.accuracy.toFixed(1), r.speedScore.toFixed(1), r.consistencyScore.toFixed(1), r.trend, r.compositeScore,
    ]);
    const csv = [headers, ...rows].map((row) => row.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `hasil-tes-kraepelin-${Date.now()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  const filteredResults = useMemo(() => {
    let r = results.filter((x) => x.name.toLowerCase().includes(search.toLowerCase()) || x.position.toLowerCase().includes(search.toLowerCase()));
    if (sortBy === "date") r = r.sort((a, b) => b.timestamp - a.timestamp);
    else if (sortBy === "score") r = r.sort((a, b) => b.compositeScore - a.compositeScore);
    else if (sortBy === "name") r = r.sort((a, b) => a.name.localeCompare(b.name));
    return r;
  }, [results, search, sortBy]);

  const detail = useMemo(() => results.find((r) => r.id === detailId) || null, [results, detailId]);

  function resetToHome() {
    setView("home");
    setCandidateInfo({ name: "", position: "", contact: "" });
    setPin("");
    setPinError(false);
    setDetailId(null);
  }

  return (
    <div className="kp-root">
      <Style />
      <div className="kp-bgnoise" />
      {view === "home" && <Home tickerDigits={tickerDigits} onCandidate={() => setView("candidate-form")} onHrd={() => setView("hrd-pin")} />}
      {view === "candidate-form" && <CandidateForm info={candidateInfo} setInfo={setCandidateInfo} onBack={resetToHome} onNext={() => setView("candidate-instructions")} />}
      {view === "candidate-instructions" && <Instructions config={config} onBack={() => setView("candidate-form")} onStart={startTest} />}
      {view === "candidate-test" && <TestScreen config={config} sim={simRef.current} grid={gridRef.current} onDigit={handleDigit} finished={finished} />}
      {view === "candidate-result" && <CandidateResult result={lastResult} saveState={saveState} onHome={resetToHome} />}
      {view === "hrd-pin" && (
        <HrdPin pin={pin} setPin={setPin} error={pinError} onBack={resetToHome}
          onSubmit={() => { if (pin === HRD_PIN) { setPinError(false); setView("hrd-dashboard"); } else setPinError(true); }} />
      )}
      {view === "hrd-dashboard" && (
        <HrdDashboard results={filteredResults} loading={loadingResults} search={search} setSearch={setSearch}
          sortBy={sortBy} setSortBy={setSortBy} onRefresh={loadResults} onExport={exportCSV}
          onDetail={(id) => { setDetailId(id); setView("hrd-detail"); }} onBack={resetToHome}
          showSettings={showSettings} setShowSettings={setShowSettings} draftConfig={draftConfig}
          setDraftConfig={setDraftConfig} onSaveConfig={saveConfig} />
      )}
      {view === "hrd-detail" && detail && <HrdDetail result={detail} onBack={() => setView("hrd-dashboard")} />}
    </div>
  );
}

function Home({ tickerDigits, onCandidate, onHrd }) {
  return (
    <div className="kp-home">
      <div className="kp-home-left">
        <div className="kp-ticker" aria-hidden="true">
          {tickerDigits.map((col, ci) => (
            <div className="kp-ticker-col" key={ci} style={{ animationDelay: `${ci * 0.4}s` }}>
              {col.map((d, ri) => <span key={ri} className="kp-ticker-digit">{d}</span>)}
            </div>
          ))}
        </div>
        <div className="kp-home-left-content">
          <span className="kp-eyebrow">Uji Konsentrasi &amp; Ketelitian Kerja</span>
          <h1 className="kp-display">TES<br />KRAEPELIN</h1>
          <p className="kp-lede">Jumlahkan dua angka yang berdekatan, tulis angka terakhirnya, secepat dan seteliti mungkin — sampai kolom berpindah. Alat bantu screening kecepatan kerja, ketelitian, keajegan, dan ketahanan kandidat.</p>
        </div>
      </div>
      <div className="kp-home-right">
        <div className="kp-role-card" onClick={onCandidate} role="button" tabIndex={0}>
          <div className="kp-role-icon"><Play size={22} /></div>
          <div><h3>Saya Kandidat</h3><p>Mulai kerjakan tes sekarang dari HP atau laptop.</p></div>
          <ArrowRight size={18} className="kp-role-arrow" />
        </div>
        <div className="kp-role-card kp-role-card--alt" onClick={onHrd} role="button" tabIndex={0}>
          <div className="kp-role-icon kp-role-icon--alt"><Shield size={22} /></div>
          <div><h3>Saya HRD</h3><p>Lihat dashboard hasil, bandingkan kandidat, atur tes.</p></div>
          <ArrowRight size={18} className="kp-role-arrow" />
        </div>
        <div className="kp-home-footnote"><Users size={13} /> Kandidat mengisi dari perangkat masing-masing — hasil masuk otomatis ke dashboard HRD.</div>
      </div>
    </div>
  );
}

function CandidateForm({ info, setInfo, onBack, onNext }) {
  const canProceed = info.name.trim().length > 1;
  return (
    <div className="kp-panel-center">
      <div className="kp-card kp-card--form">
        <button className="kp-back" onClick={onBack}><ChevronLeft size={16} /> Kembali</button>
        <span className="kp-eyebrow">Langkah 1 dari 2</span>
        <h2 className="kp-h2">Data Diri Kandidat</h2>
        <p className="kp-muted">Isi data berikut sebelum memulai tes. Hasil akan dikirim langsung ke tim HR.</p>
        <label className="kp-label">Nama Lengkap *</label>
        <input className="kp-input" value={info.name} onChange={(e) => setInfo({ ...info, name: e.target.value })} placeholder="Contoh: Siti Rahmawati" autoFocus />
        <label className="kp-label">Posisi yang Dilamar</label>
        <input className="kp-input" value={info.position} onChange={(e) => setInfo({ ...info, position: e.target.value })} placeholder="Contoh: Staff Admin" />
        <label className="kp-label">No. HP / Email (opsional)</label>
        <input className="kp-input" value={info.contact} onChange={(e) => setInfo({ ...info, contact: e.target.value })} placeholder="Contoh: 08123456789" />
        <button className="kp-btn kp-btn--primary kp-btn--block" disabled={!canProceed} onClick={onNext}>Lanjut ke Instruksi <ArrowRight size={16} /></button>
      </div>
    </div>
  );
}

function Instructions({ config, onBack, onStart }) {
  const totalMinutes = Math.round((config.cols * config.colSeconds) / 60);
  return (
    <div className="kp-panel-center">
      <div className="kp-card kp-card--wide">
        <button className="kp-back" onClick={onBack}><ChevronLeft size={16} /> Kembali</button>
        <span className="kp-eyebrow">Langkah 2 dari 2</span>
        <h2 className="kp-h2">Cara Mengerjakan</h2>
        <div className="kp-example">
          <div className="kp-example-col">
            <div className="kp-example-num">7</div><div className="kp-example-plus">+</div>
            <div className="kp-example-num">5</div><div className="kp-example-eq">=</div>
            <div className="kp-example-num kp-example-num--result">12</div>
          </div>
          <p>Jumlahkan dua angka yang bersebelahan. Tulis <b>angka terakhirnya saja</b> (7 + 5 = 12 → jawab <b>2</b>).</p>
        </div>
        <ul className="kp-rules">
          <li><Clock size={14} /> Kerjakan satu kolom angka dari atas ke bawah, secepat dan seteliti mungkin.</li>
          <li><Clock size={14} /> Setiap kolom punya batas waktu <b>{config.colSeconds} detik</b>. Saat waktu habis, kolom otomatis berpindah.</li>
          <li><Clock size={14} /> Total ada <b>{config.cols} kolom</b>, sekitar <b>{totalMinutes} menit</b> pengerjaan.</li>
          <li><Clock size={14} /> Ketik jawaban dengan keyboard angka atau tombol angka di layar.</li>
          <li><Clock size={14} /> Jangan menutup atau me-refresh halaman selama tes berlangsung.</li>
        </ul>
        <button className="kp-btn kp-btn--primary kp-btn--block kp-btn--lg" onClick={onStart}>Mulai Tes Sekarang <Play size={16} /></button>
      </div>
    </div>
  );
}

function TestScreen({ config, sim, grid, onDigit, finished }) {
  const { rows, cols, colSeconds } = config;
  const col = grid[sim.colIndex] || [];
  const pos = sim.pos;
  const windowStart = Math.max(0, pos - 3);
  const windowEnd = Math.min(rows, windowStart + 9);
  const visible = col.slice(windowStart, windowEnd);
  const pct = (sim.timeLeft / colSeconds) * 100;
  const urgency = sim.timeLeft <= 5 ? "danger" : sim.timeLeft <= 10 ? "warn" : "ok";

  return (
    <div className="kp-test">
      <div className="kp-test-top">
        <div className="kp-test-progress">
          <span>Kolom {sim.colIndex + 1} / {cols}</span>
          <div className="kp-progress-track"><div className="kp-progress-fill" style={{ width: `${(sim.colIndex / cols) * 100}%` }} /></div>
        </div>
        <div className={`kp-timer kp-timer--${urgency}`}><Clock size={16} /><span className="kp-timer-num">{sim.timeLeft}s</span></div>
      </div>
      <div className="kp-timer-bar"><div className={`kp-timer-bar-fill kp-timer-bar-fill--${urgency}`} style={{ width: `${pct}%` }} /></div>
      <div className="kp-track-wrap">
        <div className="kp-track">
          {visible.map((d, vi) => {
            const i = windowStart + vi;
            const state = i < pos ? "done" : i === pos ? "active" : "pending";
            return (
              <div className={`kp-track-row kp-track-row--${state}`} key={i}>
                <span className="kp-track-digit">{d}</span>
                {i < rows - 1 && <span className="kp-track-slot" />}
              </div>
            );
          })}
        </div>
      </div>
      <div className="kp-keypad">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", ""].map((d, idx) =>
          d === "" ? <div key={idx} /> : <button key={idx} className="kp-key" onClick={() => onDigit(d)} disabled={finished}>{d}</button>
        )}
      </div>
      <p className="kp-test-hint">Boleh ketik langsung dari keyboard, atau tap angka di atas.</p>
    </div>
  );
}

function CandidateResult({ result, saveState, onHome }) {
  if (!result) return null;
  const minutes = result.config ? Math.round((result.config.cols * result.config.colSeconds) / 60) : 0;
  return (
    <div className="kp-panel-center">
      <div className="kp-card kp-card--form kp-card--center">
        <div className="kp-check-badge"><Check size={28} /></div>
        <h2 className="kp-h2">Tes Selesai!</h2>
        <p className="kp-muted">Terima kasih, {result.name?.split(" ")[0]}. Jawaban kamu sudah tersimpan dan akan direview oleh tim HR.</p>
        <div className="kp-result-stats">
          <div><span>{result.totalAttempted}</span><small>Soal dikerjakan</small></div>
          <div><span>{result.config?.cols}</span><small>Kolom diselesaikan</small></div>
          <div><span>{minutes} mnt</span><small>Durasi tes</small></div>
        </div>
        {saveState === "error" && <p className="kp-error-text">Terjadi kendala saat mengirim hasil. Coba periksa koneksi internetmu.</p>}
        <button className="kp-btn kp-btn--primary kp-btn--block" onClick={onHome}>Kembali ke Beranda</button>
      </div>
    </div>
  );
}

function HrdPin({ pin, setPin, error, onBack, onSubmit }) {
  return (
    <div className="kp-panel-center">
      <div className="kp-card kp-card--form kp-card--center">
        <button className="kp-back kp-back--left" onClick={onBack}><ChevronLeft size={16} /> Kembali</button>
        <div className="kp-check-badge kp-check-badge--alt"><Shield size={24} /></div>
        <h2 className="kp-h2">Akses HRD</h2>
        <p className="kp-muted">Masukkan PIN untuk membuka dashboard hasil tes.</p>
        <input className={`kp-input kp-input--pin ${error ? "kp-input--error" : ""}`} value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
          onKeyDown={(e) => e.key === "Enter" && onSubmit()} placeholder="••••" inputMode="numeric" autoFocus />
        {error && <p className="kp-error-text">PIN salah, coba lagi.</p>}
        <button className="kp-btn kp-btn--primary kp-btn--block" onClick={onSubmit}>Masuk Dashboard</button>
        <p className="kp-tiny-note">PIN diatur di kode (HRD_PIN) — ganti sebelum dipakai sungguhan.</p>
      </div>
    </div>
  );
}

function HrdDashboard(props) {
  const { results, loading, search, setSearch, sortBy, setSortBy, onRefresh, onExport, onDetail, onBack,
    showSettings, setShowSettings, draftConfig, setDraftConfig, onSaveConfig } = props;
  const avgScore = results.length ? Math.round(results.reduce((a, r) => a + r.compositeScore, 0) / results.length) : 0;

  return (
    <div className="kp-dash">
      <div className="kp-dash-header">
        <div>
          <button className="kp-back" onClick={onBack}><ChevronLeft size={16} /> Beranda</button>
          <h2 className="kp-h2">Dashboard HRD</h2>
          <p className="kp-muted">{results.length} kandidat sudah mengerjakan tes · rata-rata skor {avgScore}</p>
        </div>
        <div className="kp-dash-actions">
          <button className="kp-icon-btn" onClick={onRefresh} title="Muat ulang"><RefreshCw size={16} className={loading ? "kp-spin" : ""} /></button>
          <button className="kp-icon-btn" onClick={() => setShowSettings((s) => !s)} title="Pengaturan tes"><Settings size={16} /></button>
          <button className="kp-btn kp-btn--secondary" onClick={onExport} disabled={!results.length}><Download size={15} /> Export CSV</button>
        </div>
      </div>
      {showSettings && (
        <div className="kp-settings">
          <h4>Pengaturan Tes</h4>
          <p className="kp-tiny-note">Berlaku untuk kandidat yang memulai tes setelah disimpan.</p>
          <div className="kp-settings-grid">
            <label>Jumlah kolom<input type="number" min={5} max={60} value={draftConfig.cols} onChange={(e) => setDraftConfig({ ...draftConfig, cols: e.target.value })} /></label>
            <label>Baris per kolom<input type="number" min={10} max={60} value={draftConfig.rows} onChange={(e) => setDraftConfig({ ...draftConfig, rows: e.target.value })} /></label>
            <label>Detik per kolom<input type="number" min={10} max={90} value={draftConfig.colSeconds} onChange={(e) => setDraftConfig({ ...draftConfig, colSeconds: e.target.value })} /></label>
          </div>
          <p className="kp-tiny-note">Estimasi durasi tes: ~{Math.round((draftConfig.cols * draftConfig.colSeconds) / 60)} menit.</p>
          <button className="kp-btn kp-btn--primary" onClick={onSaveConfig}>Simpan Pengaturan</button>
        </div>
      )}
      <div className="kp-dash-toolbar">
        <div className="kp-search"><Search size={15} /><input placeholder="Cari nama atau posisi..." value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <div className="kp-sort">
          <span>Urutkan:</span>
          <button className={sortBy === "date" ? "active" : ""} onClick={() => setSortBy("date")}>Terbaru</button>
          <button className={sortBy === "score" ? "active" : ""} onClick={() => setSortBy("score")}>Skor</button>
          <button className={sortBy === "name" ? "active" : ""} onClick={() => setSortBy("name")}>Nama</button>
        </div>
      </div>
      <div className="kp-table-wrap">
        {loading && <p className="kp-muted kp-table-empty">Memuat hasil...</p>}
        {!loading && results.length === 0 && <p className="kp-muted kp-table-empty">Belum ada kandidat yang mengerjakan tes. Bagikan link web ini ke kandidat untuk mulai.</p>}
        {!loading && results.length > 0 && (
          <table className="kp-table">
            <thead>
              <tr>
                <th>Kandidat</th><th>Tanggal</th><th><Target size={13} /> Ketelitian</th>
                <th><Gauge size={13} /> Kecepatan</th><th><Activity size={13} /> Keajegan</th><th>Tren</th><th>Skor</th><th></th>
              </tr>
            </thead>
            <tbody>
              {results.map((r) => (
                <tr key={r.id} onClick={() => onDetail(r.id)}>
                  <td><div className="kp-cand-name">{r.name}</div><div className="kp-cand-pos">{r.position}</div></td>
                  <td className="kp-muted-cell">{fmtDate(r.timestamp)}</td>
                  <td>{r.accuracy.toFixed(0)}%</td>
                  <td>{r.speedScore.toFixed(0)}%</td>
                  <td>{r.consistencyScore.toFixed(0)}%</td>
                  <td><span className={`kp-trend kp-trend--${r.trend}`}><TrendIcon trend={r.trend} /> {r.trend}</span></td>
                  <td><span className="kp-score-pill">{r.compositeScore}</span></td>
                  <td><ArrowRight size={15} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="kp-tiny-note kp-tiny-note--center">Skor ini adalah alat bantu screening awal berbasis kecepatan, ketelitian, keajegan &amp; ketahanan kerja — bukan pengganti interpretasi psikolog profesional.</p>
    </div>
  );
}

function HrdDetail({ result, onBack }) {
  const chartData = result.colStats.map((c, i) => ({ kolom: i + 1, Dikerjakan: c.attempted, Benar: c.correct }));
  return (
    <div className="kp-dash">
      <button className="kp-back" onClick={onBack}><ChevronLeft size={16} /> Kembali ke Dashboard</button>
      <div className="kp-detail-header">
        <div><h2 className="kp-h2">{result.name}</h2><p className="kp-muted">{result.position} · {fmtDate(result.timestamp)} · {result.contact}</p></div>
        <span className="kp-score-pill kp-score-pill--lg">{result.compositeScore}</span>
      </div>
      <div className="kp-stat-grid">
        <StatCard icon={<Target size={16} />} label="Ketelitian" value={`${result.accuracy.toFixed(1)}%`} sub={`${result.totalCorrect} / ${result.totalAttempted} benar`} />
        <StatCard icon={<Gauge size={16} />} label="Kecepatan" value={`${result.speedScore.toFixed(1)}%`} sub={`rata-rata ${result.avgPerCol.toFixed(1)} soal/kolom`} />
        <StatCard icon={<Activity size={16} />} label="Keajegan" value={`${result.consistencyScore.toFixed(1)}%`} sub={`variasi antar kolom ${result.stdev.toFixed(1)}`} />
        <StatCard icon={<TrendIcon trend={result.trend} size={16} />} label="Ketahanan" value={result.trend} sub="performa awal vs. akhir tes" />
      </div>
      <div className="kp-chart-card">
        <h4>Performa per Kolom</h4>
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={chartData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" vertical={false} />
            <XAxis dataKey="kolom" stroke="#8891A7" fontSize={11} tickLine={false} axisLine={false} />
            <YAxis stroke="#8891A7" fontSize={11} tickLine={false} axisLine={false} />
            <Tooltip contentStyle={{ background: "#131B2E", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 8, fontSize: 12 }} labelStyle={{ color: "#E7EAF3" }} />
            <Bar dataKey="Dikerjakan" fill="#3A4A6B" radius={[3, 3, 0, 0]} />
            <Bar dataKey="Benar" fill="#4ADE80" radius={[3, 3, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function StatCard({ icon, label, value, sub }) {
  return (
    <div className="kp-stat-card">
      <div className="kp-stat-icon">{icon}</div>
      <div className="kp-stat-label">{label}</div>
      <div className="kp-stat-value">{value}</div>
      <div className="kp-stat-sub">{sub}</div>
    </div>
  );
}

function Style() {
  return (
    <style>{`
      @import url('https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&family=IBM+Plex+Mono:wght@500;600;700&family=Inter:wght@400;500;600;700&display=swap');
      html, body, #root { height: 100%; margin: 0; }
      .kp-root {
        --bg: #0B1120; --panel: #131B2E; --panel-2: #182142; --line: rgba(255,255,255,0.08);
        --ink: #E7EAF3; --muted: #8891A7; --cyan: #5EEAD4; --amber: #F5A524; --green: #4ADE80; --red: #F87171;
        position: relative; min-height: 100vh; background: var(--bg); color: var(--ink); font-family: 'Inter', sans-serif; overflow: hidden; isolation: isolate;
      }
      .kp-root * { box-sizing: border-box; }
      .kp-bgnoise { position: absolute; inset: 0; pointer-events: none; z-index: 0;
        background-image: linear-gradient(rgba(255,255,255,0.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.035) 1px, transparent 1px);
        background-size: 28px 28px; mask-image: radial-gradient(ellipse at 30% 10%, black 0%, transparent 75%); }
      .kp-eyebrow { text-transform: uppercase; letter-spacing: 0.14em; font-size: 11px; font-weight: 600; color: var(--cyan); }
      .kp-display { font-family: 'Space Grotesk', sans-serif; font-weight: 700; font-size: clamp(40px, 7vw, 68px); line-height: 0.98; letter-spacing: -0.01em; margin: 10px 0 16px; }
      .kp-h2 { font-family: 'Space Grotesk', sans-serif; font-size: 24px; font-weight: 600; margin: 8px 0 4px; }
      .kp-muted { color: var(--muted); font-size: 14px; line-height: 1.5; }
      .kp-lede { color: var(--muted); font-size: 15px; line-height: 1.6; max-width: 440px; }
      .kp-home { position: relative; z-index: 1; display: grid; grid-template-columns: 1.15fr 1fr; min-height: 100vh; }
      .kp-home-left { position: relative; padding: 44px; display: flex; align-items: flex-end; overflow: hidden; background: radial-gradient(ellipse at 20% 0%, rgba(94,234,212,0.10), transparent 55%); }
      .kp-ticker { position: absolute; inset: 0; display: flex; justify-content: space-between; padding: 0 30px; opacity: 0.5; }
      .kp-ticker-col { display: flex; flex-direction: column; gap: 18px; animation: kp-float 5s ease-in-out infinite; font-family: 'IBM Plex Mono', monospace; }
      @keyframes kp-float { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-14px); } }
      .kp-ticker-digit { font-size: 22px; color: var(--muted); font-weight: 600; opacity: 0.35; }
      .kp-ticker-col:nth-child(odd) .kp-ticker-digit { color: var(--cyan); }
      .kp-home-left-content { position: relative; z-index: 1; }
      .kp-home-right { padding: 44px; display: flex; flex-direction: column; justify-content: center; gap: 14px; background: linear-gradient(180deg, var(--panel), var(--bg)); border-left: 1px solid var(--line); }
      .kp-role-card { display: flex; align-items: center; gap: 14px; background: var(--panel-2); border: 1px solid var(--line); border-radius: 14px; padding: 18px; cursor: pointer; transition: border-color .15s, transform .15s; }
      .kp-role-card:hover { border-color: var(--cyan); transform: translateY(-2px); }
      .kp-role-card h3 { font-family: 'Space Grotesk', sans-serif; font-size: 16px; margin: 0 0 2px; }
      .kp-role-card p { font-size: 12.5px; color: var(--muted); margin: 0; }
      .kp-role-icon { width: 40px; height: 40px; border-radius: 10px; display: flex; align-items: center; justify-content: center; background: rgba(94,234,212,0.14); color: var(--cyan); flex-shrink: 0; }
      .kp-role-icon--alt { background: rgba(245,165,36,0.14); color: var(--amber); }
      .kp-role-arrow { margin-left: auto; color: var(--muted); flex-shrink: 0; }
      .kp-home-footnote { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--muted); margin-top: 8px; line-height: 1.5; }
      .kp-panel-center { position: relative; z-index: 1; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 32px; }
      .kp-card { background: var(--panel); border: 1px solid var(--line); border-radius: 16px; padding: 30px; width: 100%; max-width: 420px; position: relative; }
      .kp-card--wide { max-width: 560px; }
      .kp-card--center { text-align: center; }
      .kp-back { display: inline-flex; align-items: center; gap: 4px; background: none; border: none; color: var(--muted); font-size: 12.5px; cursor: pointer; padding: 0; margin-bottom: 14px; }
      .kp-back:hover { color: var(--cyan); }
      .kp-back--left { position: absolute; top: 20px; left: 20px; margin: 0; }
      .kp-label { display: block; font-size: 12px; color: var(--muted); margin: 16px 0 6px; font-weight: 500; }
      .kp-input { width: 100%; background: var(--bg); border: 1px solid var(--line); color: var(--ink); border-radius: 10px; padding: 11px 13px; font-size: 14px; font-family: inherit; outline: none; transition: border-color .15s; }
      .kp-input:focus { border-color: var(--cyan); }
      .kp-input--pin { text-align: center; font-size: 26px; letter-spacing: 0.5em; font-family: 'IBM Plex Mono', monospace; margin: 18px 0 10px; }
      .kp-input--error { border-color: var(--red); }
      .kp-btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; border: none; border-radius: 10px; font-family: inherit; font-weight: 600; font-size: 14px; cursor: pointer; padding: 12px 18px; transition: filter .15s, opacity .15s; }
      .kp-btn--primary { background: var(--cyan); color: #06231F; }
      .kp-btn--primary:hover { filter: brightness(1.08); }
      .kp-btn--primary:disabled { opacity: 0.4; cursor: not-allowed; }
      .kp-btn--secondary { background: var(--panel-2); color: var(--ink); border: 1px solid var(--line); }
      .kp-btn--block { width: 100%; margin-top: 20px; }
      .kp-btn--lg { padding: 14px 18px; font-size: 15px; }
      .kp-tiny-note { font-size: 11.5px; color: var(--muted); margin-top: 12px; line-height: 1.5; }
      .kp-tiny-note--center { text-align: center; }
      .kp-error-text { color: var(--red); font-size: 12.5px; margin-top: 8px; }
      .kp-example { display: flex; align-items: center; gap: 16px; background: var(--panel-2); border: 1px solid var(--line); border-radius: 12px; padding: 16px; margin: 16px 0; }
      .kp-example-col { display: flex; align-items: center; gap: 8px; font-family: 'IBM Plex Mono', monospace; font-weight: 700; flex-shrink: 0; }
      .kp-example-num { width: 34px; height: 34px; border-radius: 8px; background: var(--bg); border: 1px solid var(--line); display: flex; align-items: center; justify-content: center; font-size: 16px; }
      .kp-example-num--result { background: rgba(74,222,128,0.15); border-color: var(--green); color: var(--green); }
      .kp-example-plus, .kp-example-eq { color: var(--muted); font-size: 14px; }
      .kp-example p { font-size: 13px; color: var(--muted); margin: 0; line-height: 1.5; }
      .kp-rules { list-style: none; padding: 0; margin: 6px 0 0; display: flex; flex-direction: column; gap: 11px; }
      .kp-rules li { display: flex; gap: 10px; align-items: flex-start; font-size: 13.5px; color: var(--ink); line-height: 1.5; }
      .kp-rules li svg { color: var(--amber); flex-shrink: 0; margin-top: 2px; }
      .kp-test { position: relative; z-index: 1; padding: 28px 24px; max-width: 460px; margin: 0 auto; }
      .kp-test-top { display: flex; justify-content: space-between; align-items: center; gap: 16px; }
      .kp-test-progress { flex: 1; }
      .kp-test-progress span { font-size: 11.5px; color: var(--muted); font-weight: 600; }
      .kp-progress-track { height: 4px; background: var(--panel-2); border-radius: 4px; margin-top: 6px; overflow: hidden; }
      .kp-progress-fill { height: 100%; background: var(--cyan); border-radius: 4px; transition: width .3s; }
      .kp-timer { display: flex; align-items: center; gap: 6px; font-family: 'IBM Plex Mono', monospace; font-weight: 700; font-size: 18px; color: var(--cyan); }
      .kp-timer--warn { color: var(--amber); }
      .kp-timer--danger { color: var(--red); }
      .kp-timer-bar { height: 3px; background: var(--panel-2); border-radius: 3px; margin: 10px 0 22px; overflow: hidden; }
      .kp-timer-bar-fill { height: 100%; background: var(--cyan); transition: width .9s linear; }
      .kp-timer-bar-fill--warn { background: var(--amber); }
      .kp-timer-bar-fill--danger { background: var(--red); }
      .kp-track-wrap { background: var(--panel); border: 1px solid var(--line); border-radius: 16px; padding: 10px 0; margin-bottom: 22px; }
      .kp-track { display: flex; flex-direction: column; align-items: center; }
      .kp-track-row { display: flex; align-items: center; gap: 14px; padding: 7px 0; width: 100%; justify-content: center; transition: opacity .15s; }
      .kp-track-digit { font-family: 'IBM Plex Mono', monospace; font-weight: 600; font-size: 22px; width: 44px; height: 44px; border-radius: 10px; display: flex; align-items: center; justify-content: center; background: var(--panel-2); color: var(--ink); }
      .kp-track-slot { width: 6px; height: 6px; border-radius: 50%; background: var(--line); }
      .kp-track-row--done { opacity: 0.35; }
      .kp-track-row--done .kp-track-digit { background: transparent; border: 1px solid var(--line); }
      .kp-track-row--active .kp-track-digit { background: var(--cyan); color: #06231F; font-size: 26px; width: 52px; height: 52px; box-shadow: 0 0 0 4px rgba(94,234,212,0.18); }
      .kp-track-row--active .kp-track-slot { background: var(--cyan); width: 8px; height: 8px; }
      .kp-track-row--pending { opacity: 0.55; }
      .kp-keypad { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
      .kp-key { font-family: 'IBM Plex Mono', monospace; font-size: 20px; font-weight: 700; padding: 16px 0; border-radius: 12px; background: var(--panel-2); border: 1px solid var(--line); color: var(--ink); cursor: pointer; transition: background .1s, transform .1s; }
      .kp-key:active { transform: scale(0.94); background: var(--cyan); color: #06231F; }
      .kp-test-hint { text-align: center; color: var(--muted); font-size: 12px; margin-top: 14px; }
      .kp-check-badge { width: 60px; height: 60px; border-radius: 50%; background: rgba(74,222,128,0.15); color: var(--green); display: flex; align-items: center; justify-content: center; margin: 0 auto 16px; }
      .kp-check-badge--alt { background: rgba(94,234,212,0.15); color: var(--cyan); }
      .kp-result-stats { display: flex; justify-content: space-around; background: var(--panel-2); border-radius: 12px; padding: 16px 8px; margin: 20px 0; }
      .kp-result-stats div { display: flex; flex-direction: column; align-items: center; gap: 3px; }
      .kp-result-stats span { font-family: 'IBM Plex Mono', monospace; font-size: 19px; font-weight: 700; color: var(--cyan); }
      .kp-result-stats small { font-size: 10.5px; color: var(--muted); }
      .kp-dash { position: relative; z-index: 1; padding: 28px 30px 40px; min-height: 100vh; }
      .kp-dash-header { display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 14px; margin-bottom: 18px; }
      .kp-dash-actions { display: flex; gap: 8px; align-items: center; }
      .kp-icon-btn { width: 36px; height: 36px; border-radius: 9px; background: var(--panel-2); border: 1px solid var(--line); color: var(--ink); display: flex; align-items: center; justify-content: center; cursor: pointer; }
      .kp-icon-btn:hover { border-color: var(--cyan); }
      .kp-spin { animation: kp-spin 0.8s linear infinite; }
      @keyframes kp-spin { to { transform: rotate(360deg); } }
      .kp-settings { background: var(--panel-2); border: 1px solid var(--line); border-radius: 12px; padding: 18px; margin-bottom: 18px; }
      .kp-settings h4 { margin: 0 0 4px; font-family: 'Space Grotesk', sans-serif; font-size: 15px; }
      .kp-settings-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px; margin: 14px 0; }
      .kp-settings-grid label { font-size: 11.5px; color: var(--muted); display: flex; flex-direction: column; gap: 6px; }
      .kp-settings-grid input { background: var(--bg); border: 1px solid var(--line); color: var(--ink); border-radius: 8px; padding: 9px 10px; font-family: inherit; font-size: 13.5px; }
      .kp-dash-toolbar { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 14px; }
      .kp-search { display: flex; align-items: center; gap: 8px; background: var(--panel-2); border: 1px solid var(--line); border-radius: 9px; padding: 8px 12px; color: var(--muted); flex: 1; min-width: 200px; max-width: 320px; }
      .kp-search input { background: none; border: none; outline: none; color: var(--ink); font-size: 13px; width: 100%; font-family: inherit; }
      .kp-sort { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--muted); }
      .kp-sort button { background: var(--panel-2); border: 1px solid var(--line); color: var(--muted); font-size: 12px; padding: 6px 11px; border-radius: 7px; cursor: pointer; font-family: inherit; }
      .kp-sort button.active { color: #06231F; background: var(--cyan); border-color: var(--cyan); font-weight: 600; }
      .kp-table-wrap { background: var(--panel); border: 1px solid var(--line); border-radius: 14px; overflow: hidden; }
      .kp-table-empty { padding: 40px 20px; text-align: center; }
      .kp-table { width: 100%; border-collapse: collapse; font-size: 13px; }
      .kp-table th { text-align: left; padding: 12px 16px; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); border-bottom: 1px solid var(--line); font-weight: 600; }
      .kp-table th svg { vertical-align: -2px; margin-right: 3px; }
      .kp-table td { padding: 13px 16px; border-bottom: 1px solid var(--line); vertical-align: middle; }
      .kp-table tbody tr { cursor: pointer; transition: background .1s; }
      .kp-table tbody tr:hover { background: var(--panel-2); }
      .kp-table tbody tr:last-child td { border-bottom: none; }
      .kp-cand-name { font-weight: 600; }
      .kp-cand-pos { font-size: 11.5px; color: var(--muted); }
      .kp-muted-cell { color: var(--muted); font-size: 12.5px; }
      .kp-trend { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; padding: 3px 8px; border-radius: 20px; background: var(--panel-2); }
      .kp-trend--Meningkat { color: var(--green); }
      .kp-trend--Menurun { color: var(--red); }
      .kp-trend--Stabil { color: var(--muted); }
      .kp-score-pill { display: inline-flex; align-items: center; justify-content: center; min-width: 36px; padding: 5px 10px; border-radius: 20px; background: rgba(94,234,212,0.15); color: var(--cyan); font-weight: 700; font-family: 'IBM Plex Mono', monospace; font-size: 13px; }
      .kp-score-pill--lg { font-size: 20px; padding: 8px 18px; }
      .kp-detail-header { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin: 6px 0 22px; }
      .kp-stat-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 22px; }
      .kp-stat-card { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 16px; }
      .kp-stat-icon { color: var(--cyan); margin-bottom: 10px; }
      .kp-stat-label { font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 4px; }
      .kp-stat-value { font-family: 'Space Grotesk', sans-serif; font-size: 22px; font-weight: 700; }
      .kp-stat-sub { font-size: 11px; color: var(--muted); margin-top: 4px; }
      .kp-chart-card { background: var(--panel); border: 1px solid var(--line); border-radius: 14px; padding: 20px; }
      .kp-chart-card h4 { margin: 0 0 12px; font-family: 'Space Grotesk', sans-serif; font-size: 14px; }
      @media (max-width: 760px) {
        .kp-home { grid-template-columns: 1fr; }
        .kp-home-left { min-height: 240px; padding: 30px 24px; }
        .kp-home-right { border-left: none; border-top: 1px solid var(--line); padding: 26px 22px; }
        .kp-display { font-size: 42px; }
        .kp-dash { padding: 20px 16px 32px; }
        .kp-table { font-size: 12px; }
        .kp-table th:nth-child(3), .kp-table td:nth-child(3) { display: none; }
      }
    `}</style>
  );
}
