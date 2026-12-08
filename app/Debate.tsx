"use client";

import Image from "next/image";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import type { AdminAction, Phase, Role, Snapshot, Team } from "@/lib/debate";
import { HOLD_SECONDS, MOTION, PARTICIPANTS, TEAM_NAMES } from "./config";
import s from "./debate.module.css";

const POLL_MS = 1500;
const POLL_HIDDEN_MS = 6000;
const KEY_STORAGE = "asachi-debate-key";
const RING_LENGTH = 2 * Math.PI * 75;
const MIN_FONT_PX = 8; // sub această mărime lăsăm scroll în loc să facem textul ilizibil

type Sync = { snap: Snapshot; offset: number };

// sessionStorage poate arunca erori (mod privat, stocare blocată) – nu trebuie să oprească pagina.
const safeStorage = {
  get(): string | null {
    try {
      return sessionStorage.getItem(KEY_STORAGE);
    } catch {
      return null;
    }
  },
  set(value: string) {
    try {
      sessionStorage.setItem(KEY_STORAGE, value);
    } catch {}
  },
  remove() {
    try {
      safeStorage.remove();
    } catch {}
  },
};

function formatTime(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  return `${String(m).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function tally(votes: { pro: number; contra: number } | null) {
  if (!votes) return { pro: 0, contra: 0, total: 0, leader: null, percentage: 0 };
  const total = votes.pro + votes.contra;
  if (!total) return { ...votes, total, leader: null, percentage: 0 };
  if (votes.pro === votes.contra) return { ...votes, total, leader: "Egalitate", percentage: 50 };
  const leader = votes.pro > votes.contra ? "PRO" : "CONTRA";
  return { ...votes, total, leader, percentage: Math.round((Math.max(votes.pro, votes.contra) / total) * 100) };
}

export default function Debate() {
  const [sync, setSync] = useState<Sync | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [now, setNow] = useState(0);
  const [panelOpen, setPanelOpen] = useState(false);
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);

  const [keyDialog, setKeyDialog] = useState(false);
  const [keyError, setKeyError] = useState("");
  const [keyValue, setKeyValue] = useState("");
  const [holdOpen, setHoldOpen] = useState(false);
  const [holdProgress, setHoldProgress] = useState(0);

  const mainRef = useRef<HTMLElement>(null);
  const keyRef = useRef<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const holdTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const holdTick = useRef<ReturnType<typeof setInterval>>(undefined);

  const showToast = useCallback((message: string) => {
    setToast(message);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 2600);
  }, []);

  /* ------------------------ sincronizare cu serverul ------------------------ */

  const refresh = useCallback(async () => {
    try {
      const sent = Date.now();
      const res = await fetch("/api/state", {
        cache: "no-store",
        headers: keyRef.current ? { "x-key": keyRef.current } : {},
      });
      const data = (await res.json()) as Snapshot & { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Eroare");
      const received = Date.now();
      // Diferența dintre ceasul serverului și al acestui dispozitiv (compensată cu jumătate din latență).
      const offset = data.serverNow - (sent + received) / 2;
      if (keyRef.current && !data.role) {
        keyRef.current = null;
        safeStorage.remove();
      }
      setNow(received);
      setSync({ snap: data, offset });
      setProblem(null);
    } catch (error) {
      // Eroare de rețea (fetch) vs. eroare raportată de server (ex. baza de date).
      setProblem(error instanceof TypeError ? "Nu mă pot conecta la server" : (error as Error).message);
    }
  }, []);

  useEffect(() => {
    keyRef.current = safeStorage.get();
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const loop = async () => {
      await refresh();
      if (!stopped) timer = setTimeout(loop, document.hidden ? POLL_HIDDEN_MS : POLL_MS);
    };
    const onVisible = () => {
      if (!document.hidden) {
        clearTimeout(timer);
        loop();
      }
    };
    loop();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  // Ceasul local care redesenează cronometrul.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  /* ------------------------------ stare derivată ------------------------------ */

  const snap = sync?.snap ?? null;
  const serverNow = now + (sync?.offset ?? 0);
  let phase: Phase | null = snap?.phase ?? null;
  let remainingMs = snap?.remainingMs ?? 0;
  if (snap?.phase === "running" && snap.endsAt !== null) {
    remainingMs = Math.max(0, snap.endsAt - serverNow);
    if (remainingMs <= 0) phase = "finished";
  }
  if (phase === "finished") remainingMs = 0;

  const role = snap?.role ?? null;
  const view = panelOpen && role ? "panel" : phase === "finished" ? "final" : "vote";

  // Încadrează tot conținutul pe înălțimea ecranului: pornește de la scara naturală (din CSS)
  // și o micșorează doar cât e nevoie ca să nu apară scroll.
  const fit = useCallback(() => {
    const root = document.documentElement;
    const main = mainRef.current;
    if (!main) return;
    root.style.fontSize = "";
    let size = parseFloat(getComputedStyle(root).fontSize);
    for (let i = 0; i < 5; i++) {
      const height = main.scrollHeight;
      if (height <= window.innerHeight || size <= MIN_FONT_PX) break;
      size = Math.max(MIN_FONT_PX, size * (window.innerHeight / height) * 0.985);
      root.style.fontSize = `${size}px`;
    }
  }, []);

  const fitKey = `${view}|${snap ? 1 : 0}|${phase}|${role}|${problem ? 1 : 0}|${snap?.voted ?? ""}`;
  useLayoutEffect(() => {
    fit();
  }, [fit, fitKey]);

  useEffect(() => {
    window.addEventListener("resize", fit);
    window.addEventListener("orientationchange", fit);
    return () => {
      window.removeEventListener("resize", fit);
      window.removeEventListener("orientationchange", fit);
      document.documentElement.style.fontSize = "";
    };
  }, [fit]);

  // Când cronometrul local ajunge la zero, cere imediat rezultatul final de la server.
  const needsFinal = phase === "finished" && !snap?.votes;
  useEffect(() => {
    if (!needsFinal) return;
    const id = setTimeout(refresh, 0);
    return () => clearTimeout(id);
  }, [needsFinal, refresh]);

  /* --------------------------------- acțiuni --------------------------------- */

  async function vote(team: Team) {
    if (!snap || busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/vote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ team, round: snap.round }),
      });
      const data = await res.json();
      showToast(res.ok ? "Mulțumesc pentru vot!" : (data.error ?? "Votul nu a fost înregistrat."));
    } catch {
      showToast("Nu am putut trimite votul. Verifică conexiunea.");
    }
    await refresh();
    setBusy(false);
  }

  async function admin(action: AdminAction, okMessage?: string) {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-key": keyRef.current ?? "" },
        body: JSON.stringify(action),
      });
      const data = await res.json();
      if (res.ok) {
        if (okMessage) showToast(okMessage);
      } else {
        showToast(data.error ?? "Acțiunea a eșuat.");
      }
    } catch {
      showToast("Nu am putut contacta serverul.");
    }
    await refresh();
    setBusy(false);
  }

  async function submitKey(event: FormEvent) {
    event.preventDefault();
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: keyValue }),
      });
      if (!res.ok) {
        setKeyError("Cheie incorectă. Încearcă din nou.");
        return;
      }
      keyRef.current = keyValue.trim();
      safeStorage.set(keyRef.current);
      setKeyDialog(false);
      await refresh();
      setPanelOpen(true);
    } catch {
      setKeyError("Nu am putut verifica cheia. Verifică conexiunea.");
    }
  }

  /* ------------------------ apăsare lungă pe logo ------------------------ */

  function stopHold() {
    clearTimeout(holdTimer.current);
    clearInterval(holdTick.current);
    setHoldOpen(false);
  }

  function startHold(event: React.PointerEvent<HTMLImageElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    // Captura păstrează evenimentele pe logo chiar dacă apare fereastra de progres deasupra.
    event.currentTarget.setPointerCapture(event.pointerId);
    stopHold();
    const started = Date.now();
    setHoldProgress(0);
    setHoldOpen(true);
    holdTick.current = setInterval(() => {
      setHoldProgress(Math.min(100, ((Date.now() - started) / (HOLD_SECONDS * 1000)) * 100));
    }, 100);
    holdTimer.current = setTimeout(() => {
      stopHold();
      if (keyRef.current && role) {
        setPanelOpen(true); // deja autentificat în această sesiune
      } else {
        setKeyValue("");
        setKeyError("");
        setKeyDialog(true);
      }
    }, HOLD_SECONDS * 1000);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setKeyDialog(false);
        stopHold();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      clearTimeout(holdTimer.current);
      clearInterval(holdTick.current);
      clearTimeout(toastTimer.current);
    };
  }, []);

  /* --------------------------------- randare --------------------------------- */

  const statusText = !snap
    ? problem
      ? `${problem.replace(/\.$/, "")}…`
      : "Se conectează…"
    : problem
      ? "Conexiune pierdută – se reîncearcă…"
      : phase === "ready"
        ? "Așteaptă pornirea cronometrului"
        : phase === "running"
          ? "Votarea este în desfășurare"
          : phase === "paused"
            ? "Cronometrul este în pauză"
            : "Votarea s-a încheiat";

  const canVote = phase === "running" && !snap?.voted && !busy;
  const holdRemaining = Math.max(0, Math.ceil(HOLD_SECONDS * (1 - holdProgress / 100)));

  return (
    <main ref={mainRef} className={s.page}>
      <header className={s.header}>
        <div className={s.brand}>
          <Image
            className={s.logo}
            src="/logo.webp"
            alt="Logoul IPLT Gheorghe Asachi"
            width={61}
            height={61}
            priority
            unoptimized
            draggable={false}
            onPointerDown={startHold}
            onPointerUp={stopHold}
            onPointerCancel={stopHold}
            onLostPointerCapture={stopHold}
            onContextMenu={(e) => e.preventDefault()}
          />
          <div>
            <div className={s.eyebrow}>IPLT · Mun. Ungheni</div>
            <div className={s.school}>„Gheorghe Asachi”</div>
            <div className={s.subtitle}>Dezbatere școlară</div>
          </div>
        </div>
        <div className={s.clock}>
          <div className={s.clockLabel}>Timp rămas</div>
          <div className={s.clockValue}>{snap ? formatTime(remainingMs) : "--:--"}</div>
        </div>
      </header>

      <div className={s.status}>
        <span className={`${s.dot} ${problem ? s.dotOffline : ""}`} />
        <span>{statusText}</span>
      </div>

      {view === "vote" && snap && (
        <VoteView
          phase={phase}
          voted={snap.voted}
          canVote={canVote}
          onVote={vote}
        />
      )}

      {view === "panel" && snap && role && (
        <Panel
          snap={snap}
          phase={phase}
          remainingMs={remainingMs}
          role={role}
          busy={busy}
          onAction={admin}
          onClose={() => setPanelOpen(false)}
        />
      )}

      {view === "final" && snap && (
        <ResultCard
          badge="Dezbatere încheiată"
          title="Rezultatul final"
          lead="Votarea s-a încheiat. Iată rezultatul voturilor."
          votes={snap.votes}
        >
          <p className={s.note}>Mulțumim tuturor pentru participare!</p>
        </ResultCard>
      )}

      {!snap && (
        <div className={s.card}>
          <p className={s.note}>{problem ? "Se reîncearcă automat. Dacă problema continuă, anunță organizatorul." : "Se încarcă dezbaterea…"}</p>
        </div>
      )}

      <Footer />

      {toast && (
        <div className={s.toast} role="status" aria-live="polite">
          {toast}
        </div>
      )}

      {keyDialog && (
        <div className={s.overlay} role="dialog" aria-modal="true" aria-labelledby="key-title">
          <form className={s.dialog} onSubmit={submitKey}>
            <h2 id="key-title">Introdu cheia</h2>
            <p>Cheia de organizator sau cea pentru accesul la scor.</p>
            <input
              className={s.input}
              type="password"
              autoComplete="off"
              placeholder="Introdu cheia"
              aria-label="Cheie"
              autoFocus
              value={keyValue}
              onChange={(e) => setKeyValue(e.target.value)}
            />
            <div className={s.dialogActions}>
              <button type="submit">Continuă</button>
              <button type="button" onClick={() => setKeyDialog(false)}>
                Anulează
              </button>
            </div>
            <div className={s.dialogError} aria-live="polite">
              {keyError}
            </div>
          </form>
        </div>
      )}

      {holdOpen && (
        <div className={`${s.overlay} ${s.overlayPassive}`} role="dialog" aria-modal="true" aria-labelledby="hold-title">
          <div className={s.dialog}>
            <h2 id="hold-title">Ține apăsat pe logo</h2>
            <p>
              {holdProgress >= 100
                ? "Gata."
                : `Mai ține apăsat… ${holdRemaining} secunde. Eliberează pentru a anula.`}
            </p>
            <div className={s.progress}>
              <div className={s.progressBar} style={{ width: `${holdProgress}%` }} />
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

function Footer() {
  return (
    <footer className={s.footer}>
      <span>IPLT „Gheorghe Asachi” · Ungheni</span>
      <span>
        Elaborat de{" "}
        <a className={s.credit} href="https://racustefan.com" target="_blank" rel="noopener noreferrer">
          Racu Ștefan
        </a>
      </span>
    </footer>
  );
}

/* ================================ Pagina de vot ================================ */

function VoteView({
  phase,
  voted,
  canVote,
  onVote,
}: {
  phase: Phase | null;
  voted: Team | null;
  canVote: boolean;
  onVote: (team: Team) => void;
}) {
  const note =
    phase === "ready"
      ? "Votarea nu a început încă. Pagina se actualizează singură când organizatorul pornește cronometrul."
      : phase === "paused"
        ? "Votarea este oprită temporar de organizator."
        : voted
          ? "Mulțumim! Votul tău a fost înregistrat."
          : "Alege o singură echipă pentru a vota.";

  return (
    <section aria-label="Pagina de votare">
      <div className={s.card}>
        <div className={s.intro}>
          <div className={s.badge}>Moțiunea dezbaterii</div>
          <h1>{MOTION}</h1>
          <div className={s.rule} />
        </div>
        <div className={s.teams}>
          <TeamCard
            name="PRO"
            teamTitle={TEAM_NAMES.pro}
            tag="Pentru moțiune"
            people={PARTICIPANTS.pro}
            buttonLabel="Votează PRO"
            disabled={!canVote}
            chosen={voted === "pro"}
            onClick={() => onVote("pro")}
          />
          <TeamCard
            contra
            name="CONTRA"
            teamTitle={TEAM_NAMES.contra}
            tag="Împotriva moțiunii"
            people={PARTICIPANTS.contra}
            buttonLabel="Votează CONTRA"
            disabled={!canVote}
            chosen={voted === "contra"}
            onClick={() => onVote("contra")}
          />
        </div>
        <p className={s.note}>{note}</p>
      </div>
    </section>
  );
}

function TeamCard(props: {
  name: string;
  teamTitle: string;
  tag: string;
  people: string[];
  buttonLabel: string;
  disabled: boolean;
  chosen: boolean;
  contra?: boolean;
  onClick: () => void;
}) {
  return (
    <article className={`${s.team} ${props.contra ? s.contra : ""}`}>
      <div className={s.teamHead}>
        <div className={s.teamRow}>
          <div className={s.teamName}>{props.name}</div>
          <div className={s.teamTag}>{props.tag}</div>
        </div>
        <div className={s.teamTitle}>„{props.teamTitle}”</div>
        <ul className={s.names}>
          {props.people.map((person, i) => (
            <li key={i}>{person.trim() || `Loc pentru participantul ${i + 1}`}</li>
          ))}
        </ul>
      </div>
      <div className={s.teamFoot}>
        <button
          className={`${s.button} ${props.chosen ? s.chosen : ""}`}
          type="button"
          disabled={props.disabled}
          onClick={props.onClick}
        >
          {props.chosen ? "Votul tău ✓" : props.buttonLabel}
        </button>
      </div>
    </article>
  );
}

/* ============================ Rezultat (cerc + numere) ============================ */

function ResultCard({
  badge,
  title,
  lead,
  votes,
  wide,
  children,
}: {
  badge: string;
  title: string;
  lead: string;
  votes: { pro: number; contra: number } | null;
  wide?: boolean; // pe ecrane late: scorul în stânga, controalele în dreapta
  children?: React.ReactNode;
}) {
  const t = tally(votes);
  const share = t.total ? t.percentage / 100 : 0;
  return (
    <section>
      <div className={`${s.card} ${wide ? s.cardPanel : ""}`}>
        <div className={`${s.intro} ${s.centerTitle}`} style={{ marginBottom: 12 }}>
          <div className={s.badge}>{badge}</div>
          <h1>{title}</h1>
        </div>
        <p className={s.lead}>{lead}</p>
        <div className={`${s.split} ${wide ? s.splitWide : ""}`}>
        <div className={s.result}>
          <div className={s.ring}>
            <svg viewBox="0 0 200 200" role="img" aria-label="Cerc procentual">
              <circle className={s.ringTrack} cx="100" cy="100" r="75" />
              <circle
                className={`${s.ringValue} ${t.leader === "CONTRA" ? s.ringValueContra : ""}`}
                cx="100"
                cy="100"
                r="75"
                strokeDasharray={`${RING_LENGTH * share} ${RING_LENGTH}`}
              />
            </svg>
            <div className={s.ringCenter}>
              <div className={s.ringLabel}>{votes ? (t.leader ?? "ÎN AȘTEPTARE") : "ÎN AȘTEPTARE"}</div>
              <div className={s.ringPercent}>{t.total ? `${t.percentage}%` : "—"}</div>
            </div>
          </div>
          <div className={s.counts}>
            <div className={s.countRow}>
              <span className={s.countLabel}>PRO · „{TEAM_NAMES.pro}”</span>
              <span className={s.countNumber}>{t.pro}</span>
            </div>
            <div className={s.countRow}>
              <span className={s.countLabel}>CONTRA · „{TEAM_NAMES.contra}”</span>
              <span className={s.countNumber}>{t.contra}</span>
            </div>
            <div className={s.total}>Total voturi: {t.total}</div>
          </div>
        </div>
        <div className={s.splitSide}>{children}</div>
        </div>
      </div>
    </section>
  );
}

/* ============================== Panou organizator ============================== */

function Panel({
  snap,
  phase,
  remainingMs,
  role,
  busy,
  onAction,
  onClose,
}: {
  snap: Snapshot;
  phase: Phase | null;
  remainingMs: number;
  role: Role;
  busy: boolean;
  onAction: (action: AdminAction, okMessage?: string) => void;
  onClose: () => void;
}) {
  const adjustable = phase === "running" || phase === "paused";

  return (
    <section aria-label="Panou organizator">
      <ResultCard
        badge={role === "admin" ? "Panou organizator" : "Scor live"}
        title="Scor live"
        lead="Scorul se actualizează automat pentru toți cei care au acces. Elevii nu îl văd până la final."
        votes={snap.votes}
        wide
      >
        {role === "admin" && (
          <div className={s.controls}>
            <h2 className={s.controlsTitle}>Control cronometru · {formatTime(remainingMs)}</h2>

            <div className={s.controlGroup}>
              <div className={s.controlLabel}>Cronometru</div>
              <div className={s.btnRow}>
                {phase === "ready" && (
                  <button className={s.button} type="button" disabled={busy} onClick={() => onAction({ type: "start" }, "Cronometrul a pornit.")}>
                    ▶ Pornește
                  </button>
                )}
                {phase === "running" && (
                  <button className={s.button} type="button" disabled={busy} onClick={() => onAction({ type: "pause" }, "Cronometrul este în pauză.")}>
                    ⏸ Pauză
                  </button>
                )}
                {phase === "paused" && (
                  <button className={s.button} type="button" disabled={busy} onClick={() => onAction({ type: "resume" }, "Cronometrul a fost reluat.")}>
                    ▶ Reia
                  </button>
                )}
                <button
                  className={`${s.button} ${s.btnGhost}`}
                  type="button"
                  disabled={busy || phase === "ready"}
                  onClick={() => onAction({ type: "reset_timer" }, "Cronometrul a fost resetat (voturile se păstrează).")}
                >
                  ↺ Resetează cronometrul
                </button>
              </div>
            </div>

            <div className={s.controlGroup}>
              <div className={s.controlLabel}>Ajustează timpul rămas</div>
              <div className={s.btnRow}>
                {[-30, -10, 10, 30, 60].map((sec) => (
                  <button
                    key={sec}
                    className={`${s.button} ${s.btnGhost}`}
                    type="button"
                    disabled={busy || !adjustable}
                    onClick={() => onAction({ type: "adjust", seconds: sec })}
                  >
                    {sec > 0 ? "+" : "−"}
                    {Math.abs(sec) >= 60 ? `${Math.abs(sec) / 60} min` : `${Math.abs(sec)} s`}
                  </button>
                ))}
              </div>
            </div>

            <div className={s.controlGroup}>
              <div className={s.controlLabel}>Durata rundei</div>
              <DurationForm
                key={snap.durationMs}
                initialSeconds={Math.round(snap.durationMs / 1000)}
                busy={busy}
                note={phase === "ready" ? null : "Se aplică la următoarea resetare."}
                onSubmit={(seconds) => onAction({ type: "set_duration", seconds }, "Durata a fost schimbată.")}
              />
            </div>

            <div className={s.controlGroup}>
              <div className={s.controlLabel}>Rundă nouă</div>
              <button
                className={`${s.button} ${s.btnDanger}`}
                type="button"
                disabled={busy}
                onClick={() => {
                  if (window.confirm("Ștergi toate voturile și resetezi cronometrul? Elevii vor putea vota din nou.")) {
                    onAction({ type: "new_round" }, "Rundă nouă pregătită. Voturile au fost șterse.");
                  }
                }}
              >
                Șterge voturile și resetează tot
              </button>
            </div>
          </div>
        )}

        <p className={s.note}>
          <button className={`${s.button} ${s.btnGhost}`} type="button" onClick={onClose} style={{ maxWidth: 260 }}>
            Închide panoul
          </button>
        </p>
      </ResultCard>
    </section>
  );
}

function DurationForm({
  initialSeconds,
  busy,
  note,
  onSubmit,
}: {
  initialSeconds: number;
  busy: boolean;
  note: string | null;
  onSubmit: (seconds: number) => void;
}) {
  const [minutes, setMinutes] = useState(String(Math.floor(initialSeconds / 60)));
  const [seconds, setSeconds] = useState(String(initialSeconds % 60));

  return (
    <>
      <form
        className={s.durationForm}
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit((Number(minutes) || 0) * 60 + (Number(seconds) || 0));
        }}
      >
        <label>
          <input className={s.input} type="number" min={0} max={60} inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
          min
        </label>
        <label>
          <input className={s.input} type="number" min={0} max={59} inputMode="numeric" value={seconds} onChange={(e) => setSeconds(e.target.value)} />
          sec
        </label>
        <button className={s.button} type="submit" disabled={busy}>
          Setează durata
        </button>
      </form>
      {note && <div className={s.total}>{note}</div>}
    </>
  );
}
