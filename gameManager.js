const QUESTION_DURATION_MS = 20000;
const NETWORK_GRACE_MS = 300;

class GameManager {
  constructor(questions) {
    this.questions = questions;
    this.resetGame();
  }

  resetGame() {
    clearTimeout(this.questionTimer);
    this.phase = "LOBBY"; // LOBBY | QUESTION | REVEAL | LEADERBOARD | FINISHED
    this.currentIndex = -1;
    this.questionStartAt = null;
    this.questionEndAt = null;
    this.questionTimer = null;
    this.players = new Map();
    this.questionStats = new Map();
  }

  upsertPlayer(playerId, name) {
    const cleanName = String(name || "").trim().slice(0, 40) || "Người chơi";
    if (this.players.has(playerId)) {
      const existing = this.players.get(playerId);
      existing.name = cleanName;
      return existing;
    }
    const player = {
      playerId,
      name: cleanName,
      score: 0,
      correctCount: 0,
      correctTimeMs: 0,
      totalAnsweredMs: 0,
      answers: new Map()
    };
    this.players.set(playerId, player);
    return player;
  }

  startQuestion(index, onAutoReveal) {
    if (index < 0 || index >= this.questions.length) {
      return { ok: false, error: "INVALID_QUESTION_INDEX" };
    }
    clearTimeout(this.questionTimer);

    const now = Date.now();
    this.currentIndex = index;
    this.phase = "QUESTION";
    this.questionStartAt = now;
    this.questionEndAt = now + QUESTION_DURATION_MS;

    this.questionStats.set(index, {
      countByOption: [0, 0, 0, 0],
      correctCount: 0,
      totalSubmissions: 0
    });

    this.questionTimer = setTimeout(() => {
      const payload = this.revealAnswer();
      if (payload && typeof onAutoReveal === "function") {
        onAutoReveal(payload);
      }
    }, QUESTION_DURATION_MS);

    const q = this.questions[index];
    return {
      ok: true,
      payload: {
        questionIndex: index,
        totalQuestions: this.questions.length,
        level: q.level,
        prompt: q.prompt,
        options: q.options,
        durationMs: QUESTION_DURATION_MS,
        questionStartAt: this.questionStartAt,
        questionEndAt: this.questionEndAt
      }
    };
  }

  submitAnswer(playerId, questionIndex, optionIndex) {
    const now = Date.now();
    const player = this.players.get(playerId);
    if (!player) return { ok: false, reason: "PLAYER_NOT_FOUND" };
    if (this.phase !== "QUESTION" || questionIndex !== this.currentIndex) {
      return { ok: false, reason: "QUESTION_CLOSED" };
    }
    if (now > this.questionEndAt + NETWORK_GRACE_MS) {
      return { ok: false, reason: "TIME_EXPIRED" };
    }
    if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex > 3) {
      return { ok: false, reason: "INVALID_OPTION" };
    }
    if (player.answers.has(questionIndex)) {
      return { ok: false, reason: "ALREADY_ANSWERED" };
    }

    const q = this.questions[questionIndex];
    const elapsedMs = Math.min(
      QUESTION_DURATION_MS,
      Math.max(0, now - this.questionStartAt)
    );
    const isCorrect = optionIndex === q.correctIndex;
    const pointsEarned = isCorrect ? 10 : 0;

    player.answers.set(questionIndex, {
      optionIndex,
      submittedAt: now,
      elapsedMs,
      isCorrect,
      pointsEarned
    });
    player.totalAnsweredMs += elapsedMs;

    if (isCorrect) {
      player.score += 10;
      player.correctCount += 1;
      player.correctTimeMs += elapsedMs;
    }

    const stats = this.questionStats.get(questionIndex);
    if (stats) {
      stats.countByOption[optionIndex] += 1;
      stats.totalSubmissions += 1;
      if (isCorrect) stats.correctCount += 1;
    }

    return {
      ok: true,
      elapsedMs,
      isCorrect,
      pointsEarned,
      score: player.score,
      correctTimeMs: player.correctTimeMs
    };
  }

  revealAnswer() {
    clearTimeout(this.questionTimer);
    if (this.currentIndex < 0) return null;
    this.phase = "REVEAL";
    return this.getRevealPayload();
  }

  getRevealPayload() {
    const q = this.questions[this.currentIndex];
    const stats = this.questionStats.get(this.currentIndex) || {
      countByOption: [0, 0, 0, 0],
      correctCount: 0,
      totalSubmissions: 0
    };
    return {
      questionIndex: this.currentIndex,
      totalQuestions: this.questions.length,
      correctIndex: q.correctIndex,
      explanation: q.explanation || "",
      stats,
      totalPlayers: this.players.size
    };
  }

  getLeaderboard(markPhase = null) {
    if (markPhase) this.phase = markPhase;

    const rows = Array.from(this.players.values()).map((p) => ({
      playerId: p.playerId,
      name: p.name,
      score: p.score,
      correctCount: p.correctCount,
      correctTimeMs: p.correctTimeMs,
      totalAnsweredMs: p.totalAnsweredMs
    }));

    rows.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.correctTimeMs !== b.correctTimeMs) return a.correctTimeMs - b.correctTimeMs;
      return a.name.localeCompare(b.name, "vi");
    });

    let currentRank = 0;
    for (let i = 0; i < rows.length; i++) {
      if (i === 0) {
        currentRank = 1;
      } else {
        const prev = rows[i - 1];
        const curr = rows[i];
        const isTie =
          curr.score === prev.score &&
          curr.correctTimeMs === prev.correctTimeMs;
        if (!isTie) currentRank = i + 1;
      }
      rows[i].rank = currentRank;
    }

    return {
      phase: this.phase,
      questionIndex: this.currentIndex,
      totalQuestions: this.questions.length,
      playerCount: this.players.size,
      leaderboard: rows,
      champions: rows.filter((r) => r.rank === 1)
    };
  }

  getPlayerSnapshot(playerId) {
    const player = this.players.get(playerId);
    if (!player) return null;
    const { leaderboard } = this.getLeaderboard(null);
    const ranked = leaderboard.find((r) => r.playerId === playerId);
    const myAnswer = this.currentIndex >= 0 ? player.answers.get(this.currentIndex) : null;
    const currentQuestion = this.currentIndex >= 0 ? this.questions[this.currentIndex] : null;

    return {
      playerId,
      name: player.name,
      score: player.score,
      correctCount: player.correctCount,
      correctTimeMs: player.correctTimeMs,
      rank: ranked ? ranked.rank : null,
      phase: this.phase,
      questionIndex: this.currentIndex,
      totalQuestions: this.questions.length,
      question:
        this.phase === "QUESTION" && currentQuestion
          ? {
              questionIndex: this.currentIndex,
              totalQuestions: this.questions.length,
              level: currentQuestion.level,
              prompt: currentQuestion.prompt,
              options: currentQuestion.options,
              questionStartAt: this.questionStartAt,
              questionEndAt: this.questionEndAt
            }
          : null,
      answeredCurrent: Boolean(myAnswer),
      myAnswer: myAnswer || null,
      reveal:
        (this.phase === "REVEAL" || this.phase === "LEADERBOARD" || this.phase === "FINISHED") &&
        currentQuestion
          ? {
              questionIndex: this.currentIndex,
              correctIndex: currentQuestion.correctIndex,
              explanation: currentQuestion.explanation || ""
            }
          : null,
      leaderboard:
        this.phase === "LEADERBOARD" || this.phase === "FINISHED" ? leaderboard : []
    };
  }

  buildExportRows() {
    const { leaderboard } = this.getLeaderboard(null);
    return leaderboard.map((row) => {
      const player = this.players.get(row.playerId);
      const record = {
        "Hạng": row.rank,
        "Họ và tên": row.name,
        "Tổng điểm": row.score,
        "Số câu đúng": row.correctCount,
        "Tổng thời gian trả lời đúng (ms)": row.correctTimeMs,
        "Tổng thời gian trả lời đúng (s)": Number((row.correctTimeMs / 1000).toFixed(3))
      };
      this.questions.forEach((q, idx) => {
        const ans = player?.answers.get(idx);
        if (!ans) {
          record[`Câu ${idx + 1}`] = "Bỏ qua";
        } else {
          const letter = ["A", "B", "C", "D"][ans.optionIndex];
          record[`Câu ${idx + 1}`] = `${letter} (${ans.isCorrect ? "+10" : "0"} | ${ans.elapsedMs}ms)`;
        }
      });
      return record;
    });
  }
}

module.exports = { GameManager, QUESTION_DURATION_MS };
