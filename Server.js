const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');

const app = express();
app.use(cors());

const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: "*", // Allow connections from your Vercel site
        methods: ["GET", "POST"]
    }
});

// --- GAME STATE ---
// This state is now shared by EVERYONE connected
const STATE = {
    jackpot: {
        low: createRoom('low'),
        classic: createRoom('classic'),
        high: createRoom('high')
    },
    roulette: {
        status: 'waiting',
        timeLeft: 20,
        history: [],
        bets: [],
        outcome: null
    },
    coinflip: [],
    chat: []
};

// Config
const ROOM_CONFIG = {
    low: { min: 0.30, max: 5.00 },
    classic: { min: 2.50, max: 30.00 },
    high: { min: 10.00, max: 1000.00 }
};

function createRoom(id) {
    return { id, players: [], pot: 0, status: 'waiting', timeLeft: 45, winner: null };
}

// --- GAME LOOPS ---

// 1. GLOBAL TICKER (Runs every 100ms)
setInterval(() => {
    // JACKPOT LOGIC
    Object.keys(STATE.jackpot).forEach(id => {
        const room = STATE.jackpot[id];
        
        if (room.status === 'counting') {
            room.timeLeft -= 0.1;
            if (room.timeLeft <= 0) {
                // Start Spin
                room.status = 'spinning';
                // Pick winner logic
                const totalTickets = Math.floor(room.pot * 100);
                const winningTicket = Math.floor(Math.random() * totalTickets);
                let winner = room.players[0];
                let currentTicket = 0;
                
                // Find winner based on ticket range
                for(let p of room.players) {
                    const tickets = Math.floor(p.bet * 100);
                    if (winningTicket >= currentTicket && winningTicket < currentTicket + tickets) {
                        winner = p;
                        break;
                    }
                    currentTicket += tickets;
                }
                
                room.winner = winner;
                room.winningTicket = winningTicket;
                
                // Broadcast Spin Start
                io.emit('jackpot:spin', { roomId: id, winner, ticket: winningTicket });

                // Reset after animation (15s)
                setTimeout(() => {
                    room.players = [];
                    room.pot = 0;
                    room.status = 'waiting';
                    room.timeLeft = 45;
                    room.winner = null;
                    io.emit('jackpot:reset', { roomId: id });
                }, 15000); 
            }
        }
    });

    // ROULETTE LOGIC
    if (STATE.roulette.status === 'waiting') {
        STATE.roulette.timeLeft -= 0.1;
        if (STATE.roulette.timeLeft <= 0) {
            STATE.roulette.status = 'rolling';
            const outcome = Math.floor(Math.random() * 15); // 0-14
            STATE.roulette.outcome = outcome;
            
            io.emit('roulette:spin', { outcome });

            // Resolve bets & Reset after animation (8s)
            setTimeout(() => {
                STATE.roulette.history.unshift(outcome);
                if(STATE.roulette.history.length > 50) STATE.roulette.history.pop();
                STATE.roulette.bets = []; // Clear bets
                STATE.roulette.status = 'waiting';
                STATE.roulette.timeLeft = 20;
                io.emit('roulette:reset', { history: STATE.roulette.history });
            }, 8000);
        }
    }
}, 100);

// --- SOCKET CONNECTION ---
io.on('connection', (socket) => {
    console.log('User connected:', socket.id);

    // Send initial state to new user
    socket.emit('init', STATE);

    // HANDLE JACKPOT BET
    socket.on('jackpot:bet', (data) => {
        const { room, amount, user } = data;
        const gameRoom = STATE.jackpot[room];
        
        if (gameRoom.status !== 'waiting' && gameRoom.status !== 'counting') return;
        
        // Add Player
        gameRoom.pot += amount;
        gameRoom.players.unshift({ ...user, bet: amount, color: '#'+Math.floor(Math.random()*16777215).toString(16) });
        
        // Start timer if 2 players
        if (gameRoom.players.length >= 2 && gameRoom.status === 'waiting') {
            gameRoom.status = 'counting';
        }

        io.emit('jackpot:update', { roomId: room, data: gameRoom });
    });

    // HANDLE ROULETTE BET
    socket.on('roulette:bet', (data) => {
        if (STATE.roulette.status !== 'waiting') return;
        STATE.roulette.bets.push(data);
        io.emit('roulette:update_bets', STATE.roulette.bets);
    });

    // HANDLE CHAT
    socket.on('chat:msg', (msg) => {
        STATE.chat.push(msg);
        if(STATE.chat.length > 50) STATE.chat.shift();
        io.emit('chat:new', msg);
    });

    socket.on('disconnect', () => {
        console.log('User disconnected');
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
const io = new Server(server, {
    cors: { origin: "*", methods: ["GET", "POST"] }
});