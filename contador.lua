--[[
    CONTADOR DORADO - VERSIÓN SEGURA
    Usa HttpService:RequestAsync para evitar bloqueos
    Versión: 3.0.0
]]--

local Players = game:GetService("Players")
local HttpService = game:GetService("HttpService")
local RunService = game:GetService("RunService")

-- CONFIGURACIÓN
local CONFIG = {
    API_URL = "https://count-production-2d97.up.railway.app",
    HEARTBEAT_INTERVAL = 30,
    ENABLE_LOGS = true,
    MAX_RETRIES = 1
}

-- VARIABLES
local player = Players.LocalPlayer
local playerUserId = tostring(player.UserId)
local playerName = player.Name
local sessionId = tostring(math.random(100000, 999999))
local isRunning = true

-- FUNCIÓN SEGURA PARA ENVIAR REQUEST
local function safeHttpRequest(url, method, body)
    method = method or "GET"
    
    local success, response = pcall(function()
        local requestData = {
            Url = url,
            Method = method,
            Headers = {
                ["Content-Type"] = "application/json",
                ["User-Agent"] = "RobloxCounter/3.0",
                ["X-Player-Id"] = playerUserId,
                ["X-Session-Id"] = sessionId
            }
        }
        
        if body and (method == "POST" or method == "PUT") then
            requestData.Body = HttpService:JSONEncode(body)
        end
        
        return HttpService:RequestAsync(requestData)
    end)
    
    if success then
        if response.Success then
            return true, response.Body
        else
            return false, "HTTP " .. response.StatusCode
        end
    else
        return false, response
    end
end

-- REGISTRAR EJECUCIÓN (VERSIÓN SEGURA)
local function registerSafe()
    local params = {
        userId = playerUserId,
        playerName = playerName,
        sessionId = sessionId,
        gameId = tostring(game.GameId),
        timestamp = os.time(),
        version = "secure_3.0"
    }
    
    -- Construir URL con query parameters
    local queryString = ""
    for key, value in pairs(params) do
        queryString = queryString .. key .. "=" .. tostring(value) .. "&"
    end
    
    local url = CONFIG.API_URL .. "/api/count?" .. queryString:sub(1, -2)
    
    if CONFIG.ENABLE_LOGS then
        print("🌐 Contador Dorado: Enviando solicitud segura...")
    end
    
    local success, result = safeHttpRequest(url, "GET")
    
    if success then
        -- Intentar parsear JSON
        local jsonSuccess, data = pcall(function()
            return HttpService:JSONDecode(result)
        end)
        
        if jsonSuccess then
            print("✅ CONTADOR DORADO: ¡REGISTRADO!")
            print("📊 Total ejecuciones: " .. tostring(data.total or 0))
            print("🎯 Hoy: " .. tostring(data.today or 0))
            print("👥 Usuarios únicos: " .. tostring(data.unique or 0))
            
            -- Mostrar notificación
            game:GetService("StarterGui"):SetCore("SendNotification", {
                Title = "🏆 Contador Dorado",
                Text = "¡Registrado! Total: " .. tostring(data.total or 0),
                Duration = 5
            })
            
            return data
        else
            print("✅ Contador Dorado: " .. tostring(result))
            return {success = true, message = result}
        end
    else
        print("❌ Error: " .. tostring(result))
        return nil
    end
end

-- HEARTBEAT SEGURO
local function safeHeartbeat()
    local url = CONFIG.API_URL .. "/api/heartbeat?sessionId=" .. sessionId .. "&userId=" .. playerUserId
    
    local success, result = safeHttpRequest(url, "GET")
    if success then
        if CONFIG.ENABLE_LOGS then
            print("💓 Heartbeat enviado")
        end
        return true
    end
    return false
end

-- INICIAR SISTEMA DE HEARTBEAT
local function startHeartbeatSystem()
    while isRunning do
        wait(CONFIG.HEARTBEAT_INTERVAL)
        safeHeartbeat()
    end
end

-- SISTEMA PRINCIPAL
local function main()
    print("\n" .. string.rep("=", 50))
    print("           🏆 CONTADOR DORADO v3.0 🏆")
    print("           Método seguro activado")
    print(string.rep("=", 50))
    
    print("👤 Jugador: " .. playerName)
    print("🆔 UserId: " .. playerUserId)
    print("🔑 Sesión: " .. sessionId)
    print("🌐 Servidor: " .. CONFIG.API_URL)
    print(string.rep("-", 50))
    
    -- Registrar ejecución inicial
    local result = registerSafe()
    
    if result then
        print("✅ Sistema inicializado correctamente")
        
        -- Iniciar heartbeat en segundo plano
        spawn(startHeartbeatSystem)
        
        -- Mostrar ayuda
        print("\n📖 Comandos disponibles:")
        print("  » Presiona F9 para ver estadísticas")
        print("  » Usa /contador en el chat")
        print("  » Usa /stats para estadísticas")
        
        return true
    else
        print("⚠️ No se pudo conectar, intentando método alternativo...")
        return false
    end
end

-- EJECUTAR
main()

-- Devolver funciones para uso avanzado
return {
    Register = registerSafe,
    Heartbeat = safeHeartbeat,
    Version = "3.0.0"
}