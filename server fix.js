const express = require('express');
const WebSocket = require('ws');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

// ALMACENAMIENTO MEJORADO
const stats = {
    total: 0,
    today: 0,
    online: 0,
    uniqueUsers: new Map(),     // uniqueId -> {userData}
    sessions: new Map(),        // sessionId -> {lastHeartbeat, uniqueId, userId}
    userSessions: new Map(),    // userId -> [sessionIds]
    dailyReset: new Date().toDateString()
};

// LIMPIAR SESIONES CADA 30 SEGUNDOS
setInterval(() => {
    const now = Date.now();
    const SESSION_TIMEOUT = 45000; // 45 segundos (más que el heartbeat de 30s)
    let cleaned = 0;
    
    for (const [sessionId, session] of stats.sessions.entries()) {
        if (now - session.lastHeartbeat > SESSION_TIMEOUT) {
            // Eliminar sesión
            stats.sessions.delete(sessionId);
            
            // Eliminar de userSessions
            if (session.userId && stats.userSessions.has(session.userId)) {
                const userSessions = stats.userSessions.get(session.userId);
                const index = userSessions.indexOf(sessionId);
                if (index > -1) userSessions.splice(index, 1);
                if (userSessions.length === 0) stats.userSessions.delete(session.userId);
            }
            
            cleaned++;
        }
    }
    
    // Actualizar contador online (sesiones activas)
    stats.online = stats.sessions.size;
    
    if (cleaned > 0) {
        console.log(`[${new Date().toISOString()}] Limpiadas ${cleaned} sesiones inactivas. Online: ${stats.online}`);
        broadcastStats();
    }
}, 30000); // Cada 30 segundos

// RESET DIARIO
setInterval(() => {
    const today = new Date().toDateString();
    if (stats.dailyReset !== today) {
        stats.today = 0;
        stats.dailyReset = today;
        console.log(`[${new Date().toISOString()}] Reset diario ejecutado`);
        broadcastStats();
    }
}, 60000); // Verificar cada minuto

// ENDPOINT PRINCIPAL - REGISTRAR EJECUCIÓN
app.get('/api/count', (req, res) => {
    try {
        const { 
            userId, 
            uniqueId, 
            playerName, 
            sessionId,
            gameId,
            time 
        } = req.query;
        
        // Validaciones
        if (!userId) {
            return res.status(400).json({ error: 'userId es requerido' });
        }
        
        // 1. GENERAR ID ÚNICO REAL
        // Usamos userId + primer inicio de sesión del día
        const userKey = `user_${userId}`;
        const today = new Date().toDateString();
        
        // 2. INCREMENTAR CONTADORES
        stats.total++;
        stats.today++;
        
        // 3. MANEJAR USUARIO ÚNICO
        if (!stats.uniqueUsers.has(userKey)) {
            // NUEVO USUARIO ÚNICO
            stats.uniqueUsers.set(userKey, {
                userId: userId,
                playerName: playerName || `User_${userId.substring(0, 6)}`,
                firstSeen: new Date(),
                lastSeen: new Date(),
                totalExecutions: 1,
                sessions: 1,
                lastSessionId: sessionId,
                lastGameId: gameId
            });
            
            console.log(`[${new Date().toISOString()}] NUEVO usuario único: ${playerName || userId} (Total únicos: ${stats.uniqueUsers.size})`);
        } else {
            // USUARIO EXISTENTE
            const user = stats.uniqueUsers.get(userKey);
            user.totalExecutions++;
            user.lastSeen = new Date();
            user.lastSessionId = sessionId;
            user.lastGameId = gameId;
            
            // Solo incrementar sesiones si es una sesión nueva
            if (sessionId && sessionId !== user.lastSessionId) {
                user.sessions++;
            }
        }
        
        // 4. MANEJAR SESIÓN
        if (sessionId) {
            const now = Date.now();
            
            // Verificar si la sesión ya existe
            if (!stats.sessions.has(sessionId)) {
                // NUEVA SESIÓN
                stats.sessions.set(sessionId, {
                    userId: userId,
                    uniqueId: userKey,
                    lastHeartbeat: now,
                    created: now,
                    playerName: playerName,
                    gameId: gameId
                });
                
                // Registrar en userSessions
                if (!stats.userSessions.has(userId)) {
                    stats.userSessions.set(userId, [sessionId]);
                } else {
                    const sessions = stats.userSessions.get(userId);
                    if (!sessions.includes(sessionId)) {
                        sessions.push(sessionId);
                    }
                }
                
                console.log(`[${new Date().toISOString()}] Nueva sesión: ${sessionId} para usuario ${userId}`);
            } else {
                // SESIÓN EXISTENTE - Actualizar heartbeat
                stats.sessions.get(sessionId).lastHeartbeat = now;
            }
            
            // Actualizar contador online
            stats.online = stats.sessions.size;
        }
        
        // 5. BROADCAST A TODOS LOS CLIENTES
        broadcastStats();
        
        // 6. RESPUESTA
        const userData = stats.uniqueUsers.get(userKey);
        res.json({
            success: true,
            message: '✅ Ejecución registrada correctamente',
            stats: {
                total: stats.total,
                today: stats.today,
                online: stats.online,
                unique: stats.uniqueUsers.size,
                yourExecutions: userData?.totalExecutions || 1,
                yourUniqueNumber: Array.from(stats.uniqueUsers.keys()).indexOf(userKey) + 1
            },
            session: {
                id: sessionId,
                online: stats.sessions.has(sessionId)
            },
            timestamp: new Date().toISOString()
        });
        
    } catch (error) {
        console.error('Error en /api/count:', error);
        res.status(500).json({ 
            success: false, 
            error: 'Error interno del servidor' 
        });
    }
});

// ENDPOINT HEARTBEAT - ACTUALIZAR SESIÓN ACTIVA
app.get('/api/heartbeat', (req, res) => {
    const { sessionId, userId } = req.query;
    
    if (!sessionId || !userId) {
        return res.status(400).json({ error: 'sessionId y userId requeridos' });
    }
    
    const now = Date.now();
    
    // Actualizar última actividad de la sesión
    if (stats.sessions.has(sessionId)) {
        const session = stats.sessions.get(sessionId);
        
        // Verificar que la sesión pertenece al usuario
        if (session.userId === userId) {
            session.lastHeartbeat = now;
            
            res.json({
                success: true,
                sessionActive: true,
                lastHeartbeat: new Date(now).toISOString(),
                online: stats.online
            });
        } else {
            res.status(403).json({ 
                success: false, 
                error: 'Sesión no pertenece a este usuario' 
            });
        }
    } else {
        // Sesión no existe o expiró
        res.json({
            success: true,
            sessionActive: false,
            message: 'Sesión expirada o no existe',
            online: stats.online
        });
    }
});

// ENDPOINT PARA TERMINAR SESIÓN
app.get('/api/logout', (req, res) => {
    const { sessionId, userId } = req.query;
    
    if (sessionId && stats.sessions.has(sessionId)) {
        const session = stats.sessions.get(sessionId);
        
        if (session.userId === userId) {
            // Eliminar sesión
            stats.sessions.delete(sessionId);
            
            // Eliminar de userSessions
            if (stats.userSessions.has(userId)) {
                const userSessions = stats.userSessions.get(userId);
                const index = userSessions.indexOf(sessionId);
                if (index > -1) userSessions.splice(index, 1);
                if (userSessions.length === 0) stats.userSessions.delete(userId);
            }
            
            stats.online = stats.sessions.size;
            
            console.log(`[${new Date().toISOString()}] Sesión ${sessionId} finalizada por usuario ${userId}`);
            broadcastStats();
            
            res.json({
                success: true,
                message: 'Sesión finalizada',
                online: stats.online
            });
        } else {
            res.status(403).json({ error: 'No autorizado' });
        }
    } else {
        res.json({
            success: true,
            message: 'Sesión no encontrada'
        });
    }
});

// ENDPOINT PARA ESTADÍSTICAS
app.get('/api/stats', (req, res) => {
    // Limpiar sesiones antes de responder
    const now = Date.now();
    for (const [sessionId, session] of stats.sessions.entries()) {
        if (now - session.lastHeartbeat > 45000) {
            stats.sessions.delete(sessionId);
        }
    }
    stats.online = stats.sessions.size;
    
    res.json({
        total: stats.total,
        today: stats.today,
        online: stats.online,
        unique: stats.uniqueUsers.size,
        sessions: stats.sessions.size,
        peakOnline: Math.max(stats.online, stats.peakOnline || 0),
        lastUpdate: new Date().toISOString(),
        activeSessions: Array.from(stats.sessions.values()).map(s => ({
            sessionId: s.sessionId,
            playerName: s.playerName,
            lastActive: new Date(s.lastHeartbeat).toISOString(),
            duration: Math.floor((now - s.created) / 1000)
        }))
    });
});

// ENDPOINT PARA DEBUG
app.get('/api/debug', (req, res) => {
    res.json({
        uniqueUsers: Array.from(stats.uniqueUsers.entries()).map(([key, user]) => ({
            key,
            userId: user.userId,
            playerName: user.playerName,
            totalExecutions: user.totalExecutions,
            sessions: user.sessions,
            lastSeen: user.lastSeen
        })),
        sessions: Array.from(stats.sessions.entries()).map(([id, session]) => ({
            id,
            userId: session.userId,
            lastHeartbeat: new Date(session.lastHeartbeat).toISOString(),
            age: Date.now() - session.lastHeartbeat
        })),
        userSessions: Array.from(stats.userSessions.entries()).map(([userId, sessions]) => ({
            userId,
            sessionCount: sessions.length,
            sessions: sessions
        }))
    });
});

// WEBSOCKET PARA ACTUALIZACIONES EN TIEMPO REAL
const server = app.listen(process.env.PORT || 3000, () => {
    console.log(`Servidor corriendo en puerto ${process.env.PORT || 3000}`);
});

const wss = new WebSocket.Server({ server });
const clients = new Set();

wss.on('connection', (ws) => {
    clients.add(ws);
    
    // Enviar estadísticas iniciales
    ws.send(JSON.stringify({
        type: 'INITIAL_STATS',
        data: {
            total: stats.total,
            today: stats.today,
            online: stats.online,
            unique: stats.uniqueUsers.size
        }
    }));
    
    ws.on('close', () => {
        clients.delete(ws);
    });
    
    ws.on('error', console.error);
});

// FUNCIÓN PARA BROADCAST
function broadcastStats() {
    const data = JSON.stringify({
        type: 'STATS_UPDATE',
        data: {
            total: stats.total,
            today: stats.today,
            online: stats.online,
            unique: stats.uniqueUsers.size,
            timestamp: new Date().toISOString()
        }
    });
    
    clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
            client.send(data);
        }
    });
}

// Endpoint para servir la página web
app.get('/', (req, res) => {
    res.send(`
        <!DOCTYPE html>
        <html>
        <head>
            <title>Contador Dorado - Dashboard</title>
            <style>
                body { font-family: Arial; background: #1a1a1a; color: #ffd700; }
                .stats { display: flex; gap: 20px; flex-wrap: wrap; }
                .stat-box { background: #2a2a2a; padding: 20px; border-radius: 10px; border: 2px solid #ffd700; }
                .online { color: #00ff00; }
                .offline { color: #ff4444; }
            </style>
        </head>
        <body>
            <h1>🏆 Contador Dorado - Dashboard</h1>
            <div class="stats">
                <div class="stat-box">
                    <h2>Total Ejecuciones</h2>
                    <div id="total">0</div>
                </div>
                <div class="stat-box">
                    <h2>Hoy</h2>
                    <div id="today">0</div>
                </div>
                <div class="stat-box">
                    <h2>En Línea</h2>
                    <div id="online" class="online">0</div>
                </div>
                <div class="stat-box">
                    <h2>Usuarios Únicos</h2>
                    <div id="unique">0</div>
                </div>
            </div>
            <div id="sessions"></div>
            
            <script>
                const ws = new WebSocket('wss://' + window.location.host);
                
                ws.onmessage = (event) => {
                    const data = JSON.parse(event.data);
                    if (data.type === 'STATS_UPDATE') {
                        document.getElementById('total').textContent = data.data.total;
                        document.getElementById('today').textContent = data.data.today;
                        document.getElementById('online').textContent = data.data.online;
                        document.getElementById('unique').textContent = data.data.unique;
                    }
                };
                
                // Actualizar cada 10 segundos también por HTTP
                setInterval(() => {
                    fetch('/api/stats')
                        .then(r => r.json())
                        .then(data => {
                            document.getElementById('total').textContent = data.total;
                            document.getElementById('today').textContent = data.today;
                            document.getElementById('online').textContent = data.online;
                            document.getElementById('unique').textContent = data.unique;
                        });
                }, 10000);
            </script>
        </body>
        </html>
    `);
});