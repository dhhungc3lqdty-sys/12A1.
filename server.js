const path = require("path");
const crypto = require("crypto");
const express = require("express");
const http = require("http");
const QRCode = require("qrcode");
const XLSX = require("xlsx");
const { Server } = require("socket.io");

const QUESTIONS = require("./src/questions");
const { GameManager } = require("./src/gameManager");

const PORT = process.env.PORT || 3000;
const ADMIN_PIN = process.env.ADMIN_PIN || "1234";

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*" }
});

const game = new GameManager(QUESTIONS);
const adminSockets = new Set();

app.use(express.static(path.join(__dirname, "public")));

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.get("/admin", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "admin.html"));
});

app.get("/api/qr", async (req, res) => {
  try {
    const protocol = req.headers["x-forwarded-proto"] || req.protocol || "http";
    const host = req.headers["x-forwarded-host"] || req.get("host");
    const joinUrl = `${protocol}://${host}/`;
    const dataUrl = await QRCode.toDataURL(joinUrl, {
      margin: 2,
      width: 320,
      color: { dark: "#071330", light: "#FFFFFF" }
    });
    res.json({ joinUrl, dataUrl });
  } catch (err) {
    res.status(500).json({ error: "QR_FAILED" });
  }
});

app.get("/api/export", (req, res) => {
  if (req.query.pin !== ADMIN_PIN) {
    return res.status(401).send("Sai mã PIN quản trị.");
  }
  const rows = game.buildExportRows();
  const ws = XLSX.utils.json_to_sheet(
    rows.length
      ? rows
      : [{ "Thông báo": "Chưa có dữ liệu người chơi." }]
  );
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "KetQua");

  const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="ket-qua-chu-de-4-hdtn12-${stamp}.xlsx"`
  );
  res.setHeader(
    "Content-Type",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  );
  res.send(buffer);
});

function broadcastAdminSummary() {
  const summary = game.getLeaderboard(null);
  for (const socketId of adminSockets) {
    io.to(socketId).emit("admin:summary", {
      ...summary,
      currentQuestion:
        game.currentIndex >= 0 ? QUESTIONS[game.currentIndex] : null,
      questionStartAt: game.questionStartAt,
      questionEndAt: game.questionEndAt,
      stats: game.questionStats.get(game.currentIndex) || null
    });
  }
}

io.on("connection", (socket) => {
  socket.emit("game:sync", {
    phase: game.phase,
    questionIndex: game.currentIndex,
    totalQuestions: QUESTIONS.length,
    playerCount: game.players.size
  });

  socket.on("admin:auth", (pin, ack) => {
    const ok = String(pin || "") === String(ADMIN_PIN);
    if (ok) {
      adminSockets.add(socket.id);
      const summary = game.getLeaderboard(null);
      socket.emit("admin:summary", {
        ...summary,
        currentQuestion:
          game.currentIndex >= 0 ? QUESTIONS[game.currentIndex] : null,
        questionStartAt: game.questionStartAt,
        questionEndAt: game.questionEndAt,
        stats: game.questionStats.get(game.currentIndex) || null
      });
    }
    if (typeof ack === "function") ack({ ok });
  });

  socket.on("player:join", ({ playerId, name }, ack) => {
    const safeId =
      typeof playerId === "string" && playerId.length >= 6
        ? playerId.slice(0, 64)
        : `p_${crypto.randomUUID()}`;
    const player = game.upsertPlayer(safeId, name);
    const snapshot = game.getPlayerSnapshot(player.playerId);
    if (typeof ack === "function") ack({ ok: true, snapshot });
    broadcastAdminSummary();
  });

  socket.on("player:sync", ({ playerId }, ack) => {
    if (!playerId) return;
    const snapshot = game.getPlayerSnapshot(playerId);
    if (typeof ack === "function") ack({ ok: Boolean(snapshot), snapshot });
  });

  socket.on("player:answer", ({ playerId, questionIndex, optionIndex }, ack) => {
    const result = game.submitAnswer(playerId, questionIndex, optionIndex);
    if (typeof ack === "function") ack(result);
    broadcastAdminSummary();
  });

  socket.on("admin:start_game", (ack) => {
    if (!adminSockets.has(socket.id)) return;
    const res = game.startQuestion(0, (revealPayload) => {
      io.emit("game:reveal", revealPayload);
      broadcastAdminSummary();
    });
    if (res.ok) {
      io.emit("game:question", res.payload);
      broadcastAdminSummary();
    }
    if (typeof ack === "function") ack(res);
  });

  socket.on("admin:next_question", (ack) => {
    if (!adminSockets.has(socket.id)) return;
    const nextIdx = game.currentIndex + 1;
    if (nextIdx >= QUESTIONS.length) {
      const finalData = game.getLeaderboard("FINISHED");
      io.emit("game:finished", finalData);
      broadcastAdminSummary();
      if (typeof ack === "function") ack({ ok: true, finished: true });
      return;
    }
    const res = game.startQuestion(nextIdx, (revealPayload) => {
      io.emit("game:reveal", revealPayload);
      broadcastAdminSummary();
    });
    if (res.ok) {
      io.emit("game:question", res.payload);
      broadcastAdminSummary();
    }
    if (typeof ack === "function") ack(res);
  });

  socket.on("admin:reveal", (ack) => {
    if (!adminSockets.has(socket.id)) return;
    const payload = game.revealAnswer();
    if (payload) {
      io.emit("game:reveal", payload);
      broadcastAdminSummary();
    }
    if (typeof ack === "function") ack({ ok: Boolean(payload) });
  });

  socket.on("admin:leaderboard", (ack) => {
    if (!adminSockets.has(socket.id)) return;
    const data = game.getLeaderboard("LEADERBOARD");
    io.emit("game:leaderboard", data);
    broadcastAdminSummary();
    if (typeof ack === "function") ack({ ok: true });
  });

  socket.on("admin:finish", (ack) => {
    if (!adminSockets.has(socket.id)) return;
    const data = game.getLeaderboard("FINISHED");
    io.emit("game:finished", data);
    broadcastAdminSummary();
    if (typeof ack === "function") ack({ ok: true });
  });

  socket.on("admin:reset", (ack) => {
    if (!adminSockets.has(socket.id)) return;
    game.resetGame();
    io.emit("game:reset", { phase: "LOBBY", totalQuestions: QUESTIONS.length });
    broadcastAdminSummary();
    if (typeof ack === "function") ack({ ok: true });
  });

  socket.on("disconnect", () => {
    adminSockets.delete(socket.id);
  });
});

server.listen(PORT, () => {
  console.log(`Quiz server running on http://localhost:${PORT}`);
  console.log(`Admin console: http://localhost:${PORT}/admin (PIN: ${ADMIN_PIN})`);
});
