// Motor del joc. S'executa al navegador de l'amfitrió, que fa de "servidor" per a la resta.
(function () {
  const QUESTIONS = window.QUESTIONS;
  const YESNO = window.YESNO_QUESTIONS || [];
  const MODES = ["normal", "impostor", "siono"];

  const DEFAULT_SETTINGS = { mode: "normal", lives: 3, comodins: 1, rounds: 8, picant: true, autoCheck: true, seconds: 10 };

  const clampInt = (v, min, max, def) => {
    const n = parseInt(v, 10);
    return Number.isNaN(n) ? def : Math.max(min, Math.min(max, n));
  };

  function sanitizeSettings(s = {}) {
    return {
      mode: MODES.includes(s.mode) ? s.mode : "normal",
      lives: clampInt(s.lives, 1, 10, DEFAULT_SETTINGS.lives),
      comodins: clampInt(s.comodins, 0, 5, DEFAULT_SETTINGS.comodins),
      rounds: clampInt(s.rounds, 1, 30, DEFAULT_SETTINGS.rounds),
      picant: s.picant !== false,
      autoCheck: s.autoCheck !== false,
      seconds: clampInt(s.seconds, 3, 60, DEFAULT_SETTINGS.seconds),
    };
  }

  function createRoom(code, hostToken, hostName) {
    const room = {
      code,
      hostToken,
      players: [],
      settings: { ...DEFAULT_SETTINGS },
      phase: "lobby",
      round: 0,
      lives: 0,
      comodins: 0,
      used: [],
      current: null,
      impostorScore: {},
      groupScore: 0,
      ynUsed: [],
      shots: {},
    };
    addPlayer(room, hostToken, hostName);
    return room;
  }

  function addPlayer(room, token, name) {
    let p = room.players.find((x) => x.token === token);
    if (!p) {
      p = { token, name, connected: true };
      room.players.push(p);
    } else if (name) p.name = name;
    return p;
  }

  function pickQuestion(room) {
    const ok = (q) => room.settings.picant || !q.picant;
    let pool = QUESTIONS.map((q, i) => ({ q, i })).filter(({ q, i }) => ok(q) && !room.used.includes(i));
    if (!pool.length) {
      room.used = [];
      pool = QUESTIONS.map((q, i) => ({ q, i })).filter(({ q }) => ok(q));
    }
    const { i } = pool[Math.floor(Math.random() * pool.length)];
    room.used.push(i);
    return i;
  }

  function startRound(room) {
    room.round += 1;
    const participants = room.players.map((p) => p.token);
    let impostor = null;
    if (room.settings.mode === "impostor" && participants.length >= 3)
      impostor = participants[Math.floor(Math.random() * participants.length)];
    room.current = {
      qi: pickQuestion(room),
      impostor,
      participants,
      numbers: {},
      ready: [],
      played: [],
      discarded: [],
      errors: 0,
      lastError: null,
      comodiVotes: null,
      comodiHint: null,
      votes: {},
      voteResult: null,
      reward: null,
      result: null,
    };
    room.phase = "writing";
  }

  /* ---------- Mode Sí o No 🥃 ---------- */

  function pickYesNo(room) {
    const ok = (q) => room.settings.picant || !q.picant;
    room.ynUsed = room.ynUsed || [];
    let pool = YESNO.map((q, i) => ({ q, i })).filter(({ q, i }) => ok(q) && !room.ynUsed.includes(i));
    if (!pool.length) {
      room.ynUsed = [];
      pool = YESNO.map((q, i) => ({ q, i })).filter(({ q }) => ok(q));
    }
    const { i } = pool[Math.floor(Math.random() * pool.length)];
    room.ynUsed.push(i);
    return i;
  }

  function startYesNo(room, now = Date.now()) {
    room.round += 1;
    room.current = {
      yn: true,
      qi: pickYesNo(room),
      participants: room.players.map((p) => p.token),
      answers: {},
      deadline: now + room.settings.seconds * 1000,
      result: null,
    };
    room.phase = "yesno";
  }

  // Tanca la pregunta: el grup amb menys gent beu. Qui no ha respost també beu.
  function resolveYesNo(room) {
    const c = room.current;
    const yes = c.participants.filter((t) => c.answers[t] === "yes");
    const no = c.participants.filter((t) => c.answers[t] === "no");
    const none = c.participants.filter((t) => !c.answers[t]);
    let loser; // "yes" | "no" | "tie" | "unanimous"
    if (!yes.length || !no.length) loser = "unanimous";
    else if (yes.length === no.length) loser = "tie";
    else loser = yes.length < no.length ? "yes" : "no";
    const drinkers = [...(loser === "yes" || loser === "tie" ? yes : []), ...(loser === "no" || loser === "tie" ? no : []), ...none];
    room.shots = room.shots || {};
    drinkers.forEach((t) => (room.shots[t] = (room.shots[t] || 0) + 1));
    c.result = { yes, no, none, loser, drinkers };
    room.phase = "ynResult";
  }

  function checkYesNoDone(room) {
    const c = room.current;
    if (room.phase === "yesno" && c.participants.every((t) => c.answers[t])) resolveYesNo(room);
  }

  // El crida l'amfitrió periòdicament. Retorna true si ha canviat alguna cosa.
  function tick(room, now = Date.now()) {
    if (room.phase === "yesno" && now >= room.current.deadline) {
      resolveYesNo(room);
      return true;
    }
    return false;
  }

  function remaining(room) {
    const c = room.current;
    const done = new Set([...c.played.map((x) => x.token), ...c.discarded.map((x) => x.token)]);
    return c.participants.filter((t) => !done.has(t));
  }

  function lose(room) {
    room.phase = "gameOver";
    room.current.result = "lost";
  }

  function finishOrderingIfDone(room) {
    if (remaining(room).length > 0) return;
    if (room.lives <= 0) return lose(room);
    if (room.current.impostor) room.phase = "voting";
    else endRound(room);
  }

  function endRound(room) {
    const c = room.current;
    room.phase = "roundEnd";
    c.reward = null;
    if (room.round % 3 === 0) {
      room.comodins += 1;
      c.reward = "+1 comodí";
    } else if (room.round % 4 === 0) {
      room.lives += 1;
      c.reward = "+1 vida";
    }
    if (room.round >= room.settings.rounds) {
      room.phase = "gameOver";
      c.result = "won";
    }
  }

  function playCard(room, token, byComodi = false) {
    const c = room.current;
    if (!remaining(room).includes(token)) return;
    const auto = room.settings.autoCheck;
    const myNum = auto ? c.numbers[token] : null;
    c.played.push({ token, number: myNum, byComodi });
    if (auto) {
      const lower = remaining(room).filter((t) => c.numbers[t] < myNum);
      if (lower.length) {
        room.lives -= 1;
        c.errors += 1;
        c.lastError = { by: token, number: myNum, lower: lower.map((t) => ({ token: t, number: c.numbers[t] })) };
        lower.sort((a, b) => c.numbers[a] - c.numbers[b]).forEach((t) => c.discarded.push({ token: t, number: c.numbers[t] }));
      }
    }
    c.comodiVotes = null;
    if (room.lives <= 0) return lose(room);
    finishOrderingIfDone(room);
  }

  function removeFromRound(room, token) {
    const c = room.current;
    if (!c || !c.participants.includes(token)) return;
    c.participants = c.participants.filter((t) => t !== token);
    c.ready = c.ready.filter((t) => t !== token);
    if (room.phase === "writing" && c.participants.length && c.ready.length === c.participants.length) room.phase = "playing";
    if (room.phase === "playing") finishOrderingIfDone(room);
    if (room.phase === "voting") checkVotes(room);
    if (room.phase === "yesno") checkYesNoDone(room);
  }

  function checkVotes(room) {
    const c = room.current;
    const voters = c.participants.filter((t) => c.votes[t]);
    if (voters.length < c.participants.length) return;
    const tally = {};
    voters.forEach((v) => (tally[c.votes[v]] = (tally[c.votes[v]] || 0) + 1));
    const max = Math.max(0, ...Object.values(tally));
    const top = Object.keys(tally).filter((t) => tally[t] === max);
    const caught = top.length === 1 && top[0] === c.impostor;
    if (caught) room.groupScore += 1;
    else room.impostorScore[c.impostor] = (room.impostorScore[c.impostor] || 0) + 1;
    c.voteResult = { tally, caught };
    endRound(room);
  }

  const nameOf = (room, t) => room.players.find((p) => p.token === t)?.name ?? "?";

  // Aplica una acció d'un jugador. Retorna un missatge d'error o null.
  function handle(room, token, type, data = {}) {
    const isHost = token === room.hostToken;
    const c = room.current;
    switch (type) {
      case "join": {
        const name = String(data.name || "").trim().slice(0, 20);
        if (!name) return "Posa un nom";
        if (room.players.some((p) => p.token !== token && p.name.toLowerCase() === name.toLowerCase()))
          return "Aquest nom ja està agafat a la sala";
        addPlayer(room, token, name).connected = true;
        return null;
      }
      case "leave": {
        room.players = room.players.filter((p) => p.token !== token);
        if (room.hostToken === token && room.players[0]) room.hostToken = room.players[0].token;
        removeFromRound(room, token);
        return null;
      }
      case "settings":
        if (!isHost || room.phase !== "lobby") return null;
        room.settings = sanitizeSettings(data);
        return null;
      case "start":
        if (!isHost || !["lobby", "gameOver"].includes(room.phase)) return null;
        if (room.players.length < 2) return "Calen almenys 2 jugadors";
        if (room.settings.mode === "impostor" && room.players.length < 3) return "El mode impostor necessita almenys 3 jugadors";
        room.round = 0;
        room.lives = room.settings.lives;
        room.comodins = room.settings.comodins;
        room.groupScore = 0;
        room.impostorScore = {};
        room.shots = {};
        if (room.settings.mode === "siono") startYesNo(room);
        else startRound(room);
        return null;
      case "nextRound":
        if (isHost && room.phase === "roundEnd") startRound(room);
        if (isHost && room.phase === "ynResult") startYesNo(room);
        return null;
      case "skipQuestion":
        if (isHost && room.phase === "writing") {
          room.round -= 1;
          startRound(room);
        }
        if (isHost && room.phase === "yesno") {
          room.round -= 1;
          startYesNo(room);
        }
        return null;
      case "answer":
        if (room.phase !== "yesno" || !c.participants.includes(token) || !["yes", "no"].includes(data.v)) return null;
        if (Date.now() >= c.deadline) return null;
        c.answers[token] = data.v;
        checkYesNoDone(room);
        return null;
      case "endGame":
        if (isHost && room.phase === "ynResult") room.phase = "gameOver";
        return null;
      case "toLobby":
        if (!isHost) return null;
        room.phase = "lobby";
        room.current = null;
        room.round = 0;
        return null;
      case "ready": {
        if (room.phase !== "writing" || !c.participants.includes(token)) return null;
        if (room.settings.autoCheck) {
          const n = Number(String(data.number).replace(",", "."));
          if (String(data.number).trim() === "" || !Number.isFinite(n)) return "Escriu un número vàlid";
          c.numbers[token] = n;
        }
        if (!c.ready.includes(token)) c.ready.push(token);
        if (c.ready.length === c.participants.length) room.phase = "playing";
        return null;
      }
      case "unready":
        if (room.phase === "writing") c.ready = c.ready.filter((t) => t !== token);
        return null;
      case "play":
        if (room.phase === "playing") playCard(room, token);
        return null;
      case "manualError":
        if (!isHost || room.phase !== "playing" || room.settings.autoCheck) return null;
        room.lives -= 1;
        c.errors += 1;
        if (room.lives <= 0) lose(room);
        return null;
      case "comodi": {
        if (room.phase !== "playing" || room.comodins <= 0) return null;
        const rem = remaining(room);
        if (!rem.includes(token)) return null;
        c.comodiVotes = c.comodiVotes || [];
        if (!c.comodiVotes.includes(token)) c.comodiVotes.push(token);
        if (rem.every((t) => c.comodiVotes.includes(t))) {
          room.comodins -= 1;
          c.comodiVotes = null;
          if (room.settings.autoCheck) {
            const lowest = rem.reduce((a, b) => (c.numbers[a] <= c.numbers[b] ? a : b));
            c.comodiHint = `Comodí: ${nameOf(room, lowest)} tenia el número més baix (${c.numbers[lowest]}).`;
            playCard(room, lowest, true);
          } else {
            c.comodiHint = "Comodí: cadascú diu en veu alta quantes xifres té el seu número.";
          }
        }
        return null;
      }
      case "cancelComodi":
        if (room.phase === "playing") c.comodiVotes = null;
        return null;
      case "vote":
        if (room.phase !== "voting" || !c.participants.includes(token) || !c.participants.includes(data.target) || data.target === token) return null;
        c.votes[token] = data.target;
        checkVotes(room);
        return null;
      case "kick":
        if (!isHost || data.target === token) return null;
        room.players = room.players.filter((x) => x.token !== data.target);
        removeFromRound(room, data.target);
        return null;
    }
    return null;
  }

  function setConnected(room, token, connected) {
    const p = room.players.find((x) => x.token === token);
    if (p) p.connected = connected;
  }

  // Vista personalitzada per a cada jugador (sense filtrar números ni l'impostor abans d'hora)
  function viewFor(room, token) {
    const c = room.current;
    const view = {
      code: room.code,
      me: token,
      isHost: token === room.hostToken,
      phase: room.phase,
      settings: room.settings,
      round: room.round,
      lives: room.lives,
      comodins: room.comodins,
      players: room.players.map((p) => ({
        token: p.token,
        name: p.name,
        connected: p.connected,
        host: p.token === room.hostToken,
        impostorScore: room.impostorScore[p.token] || 0,
        shots: (room.shots || {})[p.token] || 0,
      })),
      groupScore: room.groupScore,
    };
    if (!c) return view;
    if (c.yn) {
      const open = room.phase === "yesno";
      view.yn = {
        participant: c.participants.includes(token),
        question: YESNO[c.qi]?.text ?? "?",
        myAnswer: c.answers[token] || null,
        answered: c.participants.filter((t) => c.answers[t]).length,
        total: c.participants.length,
        seconds: room.settings.seconds,
        // temps restant (no l'hora absoluta: els rellotges dels mòbils no estan sincronitzats)
        endsIn: open ? Math.max(0, c.deadline - Date.now()) : 0,
        result: c.result,
      };
      return view;
    }
    const q = QUESTIONS[c.qi];
    const amImpostor = c.impostor === token;
    const revealed = room.phase !== "writing";
    const ended = room.phase === "roundEnd" || room.phase === "gameOver";
    const showAll = ended || room.phase === "voting";
    view.round_ = {
      participant: c.participants.includes(token),
      myQuestion: amImpostor ? q.impostor : q.text,
      mainQuestion: revealed ? q.text : null,
      impostorQuestion: ended && c.impostor ? q.impostor : null,
      amImpostor: revealed && amImpostor,
      hasImpostor: !!c.impostor,
      impostor: ended ? c.impostor : null,
      ready: [...c.ready],
      waiting: c.participants.filter((t) => !c.ready.includes(t)),
      myNumber: c.numbers[token] ?? null,
      played: c.played.map((x) => ({ token: x.token, number: room.settings.autoCheck ? x.number : null, byComodi: x.byComodi })),
      discarded: c.discarded,
      remaining: room.phase === "playing" ? remaining(room) : [],
      voters: c.participants,
      errors: c.errors,
      lastError: c.lastError,
      comodiVotes: c.comodiVotes ? [...c.comodiVotes] : null,
      comodiHint: c.comodiHint,
      votes: room.phase === "voting" ? Object.keys(c.votes) : null,
      myVote: c.votes[token] || null,
      voteResult: c.voteResult,
      reward: c.reward,
      result: c.result,
      allNumbers: showAll && room.settings.autoCheck ? c.numbers : null,
    };
    return view;
  }

  window.Game = { createRoom, handle, viewFor, setConnected, tick };
})();
